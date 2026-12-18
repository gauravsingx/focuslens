"""The Today screen: the day's counts and the week's focus strip."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models import FocusSession, User


def _today(client: TestClient, headers: dict[str, str]) -> dict:
    response = client.get("/api/today", headers=headers)
    assert response.status_code == 200
    return response.json()


def test_the_week_strip_always_has_seven_days_starting_monday(
    client: TestClient, auth_headers
) -> None:
    week = _today(client, auth_headers)["focus_week"]
    assert len(week) == 7
    assert [day["weekday"] for day in week] == [1, 2, 3, 4, 5, 6, 7]
    assert [day["initial"] for day in week] == ["M", "T", "W", "T", "F", "S", "S"]
    assert sum(day["is_today"] for day in week) == 1, "exactly one day is today"
    assert all(day["minutes"] == 0 for day in week), "a new account has no focus yet"


def test_completed_focus_lands_on_the_right_day(
    client: TestClient, auth_headers, db: Session
) -> None:
    # The signup fixture creates exactly one user.
    user = db.query(User).one()

    # A completed session earlier today, recorded in UTC as everything is.
    db.add(
        FocusSession(
            user_id=user.id,
            mode="countdown",
            status="completed",
            planned_minutes=30,
            actual_minutes=30,
            started_at=datetime.now(timezone.utc) - timedelta(hours=1),
            ended_at=datetime.now(timezone.utc) - timedelta(minutes=30),
            sound="off",
            session_index=1,
        )
    )
    db.commit()

    week = _today(client, auth_headers)["focus_week"]
    today_cell = next(day for day in week if day["is_today"])
    assert today_cell["minutes"] == 30
    assert sum(day["minutes"] for day in week) == 30, "counted once, on one day"


def test_an_unfinished_session_is_not_counted(
    client: TestClient, auth_headers, db: Session
) -> None:
    user = db.query(User).one()
    db.add(
        FocusSession(
            user_id=user.id,
            mode="countdown",
            status="active",
            planned_minutes=30,
            actual_minutes=None,
            started_at=datetime.now(timezone.utc) - timedelta(minutes=5),
            sound="off",
            session_index=1,
        )
    )
    db.commit()

    week = _today(client, auth_headers)["focus_week"]
    assert sum(day["minutes"] for day in week) == 0


def test_overdue_and_in_progress_are_reported(client: TestClient, auth_headers) -> None:
    client.post(
        "/api/tasks",
        json={"title": "Late thing", "due_date": "2020-01-01"},
        headers=auth_headers,
    )
    started = client.post(
        "/api/tasks", json={"title": "Running", "status": "in_progress"}, headers=auth_headers
    )
    assert started.status_code == 201

    summary = _today(client, auth_headers)["summary"]
    assert summary["overdue"] == 1
    assert summary["in_progress"] == 1
