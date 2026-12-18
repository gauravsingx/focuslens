"""Request and response bodies for notes."""
from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.projects import ProjectResponse

MAX_BODY = 20_000


def _clean(value: str) -> str:
    return value.strip()


class NoteCreate(BaseModel):
    title: str = Field(default="", max_length=200)
    body: str = Field(default="", max_length=MAX_BODY)
    project_id: uuid.UUID | None = None
    pinned: bool = False

    @field_validator("title", "body")
    @classmethod
    def strip_text(cls, value: str) -> str:
        return _clean(value)


class NoteUpdate(BaseModel):
    """Only the fields that are sent are changed."""

    title: str | None = Field(default=None, max_length=200)
    body: str | None = Field(default=None, max_length=MAX_BODY)
    # `project_id: null` deliberately clears the project, so this field
    # distinguishes "not sent" from "sent as null" via exclude_unset.
    project_id: uuid.UUID | None = None
    pinned: bool | None = None

    @field_validator("title", "body")
    @classmethod
    def strip_text(cls, value: str | None) -> str | None:
        return None if value is None else _clean(value)


class NoteResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    title: str
    body: str
    pinned: bool
    created_at: datetime
    updated_at: datetime
    project: ProjectResponse | None = None
