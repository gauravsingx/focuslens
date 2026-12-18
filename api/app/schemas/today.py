"""Response body for the Today screen."""
from __future__ import annotations

from datetime import date

from pydantic import BaseModel

from app.schemas.tasks import TaskResponse


class TodaySummary(BaseModel):
    due_today: int
    done_today: int
    focus_minutes_today: int
    focus_label: str


class RealityCheck(BaseModel):
    """Shown only when today's plan is bigger than the user's usual capacity."""

    over_capacity: bool
    planned_minutes: int
    capacity_minutes: int
    weekday_name: str
    message: str | None = None
    suggested_task_ids: list[str] = []


class TodaySection(BaseModel):
    key: str
    title: str
    count: int
    tasks: list[TaskResponse]


class TodayResponse(BaseModel):
    date: date
    greeting: str
    name: str
    summary: TodaySummary
    sections: list[TodaySection]
    reality_check: RealityCheck
    active_task_id: str | None = None
