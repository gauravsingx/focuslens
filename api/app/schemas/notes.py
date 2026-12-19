"""Request and response bodies for notes."""
from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.models import FONTS, NOTE_THEMES
from app.schemas.projects import ProjectResponse

MAX_BODY = 20_000
MAX_ITEM_TEXT = 2_000
#: More than anyone pins to one note, and low enough that a note stays a note.
MAX_ITEMS = 60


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


class NoteItem(BaseModel):
    """A sticky note pinned onto a note.

    The same square that was on the board: its text, its colour, its typeface
    and its size all come across, and it can be moved and resized here. The
    coordinates are plain pixels inside the note's own surface -- a note has
    no pan or zoom, so there is nothing to undo when reading them.
    """

    id: str = Field(min_length=1, max_length=64)
    x: float = Field(ge=-10_000, le=10_000)
    y: float = Field(ge=-10_000, le=10_000)
    width: float = Field(ge=40, le=2_000)
    height: float = Field(ge=40, le=2_000)
    text: str = Field(default="", max_length=MAX_ITEM_TEXT)
    color: str = Field(default="butter", max_length=24)
    font: str = Field(default="sans", max_length=16)
    #: Draw order, low to high.
    z: int = Field(default=0, ge=0, le=100_000)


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
    items: list[NoteItem] | None = None

    @field_validator("items")
    @classmethod
    def not_too_many(cls, value: list[NoteItem] | None) -> list[NoteItem] | None:
        if value is not None and len(value) > MAX_ITEMS:
            raise ValueError(f"A note can hold at most {MAX_ITEMS} sticky notes.")
        return value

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
    items: list[NoteItem] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime
    project: ProjectResponse | None = None
