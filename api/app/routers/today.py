"""The Today screen: tasks grouped into sections plus the day's summary."""
from __future__ import annotations

from fastapi import APIRouter
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.deps import CurrentUser, DbSession
from app.models import FocusSession, Task
from app.schemas.today import TodayResponse, TodaySection, TodaySummary
from app.services.capacity import build_reality_check
from app.services.timeutil import day_bounds_utc, format_duration, greeting_for, today_for_user

router = APIRouter(tags=["today"])


def _focus_minutes_on(user_id, day, timezone_name: str, db: Session) -> int:
    """Total completed focus minutes for one local calendar day."""
    start, end = day_bounds_utc(day, timezone_name)
    total = db.scalar(
        select(func.coalesce(func.sum(FocusSession.actual_minutes), 0)).where(
            FocusSession.user_id == user_id,
            FocusSession.status == "completed",
            FocusSession.started_at >= start,
            FocusSession.started_at < end,
        )
    )
    return int(total or 0)


@router.get("/today", response_model=TodayResponse)
def read_today(current_user: CurrentUser, db: DbSession) -> TodayResponse:
    today = today_for_user(current_user.timezone)
    day_start, day_end = day_bounds_utc(today, current_user.timezone)

    tasks = list(
        db.scalars(
            select(Task)
            .options(selectinload(Task.project))
            .where(Task.user_id == current_user.id, Task.status != "done")
            .order_by(Task.due_date.nulls_last(), Task.created_at)
        )
    )

    # One pass over the open tasks, split into the three sections the screen shows.
    due_today = [t for t in tasks if t.status != "in_progress" and t.due_date and t.due_date <= today]
    in_progress = [t for t in tasks if t.status == "in_progress"]
    upcoming = [t for t in tasks if t.status != "in_progress" and (t.due_date is None or t.due_date > today)]

    done_today = db.scalar(
        select(func.count(Task.id)).where(
            Task.user_id == current_user.id,
            Task.status == "done",
            Task.completed_at >= day_start,
            Task.completed_at < day_end,
        )
    ) or 0

    focus_minutes = _focus_minutes_on(current_user.id, today, current_user.timezone, db)

    active_session = db.scalar(
        select(FocusSession).where(
            FocusSession.user_id == current_user.id,
            FocusSession.status.in_(("active", "paused")),
        )
    )

    planned_minutes = sum(t.estimate_minutes or 0 for t in due_today + in_progress)

    return TodayResponse(
        date=today,
        greeting=greeting_for(current_user.timezone),
        name=current_user.name,
        summary=TodaySummary(
            due_today=len(due_today) + len(in_progress),
            done_today=int(done_today),
            focus_minutes_today=focus_minutes,
            focus_label=format_duration(focus_minutes),
        ),
        sections=[
            TodaySection(key="today", title="Today", count=len(due_today), tasks=due_today),
            TodaySection(
                key="in_progress", title="In progress", count=len(in_progress), tasks=in_progress
            ),
            TodaySection(key="upcoming", title="Upcoming", count=len(upcoming), tasks=upcoming),
        ],
        reality_check=build_reality_check(
            user=current_user,
            today=today,
            planned_minutes=planned_minutes,
            candidate_tasks=due_today,
            db=db,
        ),
        active_task_id=str(active_session.task_id)
        if active_session and active_session.task_id
        else None,
    )
