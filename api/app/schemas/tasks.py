"""Task request and response bodies."""
from __future__ import annotations

import uuid
from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models import TASK_STATUSES
from app.schemas.projects import ProjectResponse


class TaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=300)
    project_id: uuid.UUID | None = None
    estimate_minutes: int | None = Field(default=None, ge=1, le=24 * 60)
    due_date: date | None = None
    status: str = "not_started"

    @field_validator("title")
    @classmethod
    def strip_title(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Task title cannot be blank.")
        return cleaned

    @field_validator("status")
    @classmethod
    def known_status(cls, value: str) -> str:
        if value not in TASK_STATUSES:
            raise ValueError(f"Status must be one of: {', '.join(TASK_STATUSES)}.")
        return value


class QuickAddRequest(BaseModel):
    """One free-text line, parsed server-side so every client behaves the same.

    The three optional fields are *defaults*, not overrides: they fill in what
    the line did not say. That lets a form offer a project, due date and
    estimate picker while the typed tokens still win, and keeps the parser in
    one place instead of being reimplemented in each client.
    """

    text: str = Field(min_length=1, max_length=400)
    project_id: uuid.UUID | None = None
    estimate_minutes: int | None = Field(default=None, ge=1, le=24 * 60)
    due_date: date | None = None


class TaskUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=300)
    project_id: uuid.UUID | None = None
    estimate_minutes: int | None = Field(default=None, ge=1, le=24 * 60)
    due_date: date | None = None
    status: str | None = None
    # ``project_id``/``due_date`` are nullable fields, so explicit clearing needs a flag.
    clear_project: bool = False
    clear_due_date: bool = False
    clear_estimate: bool = False

    @field_validator("status")
    @classmethod
    def known_status(cls, value: str | None) -> str | None:
        if value is not None and value not in TASK_STATUSES:
            raise ValueError(f"Status must be one of: {', '.join(TASK_STATUSES)}.")
        return value


class TaskResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    title: str
    estimate_minutes: int | None
    status: str
    due_date: date | None
    completed_at: datetime | None
    created_at: datetime
    project: ProjectResponse | None = None
    #: Set when the task was written on a board rather than in the quick-add box.
    source_board_id: uuid.UUID | None = None
    source_item_id: str | None = None
