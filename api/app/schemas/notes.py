"""Request and response bodies for notes."""
from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models import FONTS, NOTE_THEMES
from app.schemas.projects import ProjectResponse

MAX_BODY = 20_000


def _clean(value: str) -> str:
    return value.strip()


def _known_theme(value: str) -> str:
    if value not in NOTE_THEMES:
        raise ValueError(f"Theme must be one of: {', '.join(NOTE_THEMES)}.")
    return value


def _known_font(value: str) -> str:
    if value not in FONTS:
        raise ValueError(f"Font must be one of: {', '.join(FONTS)}.")
    return value


class NoteCreate(BaseModel):
    title: str = Field(default="", max_length=200)
    body: str = Field(default="", max_length=MAX_BODY)
    project_id: uuid.UUID | None = None
    pinned: bool = False
    theme: str = "plain"
    font: str = "sans"

    @field_validator("title", "body")
    @classmethod
    def strip_text(cls, value: str) -> str:
        return _clean(value)

    @field_validator("theme")
    @classmethod
    def known_theme(cls, value: str) -> str:
        return _known_theme(value)

    @field_validator("font")
    @classmethod
    def known_font(cls, value: str) -> str:
        return _known_font(value)


class NoteUpdate(BaseModel):
    """Only the fields that are sent are changed."""

    title: str | None = Field(default=None, max_length=200)
    body: str | None = Field(default=None, max_length=MAX_BODY)
    # `project_id: null` deliberately clears the project, so this field
    # distinguishes "not sent" from "sent as null" via exclude_unset.
    project_id: uuid.UUID | None = None
    pinned: bool | None = None
    theme: str | None = None
    font: str | None = None

    @field_validator("title", "body")
    @classmethod
    def strip_text(cls, value: str | None) -> str | None:
        return None if value is None else _clean(value)

    @field_validator("theme")
    @classmethod
    def known_theme(cls, value: str | None) -> str | None:
        return None if value is None else _known_theme(value)

    @field_validator("font")
    @classmethod
    def known_font(cls, value: str | None) -> str | None:
        return None if value is None else _known_font(value)


class NoteResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    title: str
    body: str
    pinned: bool
    theme: str
    font: str
    created_at: datetime
    updated_at: datetime
    project: ProjectResponse | None = None
