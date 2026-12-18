"""Focus session request and response bodies."""
from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, Field, field_validator

from app.models import DISTRACTIONS, FINISHED_VALUES, SESSION_MODES, SOUNDS

POMODOROS_BEFORE_LONG_BREAK = 4


class SessionStartRequest(BaseModel):
    task_id: uuid.UUID | None = None
    mode: str = "pomodoro"
    planned_minutes: int | None = Field(default=None, ge=1, le=240)
    sound: str = "off"

    @field_validator("mode")
    @classmethod
    def known_mode(cls, value: str) -> str:
        if value not in SESSION_MODES:
            raise ValueError(f"Mode must be one of: {', '.join(SESSION_MODES)}.")
        return value

    @field_validator("sound")
    @classmethod
    def known_sound(cls, value: str) -> str:
        if value not in SOUNDS:
            raise ValueError(f"Sound must be one of: {', '.join(SOUNDS)}.")
        return value


class SessionExtendRequest(BaseModel):
    minutes: int = Field(default=5, ge=1, le=60)


class SessionSoundRequest(BaseModel):
    sound: str

    @field_validator("sound")
    @classmethod
    def known_sound(cls, value: str) -> str:
        if value not in SOUNDS:
            raise ValueError(f"Sound must be one of: {', '.join(SOUNDS)}.")
        return value


class SessionResponse(BaseModel):
    """A session plus everything the timer UI needs to render itself."""

    id: uuid.UUID
    task_id: uuid.UUID | None
    task_title: str | None
    mode: str
    status: str
    planned_minutes: int | None
    started_at: datetime
    ended_at: datetime | None
    actual_minutes: int | None
    sound: str
    session_index: int
    paused_seconds: int
    paused_at: datetime | None
    extended_minutes: int
    remaining_seconds: int | None
    elapsed_seconds: int
    needs_check_in: bool


class CheckInRequest(BaseModel):
    finished: str
    energy: int = Field(ge=1, le=5)
    distractions: list[str] = Field(default_factory=list)

    @field_validator("finished")
    @classmethod
    def known_finished(cls, value: str) -> str:
        if value not in FINISHED_VALUES:
            raise ValueError(f"Finished must be one of: {', '.join(FINISHED_VALUES)}.")
        return value

    @field_validator("distractions")
    @classmethod
    def known_distractions(cls, value: list[str]) -> list[str]:
        unknown = sorted(set(value) - set(DISTRACTIONS))
        if unknown:
            raise ValueError(
                f"Unknown distraction(s): {', '.join(unknown)}. "
                f"Allowed: {', '.join(DISTRACTIONS)}."
            )
        unique = list(dict.fromkeys(value))
        # "Nothing" is exclusive: picking it alongside real distractions is a contradiction.
        if "nothing" in unique and len(unique) > 1:
            raise ValueError("'nothing' cannot be combined with other distractions.")
        return unique


class CheckInResponse(BaseModel):
    session_id: uuid.UUID
    finished: str
    energy: int
    distractions: list[str]
    quality_score: int
    created_at: datetime
