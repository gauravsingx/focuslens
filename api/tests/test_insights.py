"""Insight endpoints, the session_quality view, capacity, and weekly reports.

These tests build sessions at known local times so the assertions check the real
timezone handling rather than whatever the server's clock happens to be.
"""
from __future__ import annotations

import uuid
from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from fastapi.testclient import TestClient
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.models import CheckIn, CheckInDistraction, FocusSession, Project, Task, User
from app.services.capacity import estimate_capacity_minutes
from app.services.reports import build_sentences

ZONE = ZoneInfo("Europe/London")


def _user(db: Session, headers: dict[str, str], client: TestClient) -> User:
    email = client.get("/api/auth/me", headers=headers).json()["email"]
    user = db.scalar(select(User).where(User.email == email))
    assert user is not None
    return user


def _add_session(
    db: Session,
    user: User,
    *,
    day: date,
    hour: int,
    minutes: int,
    energy: int,
    finished: str = "yes",
    distractions: tuple[str, ...] = (),
    sound: str = "off",
    task: Task | None = None,
) -> FocusSession:
    """Create one completed, checked-in session at a given *local* time."""
    started_local = datetime.combine(day, time(hour, 0), tzinfo=ZONE)
    started_at = started_local.astimezone(UTC)

    session = FocusSession(
        user_id=user.id,
        task_id=task.id if task else None,
        mode="pomodoro",
        planned_minutes=minutes,
        started_at=started_at,
        ended_at=started_at + timedelta(minutes=minutes),
        actual_minutes=minutes,
        sound=sound,
        status="completed",
    )
    db.add(session)
    db.flush()

    check_in = CheckIn(session_id=session.id, finished=finished, energy=energy)
    db.add(check_in)
    db.flush()
    for value in distractions or ("nothing",):
        db.add(CheckInDistraction(check_in_id=check_in.id, distraction=value))
    db.flush()
    return session


def test_session_quality_view_matches_the_documented_formula(
    client: TestClient, auth_headers: dict[str, str], db: Session
) -> None:
    user = _user(db, auth_headers, client)
    today = date.today()

    _add_session(db, user, day=today, hour=9, minutes=25, energy=5)  # 100
    _add_session(
        db, user, day=today, hour=11, minutes=25, energy=3, finished="no",
        distractions=("phone",),
    )  # 50 - 15 - 10 = 25
    db.commit()

    scores = sorted(
        row[0]
        for row in db.execute(
            text("SELECT quality_score FROM session_quality WHERE user_id = :u"),
            {"u": str(user.id)},
        )
    )
    assert scores == [25, 100]


def test_stopped_sessions_are_excluded_from_the_view(
    client: TestClient, auth_headers: dict[str, str], db: Session
) -> None:
    user = _user(db, auth_headers, client)
    session = _add_session(db, user, day=date.today(), hour=9, minutes=25, energy=4)
    session.status = "stopped"
    db.commit()

    count = db.execute(
        text("SELECT COUNT(*) FROM session_quality WHERE user_id = :u"),
        {"u": str(user.id)},
    ).scalar()
    assert count == 0


def test_heatmap_reports_the_hour_in_the_users_timezone(
    client: TestClient, auth_headers: dict[str, str], db: Session
) -> None:
    user = _user(db, auth_headers, client)
    # A Monday, so the weekday assertion is unambiguous.
    monday = date.today() - timedelta(days=date.today().weekday())
    _add_session(db, user, day=monday, hour=9, minutes=25, energy=5)
    _add_session(db, user, day=monday, hour=10, minutes=25, energy=5)
    db.commit()

    body = client.get("/api/insights/heatmap?range=4w", headers=auth_headers).json()
    cells = {(cell["weekday"], cell["hour"]): cell for cell in body["cells"]}

    assert cells[(1, 9)]["score"] == 100
    assert cells[(1, 10)]["score"] == 100
    assert "9 am to 11 am" in body["headline"]


def test_estimate_accuracy_divides_actual_by_planned(
    client: TestClient, auth_headers: dict[str, str], db: Session
) -> None:
    user = _user(db, auth_headers, client)
    # Signup already creates a "Coding" project; reuse it rather than clashing
    # with the (user_id, name) uniqueness constraint.
    project = db.scalar(
        select(Project).where(Project.user_id == user.id, Project.name == "Coding")
    )
    assert project is not None

    task = Task(
        user_id=user.id, project_id=project.id, title="Estimated task", estimate_minutes=60
    )
    db.add(task)
    db.flush()

    # 90 minutes actually spent against a 60 minute estimate -> 1.5x.
    _add_session(db, user, day=date.today(), hour=9, minutes=60, energy=4, task=task)
    _add_session(db, user, day=date.today(), hour=11, minutes=30, energy=4, task=task)
    db.commit()

    body = client.get("/api/insights/estimates?range=4w", headers=auth_headers).json()
    assert body["bars"][0]["project_name"] == "Coding"
    assert body["bars"][0]["ratio"] == 1.5
    assert "1.5x longer" in body["headline"]


def test_distractions_counts_sessions_not_rows(
    client: TestClient, auth_headers: dict[str, str], db: Session
) -> None:
    user = _user(db, auth_headers, client)
    today = date.today()
    _add_session(db, user, day=today, hour=9, minutes=25, energy=3, distractions=("phone",))
    _add_session(
        db, user, day=today, hour=11, minutes=25, energy=3, distractions=("phone", "noise")
    )
    _add_session(db, user, day=today, hour=14, minutes=25, energy=3)  # nothing
    db.commit()

    body = client.get("/api/insights/distractions?range=4w", headers=auth_headers).json()
    counts = {bar["distraction"]: bar["count"] for bar in body["bars"]}

    assert counts["phone"] == 2
    assert counts["noise"] == 1
    assert body["total_sessions"] == 3
    assert "Phone broke your focus in 2 of 3 sessions" in body["headline"]


def test_sound_claim_needs_a_real_sample(
    client: TestClient, auth_headers: dict[str, str], db: Session
) -> None:
    user = _user(db, auth_headers, client)
    today = date.today()
    # Four sessions is below the five-session threshold for a claim.
    for index in range(4):
        _add_session(db, user, day=today, hour=9 + index, minutes=25, energy=5, sound="rain")
    db.commit()

    body = client.get("/api/insights/sounds?range=4w", headers=auth_headers).json()
    assert "at least 5 sessions" in body["headline"]

    _add_session(db, user, day=today, hour=15, minutes=25, energy=5, sound="rain")
    db.commit()

    body = client.get("/api/insights/sounds?range=4w", headers=auth_headers).json()
    assert "Rain gives you your best focus" in body["headline"]


def test_summary_counts_deep_work_and_streak(
    client: TestClient, auth_headers: dict[str, str], db: Session
) -> None:
    user = _user(db, auth_headers, client)
    today = date.today()
    for days_back in range(3):
        _add_session(
            db, user, day=today - timedelta(days=days_back), hour=9, minutes=60, energy=4
        )
    db.commit()

    cards = {
        card["key"]: card
        for card in client.get("/api/insights/summary?range=4w", headers=auth_headers).json()[
            "cards"
        ]
    }
    assert cards["focus_streak"]["numeric"] == 3
    assert cards["average_energy"]["value"] == "4.0 / 5"


def test_range_filter_is_validated(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    assert client.get("/api/insights/summary?range=7d", headers=auth_headers).status_code == 200
    assert client.get("/api/insights/summary?range=10y", headers=auth_headers).status_code == 422


def test_capacity_averages_the_same_weekday_over_recent_weeks(
    client: TestClient, auth_headers: dict[str, str], db: Session
) -> None:
    user = _user(db, auth_headers, client)
    today = date.today()

    # Three earlier instances of today's weekday: 60, 120 and 90 minutes.
    for weeks_back, minutes in ((1, 60), (2, 120), (3, 90)):
        _add_session(
            db, user, day=today - timedelta(weeks=weeks_back), hour=9,
            minutes=minutes, energy=4,
        )
    db.commit()

    capacity = estimate_capacity_minutes(
        user_id=user.id, timezone_name=user.timezone, today=today, db=db
    )
    assert capacity == 90  # (60 + 120 + 90) / 3


def test_capacity_is_none_without_enough_history(
    client: TestClient, auth_headers: dict[str, str], db: Session
) -> None:
    user = _user(db, auth_headers, client)
    assert (
        estimate_capacity_minutes(
            user_id=user.id, timezone_name=user.timezone, today=date.today(), db=db
        )
        is None
    )


def test_reality_check_fires_when_the_plan_exceeds_capacity(
    client: TestClient, auth_headers: dict[str, str], db: Session
) -> None:
    user = _user(db, auth_headers, client)
    today = date.today()

    # Build a 60-minute-per-weekday habit.
    for weeks_back in (1, 2, 3):
        _add_session(
            db, user, day=today - timedelta(weeks=weeks_back), hour=9, minutes=60, energy=4
        )
    # Then plan four hours for today.
    for index in range(4):
        db.add(
            Task(
                user_id=user.id,
                title=f"Big task {index}",
                estimate_minutes=60,
                due_date=today,
            )
        )
    db.commit()

    check = client.get("/api/today", headers=auth_headers).json()["reality_check"]
    assert check["over_capacity"] is True
    assert check["capacity_minutes"] == 60
    assert check["planned_minutes"] == 240
    assert "You usually focus 1h" in check["message"]
    # Enough tasks suggested to bring the plan back under capacity.
    assert len(check["suggested_task_ids"]) == 3


def test_weekly_report_sentences_describe_the_week(
    client: TestClient, auth_headers: dict[str, str], db: Session
) -> None:
    user = _user(db, auth_headers, client)
    today = date.today()
    last_monday = today - timedelta(days=today.weekday() + 7)

    for day_offset in range(5):
        day = last_monday + timedelta(days=day_offset)
        _add_session(db, user, day=day, hour=9, minutes=60, energy=5, sound="rain")
        _add_session(
            db, user, day=day, hour=10, minutes=60, energy=4, sound="rain",
            distractions=("phone",),
        )
    db.commit()

    sentences = build_sentences(user=user, week_start_date=last_monday, db=db)
    joined = " ".join(sentences)

    assert 3 <= len(sentences) <= 5
    assert "10h" in joined  # ten one-hour sessions
    assert "9 am to 11 am" in joined
    assert "Phone was your most common distraction" in joined
    assert "rain" in joined


def test_weekly_report_says_so_when_the_week_was_empty(
    client: TestClient, auth_headers: dict[str, str], db: Session
) -> None:
    user = _user(db, auth_headers, client)
    today = date.today()
    last_monday = today - timedelta(days=today.weekday() + 7)

    sentences = build_sentences(user=user, week_start_date=last_monday, db=db)
    assert "did not record any focus sessions" in sentences[0]


def test_report_generation_is_idempotent(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    first = client.post("/api/reports/generate", json={}, headers=auth_headers)
    second = client.post("/api/reports/generate", json={}, headers=auth_headers)
    assert first.status_code == second.status_code == 201
    assert first.json()["id"] == second.json()["id"]

    reports = client.get("/api/reports", headers=auth_headers).json()
    assert len(reports) == 1


def test_a_report_cannot_be_generated_for_an_unfinished_week(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    today = date.today()
    this_monday = today - timedelta(days=today.weekday())
    response = client.post(
        "/api/reports/generate", json={"week_start": this_monday.isoformat()}, headers=auth_headers
    )
    assert response.status_code == 422


def test_csv_export_contains_only_the_users_own_rows(
    client: TestClient, auth_headers: dict[str, str], db: Session
) -> None:
    user = _user(db, auth_headers, client)
    _add_session(db, user, day=date.today(), hour=9, minutes=25, energy=4, sound="rain")

    other = User(
        id=uuid.uuid4(),
        email="other@example.com",
        password_hash="x",
        name="Other",
        timezone="UTC",
    )
    db.add(other)
    db.flush()
    _add_session(db, other, day=date.today(), hour=9, minutes=25, energy=1, sound="cafe")
    db.commit()

    response = client.get("/api/export.csv", headers=auth_headers)
    assert response.status_code == 200
    body = response.text
    lines = [line for line in body.splitlines() if line.strip()]

    assert lines[0].startswith("session_id,started_at_local")
    assert len(lines) == 2  # header plus exactly one session
    assert "rain" in body
    assert "cafe" not in body
