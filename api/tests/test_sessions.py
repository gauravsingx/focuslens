"""Focus session timing, the check-in, and the rules that guard both."""
from __future__ import annotations

from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models import CheckIn, CheckInDistraction, FocusSession
from app.services.sessions import (
    close_session,
    elapsed_seconds,
    quality_score,
    remaining_seconds,
)


def _start(client: TestClient, headers: dict[str, str], **overrides) -> dict:
    payload = {"mode": "pomodoro", "planned_minutes": 25, "sound": "rain", **overrides}
    response = client.post("/api/sessions/start", json=payload, headers=headers)
    assert response.status_code == 201, response.text
    return response.json()


def test_starting_a_session_moves_its_task_to_in_progress(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    task_id = client.post(
        "/api/tasks", json={"title": "Focus on me"}, headers=auth_headers
    ).json()["id"]

    session = _start(client, auth_headers, task_id=task_id)
    assert session["status"] == "active"
    assert session["remaining_seconds"] == 25 * 60
    assert session["task_title"] == "Focus on me"

    task = client.get("/api/tasks?status=in_progress", headers=auth_headers).json()
    assert [t["id"] for t in task] == [task_id]


def test_only_one_session_can_be_live_at_a_time(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    _start(client, auth_headers)
    second = client.post(
        "/api/sessions/start", json={"mode": "flow"}, headers=auth_headers
    )
    assert second.status_code == 409
    assert "already running" in second.json()["detail"]


def test_active_session_survives_a_refresh(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    started = _start(client, auth_headers)
    # A fresh request is what a page reload does.
    active = client.get("/api/sessions/active", headers=auth_headers).json()
    assert active["id"] == started["id"]
    assert active["status"] == "active"


def test_flow_mode_has_no_remaining_time(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    session = _start(client, auth_headers, mode="flow", planned_minutes=None)
    assert session["remaining_seconds"] is None
    assert session["planned_minutes"] is None

    extend = client.post(f"/api/sessions/{session['id']}/extend", json={"minutes": 5}, headers=auth_headers)
    assert extend.status_code == 409


def test_extending_adds_exactly_the_minutes_asked_for(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    session = _start(client, auth_headers)
    before = session["remaining_seconds"]

    extended = client.post(
        f"/api/sessions/{session['id']}/extend", json={"minutes": 5}, headers=auth_headers
    ).json()
    assert extended["extended_minutes"] == 5
    assert extended["remaining_seconds"] - before == 5 * 60


def test_pausing_stops_the_clock_and_resuming_banks_the_pause(
    client: TestClient, auth_headers: dict[str, str], db: Session
) -> None:
    session = _start(client, auth_headers)
    client.post(f"/api/sessions/{session['id']}/pause", headers=auth_headers)

    row = db.get(FocusSession, session["id"])
    assert row is not None
    db.refresh(row)

    # Look at the session as it will be a full minute into the pause: elapsed
    # focus time must not have moved.
    started = row.started_at
    later = row.paused_at + timedelta(minutes=1)
    assert elapsed_seconds(row, at=later) == elapsed_seconds(row, at=row.paused_at)
    assert remaining_seconds(row, at=later) == remaining_seconds(row, at=row.paused_at)
    assert started is not None

    resumed = client.post(
        f"/api/sessions/{session['id']}/resume", headers=auth_headers
    ).json()
    assert resumed["status"] == "active"
    assert resumed["paused_at"] is None


def test_elapsed_time_ignores_wall_clock_gaps_while_paused() -> None:
    """A laptop asleep for an hour must not consume an hour of focus time."""
    start = datetime(2026, 12, 18, 9, 0, tzinfo=UTC)
    session = FocusSession(
        user_id=None,
        mode="countdown",
        planned_minutes=25,
        started_at=start,
        status="paused",
        paused_at=start + timedelta(minutes=5),
        paused_seconds=0,
        extended_minutes=0,
    )
    # Five minutes of focus, then an hour asleep.
    much_later = start + timedelta(minutes=65)
    assert elapsed_seconds(session, at=much_later) == 5 * 60
    assert remaining_seconds(session, at=much_later) == 20 * 60


def test_finishing_records_the_time_actually_worked() -> None:
    start = datetime(2026, 12, 18, 9, 0, tzinfo=UTC)
    session = FocusSession(
        mode="pomodoro",
        planned_minutes=25,
        started_at=start,
        status="active",
        paused_seconds=120,  # two minutes paused
        extended_minutes=0,
    )
    close_session(session, status="completed", at=start + timedelta(minutes=27))
    assert session.status == "completed"
    assert session.actual_minutes == 25  # 27 minutes wall clock, minus 2 paused


def test_a_session_shorter_than_half_a_minute_counts_as_zero() -> None:
    start = datetime(2026, 12, 18, 9, 0, tzinfo=UTC)
    session = FocusSession(
        mode="countdown", planned_minutes=25, started_at=start, status="active",
        paused_seconds=0, extended_minutes=0,
    )
    close_session(session, status="stopped", at=start + timedelta(seconds=10))
    assert session.actual_minutes == 0


def test_check_in_scores_and_rejects_bad_input(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    session = _start(client, auth_headers)
    client.post(f"/api/sessions/{session['id']}/finish", headers=auth_headers)

    # energy 4 -> 75, two distractions -> -20, 'partly' costs nothing.
    response = client.post(
        f"/api/sessions/{session['id']}/check-in",
        json={"finished": "partly", "energy": 4, "distractions": ["phone", "noise"]},
        headers=auth_headers,
    )
    assert response.status_code == 201
    assert response.json()["quality_score"] == 55

    # A second check-in for the same session is refused.
    assert (
        client.post(
            f"/api/sessions/{session['id']}/check-in",
            json={"finished": "yes", "energy": 5, "distractions": []},
            headers=auth_headers,
        ).status_code
        == 409
    )


def test_check_in_requires_a_finished_session(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    session = _start(client, auth_headers)
    response = client.post(
        f"/api/sessions/{session['id']}/check-in",
        json={"finished": "yes", "energy": 3, "distractions": []},
        headers=auth_headers,
    )
    assert response.status_code == 409
    assert "Finish the session" in response.json()["detail"]


def test_nothing_cannot_be_combined_with_a_real_distraction(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    session = _start(client, auth_headers)
    client.post(f"/api/sessions/{session['id']}/finish", headers=auth_headers)

    response = client.post(
        f"/api/sessions/{session['id']}/check-in",
        json={"finished": "yes", "energy": 3, "distractions": ["nothing", "phone"]},
        headers=auth_headers,
    )
    assert response.status_code == 422


def test_quality_score_is_clamped_to_zero_and_one_hundred() -> None:
    def score(energy: int, finished: str, distractions: list[str]) -> int:
        check_in = CheckIn(finished=finished, energy=energy)
        check_in.distractions = [
            CheckInDistraction(distraction=value) for value in distractions
        ]
        return quality_score(check_in)

    assert score(5, "yes", []) == 100
    assert score(1, "no", ["phone", "people", "noise"]) == 0
    assert score(3, "no", ["phone"]) == 25  # 50 - 15 - 10
    assert score(1, "yes", ["nothing"]) == 0  # 'nothing' is not a penalty
