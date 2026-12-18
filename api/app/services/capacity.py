"""How much focus the user realistically has in a day.

Capacity is the average total focus minutes on the *same weekday* over the last
four weeks. Someone who reliably manages 90 minutes on a Friday should not be
told a six-hour Friday plan is fine. When there is too little weekday history we
fall back to the user's overall daily average, and when there is no history at
all we report no capacity and show nothing.

The averaging happens in SQL: we sum minutes per local day, then average those
daily totals.
"""
from __future__ import annotations

import uuid
from datetime import date, timedelta

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.models import Task, User
from app.schemas.today import RealityCheck
from app.services.timeutil import format_duration

WEEKDAY_NAMES = (
    "Mondays",
    "Tuesdays",
    "Wednesdays",
    "Thursdays",
    "Fridays",
    "Saturdays",
    "Sundays",
)

LOOKBACK_WEEKS = 4
MIN_WEEKDAY_SAMPLES = 2

# Daily focus totals in the user's own timezone, for one weekday.
# ISODOW: Monday = 1 ... Sunday = 7.
_WEEKDAY_CAPACITY_SQL = text(
    """
    WITH daily AS (
        SELECT
            (fs.started_at AT TIME ZONE :tz)::date AS local_day,
            SUM(fs.actual_minutes)                 AS minutes
        FROM focus_sessions fs
        WHERE fs.user_id = :user_id
          AND fs.status = 'completed'
          AND fs.actual_minutes IS NOT NULL
          AND (fs.started_at AT TIME ZONE :tz)::date >= :since
          AND (fs.started_at AT TIME ZONE :tz)::date < :today
        GROUP BY local_day
    )
    SELECT
        AVG(minutes)::float AS avg_minutes,
        COUNT(*)            AS day_count
    FROM daily
    WHERE EXTRACT(ISODOW FROM local_day) = :isodow
    """
)

# Same idea, but across every day with recorded focus.
_OVERALL_CAPACITY_SQL = text(
    """
    WITH daily AS (
        SELECT
            (fs.started_at AT TIME ZONE :tz)::date AS local_day,
            SUM(fs.actual_minutes)                 AS minutes
        FROM focus_sessions fs
        WHERE fs.user_id = :user_id
          AND fs.status = 'completed'
          AND fs.actual_minutes IS NOT NULL
          AND (fs.started_at AT TIME ZONE :tz)::date < :today
        GROUP BY local_day
    )
    SELECT
        AVG(minutes)::float AS avg_minutes,
        COUNT(*)            AS day_count
    FROM daily
    """
)


def estimate_capacity_minutes(
    *, user_id: uuid.UUID, timezone_name: str, today: date, db: Session
) -> int | None:
    """Return the user's usual focus minutes for ``today``'s weekday, or None."""
    params = {
        "user_id": str(user_id),
        "tz": timezone_name,
        "today": today,
        "since": today - timedelta(weeks=LOOKBACK_WEEKS),
        "isodow": today.isoweekday(),
    }

    weekday = db.execute(_WEEKDAY_CAPACITY_SQL, params).one()
    if weekday.day_count >= MIN_WEEKDAY_SAMPLES and weekday.avg_minutes:
        return int(round(weekday.avg_minutes))

    overall = db.execute(_OVERALL_CAPACITY_SQL, params).one()
    if overall.day_count >= MIN_WEEKDAY_SAMPLES and overall.avg_minutes:
        return int(round(overall.avg_minutes))

    return None


def build_reality_check(
    *,
    user: User,
    today: date,
    planned_minutes: int,
    candidate_tasks: list[Task],
    db: Session,
) -> RealityCheck:
    """Compare today's plan with the user's usual capacity.

    When the plan is over, suggest the smallest set of tasks to move to tomorrow
    that brings the plan back within capacity -- largest estimates first, since
    moving one big task beats moving four small ones.
    """
    weekday_name = WEEKDAY_NAMES[today.weekday()]
    capacity = estimate_capacity_minutes(
        user_id=user.id, timezone_name=user.timezone, today=today, db=db
    )

    if capacity is None or planned_minutes <= capacity:
        return RealityCheck(
            over_capacity=False,
            planned_minutes=planned_minutes,
            capacity_minutes=capacity or 0,
            weekday_name=weekday_name,
        )

    suggested: list[str] = []
    remaining = planned_minutes
    for task in sorted(candidate_tasks, key=lambda t: t.estimate_minutes or 0, reverse=True):
        if remaining <= capacity:
            break
        if not task.estimate_minutes:
            continue
        suggested.append(str(task.id))
        remaining -= task.estimate_minutes

    message = (
        f"Planned {format_duration(planned_minutes)} today. "
        f"You usually focus {format_duration(capacity)} on {weekday_name}."
    )
    return RealityCheck(
        over_capacity=True,
        planned_minutes=planned_minutes,
        capacity_minutes=capacity,
        weekday_name=weekday_name,
        message=message,
        suggested_task_ids=suggested,
    )
