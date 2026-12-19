"""Boards: a free-form canvas of sticky notes, text and shapes."""
from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator

ITEM_KINDS = ("note", "text", "rect", "ellipse")
#: A canvas is a document, so the whole thing is sent on every save. These
#: caps keep one board from becoming an unbounded request.
MAX_ITEMS = 300
MAX_ITEM_TEXT = 2_000


class BoardItem(BaseModel):
    """One thing on the canvas.

    Coordinates are in board space, not screen space, so pan and zoom are a
    purely client-side concern and a board looks the same on any screen.
    """

    id: str = Field(min_length=1, max_length=64)
    kind: str
    x: float = Field(ge=-100_000, le=100_000)
    y: float = Field(ge=-100_000, le=100_000)
    width: float = Field(ge=8, le=20_000)
    height: float = Field(ge=8, le=20_000)
    text: str = Field(default="", max_length=MAX_ITEM_TEXT)
    color: str = Field(default="butter", max_length=24)
    #: A key from ``app.models.FONTS``. Unknown values fall back to sans on
    #: the client rather than being rejected, so an older board still opens.
    font: str = Field(default="sans", max_length=16)
    #: Draw order, low to high.
    z: int = Field(default=0, ge=0, le=100_000)
    #: The task this note was turned into, if any. The server writes it; a
    #: client may send it back untouched on the next save, and may clear it to
    #: unlink, but it is checked against this user's tasks before it is stored,
    #: so one user cannot point a note at another user's work.
    task_id: uuid.UUID | None = None
    #: The note this sticky was saved into, if any. Same rule as ``task_id``:
    #: written by the server, echoed back by the client, and checked against
    #: this user's own notes before it is stored.
    note_id: uuid.UUID | None = None

    @field_validator("kind")
    @classmethod
    def known_kind(cls, value: str) -> str:
        if value not in ITEM_KINDS:
            raise ValueError(f"Kind must be one of: {', '.join(ITEM_KINDS)}.")
        return value


class LinkedTask(BaseModel):
    """What a board needs to draw on a linked sticky note.

    Deliberately not the full task: the canvas wants a badge and a tick, not a
    task record, and this is fetched for every linked note on the board at once.
    """

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    title: str
    status: str
    estimate_minutes: int | None
    project_name: str | None
    #: Minutes actually focused on this task, across every finished session.
    focused_minutes: int


class SendToNote(BaseModel):
    """Where a sticky should land.

    ``note_id`` names an existing note to append to; leaving it out makes a
    new note instead. The id is checked against the user's own notes before
    anything is written to it.
    """

    note_id: uuid.UUID | None = None


class LinkedNote(BaseModel):
    """What a board needs to draw on a sticky that was saved into Notes.

    Like :class:`LinkedTask`, this is a badge's worth of a note rather than the
    note itself: the canvas shows that the thinking has a permanent home and
    offers a way through to it.
    """

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    title: str
    project_name: str | None


class BoardSummary(BaseModel):
    """A board in the list, without dragging its whole canvas along."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    item_count: int
    created_at: datetime
    updated_at: datetime


class BoardResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    items: list[BoardItem]
    created_at: datetime
    updated_at: datetime


class BoardCreate(BaseModel):
    name: str = Field(default="Untitled board", max_length=120)
    #: A starting canvas, which is how templates arrive. They are ordinary
    #: items, so a board made from one is an ordinary board immediately after.
    items: list[BoardItem] = Field(default_factory=list)

    @field_validator("name")
    @classmethod
    def strip_name(cls, value: str) -> str:
        return value.strip() or "Untitled board"

    @field_validator("items")
    @classmethod
    def not_too_many(cls, value: list[BoardItem]) -> list[BoardItem]:
        if len(value) > MAX_ITEMS:
            raise ValueError(f"A board holds at most {MAX_ITEMS} items.")
        return value


class BoardUpdate(BaseModel):
    """Only the fields that are sent are changed."""

    name: str | None = Field(default=None, max_length=120)
    items: list[BoardItem] | None = None

    @field_validator("name")
    @classmethod
    def strip_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("A board needs a name.")
        return cleaned

    @field_validator("items")
    @classmethod
    def not_too_many(cls, value: list[BoardItem] | None) -> list[BoardItem] | None:
        if value is not None and len(value) > MAX_ITEMS:
            raise ValueError(f"A board holds at most {MAX_ITEMS} items.")
        return value
