"""Break reminders: the nudges to drink, stretch, look away and stand up."""
from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator


class ReminderResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    key: str
    label: str
    every_minutes: int
    break_seconds: int
    enabled: bool
    sort_order: int
    #: Seconds until this one is next due. Negative means it is overdue.
    due_in_seconds: int
    due_at: datetime


class ReminderCreate(BaseModel):
    label: str = Field(min_length=1, max_length=60)
    every_minutes: int = Field(ge=1, le=1440)
    break_seconds: int = Field(default=0, ge=0, le=3600)

    @field_validator("label")
    @classmethod
    def strip_label(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("A reminder needs a name.")
        return cleaned


class ReminderUpdate(BaseModel):
    """Only the fields that are sent are changed."""

    label: str | None = Field(default=None, min_length=1, max_length=60)
    every_minutes: int | None = Field(default=None, ge=1, le=1440)
    break_seconds: int | None = Field(default=None, ge=0, le=3600)
    enabled: bool | None = None

    @field_validator("label")
    @classmethod
    def strip_label(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("A reminder needs a name.")
        return cleaned


class RemindersState(BaseModel):
    """Everything the bell menu needs in one request."""

    enabled: bool
    paused_until: datetime | None
    paused: bool
    reminders: list[ReminderResponse]


class PauseRequest(BaseModel):
    #: How long to stay quiet. 0 clears the pause.
    minutes: int = Field(ge=0, le=24 * 60)


class SettingsUpdate(BaseModel):
    enabled: bool
