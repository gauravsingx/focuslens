"""SQLAlchemy ORM models.

Conventions used throughout:
  * every timestamp is stored in UTC (``timezone=True``);
  * every row that belongs to a person carries ``user_id`` so queries can be
    scoped to the logged-in user without trusting anything from the client;
  * enums are stored as short text with a CHECK constraint, which keeps them
    readable in SQL views and easy to extend by migration.
"""
from __future__ import annotations

import uuid
from datetime import date, datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.sql import expression
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base

TASK_STATUSES = ("not_started", "in_progress", "done")
SESSION_MODES = ("pomodoro", "countdown", "flow")
SESSION_STATUSES = ("active", "paused", "completed", "stopped")
FINISHED_VALUES = ("yes", "partly", "no")
DISTRACTIONS = ("nothing", "phone", "people", "noise", "tiredness")
SOUNDS = ("off", "rain", "brown_noise", "lofi", "waves", "cafe")
# Note backgrounds. Stored as a key rather than colours so the look can be
# retuned in CSS without a migration, and so a note reads the same on any client.
NOTE_THEMES = ("plain", "nature", "cozy", "ocean", "dusk", "paper")
# Typefaces a note or a sticky can be written in. Stored as a key for the same
# reason as the themes: the actual font stack belongs in CSS, where it can be
# changed without touching anyone's data.
FONTS = ("sans", "serif", "mono", "marker")


def _uuid_pk() -> Mapped[uuid.UUID]:
    return mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)


class User(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = _uuid_pk()
    email: Mapped[str] = mapped_column(String(255), unique=True, nullable=False, index=True)
    # Null for accounts that only ever sign in with Google.
    password_hash: Mapped[str | None] = mapped_column(String(255), nullable=True)
    # Google's stable subject id. Never the email, which a user can change.
    google_sub: Mapped[str | None] = mapped_column(
        String(255), unique=True, nullable=True, index=True
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    timezone: Mapped[str] = mapped_column(String(64), nullable=False, default="UTC")
    default_focus_minutes: Mapped[int] = mapped_column(Integer, nullable=False, default=25)
    default_break_minutes: Mapped[int] = mapped_column(Integer, nullable=False, default=5)
    default_long_break_minutes: Mapped[int] = mapped_column(Integer, nullable=False, default=15)
    default_sound: Mapped[str] = mapped_column(String(32), nullable=False, default="off")
    is_demo: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # Break reminders: a master switch, plus a snooze that outlives a reload.
    reminders_enabled: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=expression.true()
    )
    reminders_paused_until: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    projects: Mapped[list[Project]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    tasks: Mapped[list[Task]] = relationship(back_populates="user", cascade="all, delete-orphan")
    notes: Mapped[list[Note]] = relationship(back_populates="user", cascade="all, delete-orphan")
    sessions: Mapped[list[FocusSession]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    reminders: Mapped[list[Reminder]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    boards: Mapped[list[Board]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )


class Reminder(Base):
    """A recurring nudge to step away: water, stretch, eyes, posture.

    The cycle is anchored on the server (``last_fired_at``) rather than on the
    page, so the countdown is the same after a reload and in a second tab —
    the same reason the focus timer keeps its clock here.
    """

    __tablename__ = "reminders"

    id: Mapped[uuid.UUID] = _uuid_pk()
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    # A stable slug for the built-in ones, so the icon can be looked up by it.
    key: Mapped[str] = mapped_column(String(32), nullable=False)
    label: Mapped[str] = mapped_column(String(60), nullable=False)
    every_minutes: Mapped[int] = mapped_column(Integer, nullable=False)
    # How long the suggested break is. Zero means "no particular length".
    break_seconds: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    enabled: Mapped[bool] = mapped_column(
        Boolean, nullable=False, server_default=expression.true()
    )
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    last_fired_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    user: Mapped[User] = relationship(back_populates="reminders")

    __table_args__ = (
        UniqueConstraint("user_id", "key", name="uq_reminders_user_key"),
        CheckConstraint(
            "every_minutes BETWEEN 1 AND 1440", name="ck_reminders_every_minutes"
        ),
        CheckConstraint(
            "break_seconds BETWEEN 0 AND 3600", name="ck_reminders_break_seconds"
        ),
    )


class Board(Base):
    """A free-form canvas of notes, text and shapes.

    The items live in one JSONB column rather than their own table: a canvas
    is edited as a whole document — drag one sticky and several items' z-order
    can change — so saving it as a document avoids a fan-out of row updates
    and keeps an edit atomic.
    """

    __tablename__ = "boards"

    id: Mapped[uuid.UUID] = _uuid_pk()
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False, default="Untitled board")
    items: Mapped[list] = mapped_column(JSONB, nullable=False, server_default="[]")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    user: Mapped[User] = relationship(back_populates="boards")

    __table_args__ = (Index("ix_boards_user_updated", "user_id", "updated_at"),)


class Project(Base):
    __tablename__ = "projects"

    id: Mapped[uuid.UUID] = _uuid_pk()
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    color: Mapped[str] = mapped_column(String(9), nullable=False, default="#3355E8")
    archived: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    user: Mapped[User] = relationship(back_populates="projects")
    tasks: Mapped[list[Task]] = relationship(back_populates="project")
    notes: Mapped[list[Note]] = relationship(back_populates="project")

    __table_args__ = (
        UniqueConstraint("user_id", "name", name="uq_projects_user_name"),
    )


class Note(Base):
    """A free-form note. It may sit under a project, or stand on its own."""

    __tablename__ = "notes"

    id: Mapped[uuid.UUID] = _uuid_pk()
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    # Clearing a project leaves its notes behind rather than deleting them.
    project_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("projects.id", ondelete="SET NULL"), nullable=True, index=True
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False, default="")
    body: Mapped[str] = mapped_column(Text, nullable=False, default="")
    pinned: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    theme: Mapped[str] = mapped_column(String(16), nullable=False, server_default="plain")
    #: Sticky notes pinned onto this note, each with its own place, size and
    #: colour. A document rather than a table: they are part of the note the
    #: way a paragraph is, never queried across notes, and always read and
    #: written whole.
    items: Mapped[list] = mapped_column(JSONB, nullable=False, server_default="[]")
    #: A key from :data:`FONTS`. Notes written before this existed read "sans".
    font: Mapped[str] = mapped_column(String(16), nullable=False, server_default="sans")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    user: Mapped[User] = relationship(back_populates="notes")
    project: Mapped[Project | None] = relationship(back_populates="notes")

    __table_args__ = (
        # The list is "pinned first, newest first", scoped to one user.
        Index("ix_notes_user_updated", "user_id", "updated_at"),
        CheckConstraint(
            "theme IN ('plain', 'nature', 'cozy', 'ocean', 'dusk', 'paper')",
            name="ck_notes_theme",
        ),
    )


class Task(Base):
    __tablename__ = "tasks"

    id: Mapped[uuid.UUID] = _uuid_pk()
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    project_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("projects.id", ondelete="SET NULL"), nullable=True
    )
    title: Mapped[str] = mapped_column(String(300), nullable=False)
    estimate_minutes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="not_started")
    due_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    # Where this task was written, when it came from a sticky note rather than
    # the quick-add box. The board keeps the other half of the link, as a
    # task_id on the item itself, so the canvas can render a badge without
    # querying per note. Deleting the board clears this but keeps the task:
    # the work is still the user's, wherever it was first written down.
    source_board_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("boards.id", ondelete="SET NULL"), nullable=True, index=True
    )
    #: The id of the board item, which lives inside that board's JSONB document.
    source_item_id: Mapped[str | None] = mapped_column(String(64), nullable=True)

    user: Mapped[User] = relationship(back_populates="tasks")
    project: Mapped[Project | None] = relationship(back_populates="tasks")
    sessions: Mapped[list[FocusSession]] = relationship(back_populates="task")

    __table_args__ = (
        CheckConstraint(
            "status IN ('not_started', 'in_progress', 'done')", name="ck_tasks_status"
        ),
        CheckConstraint(
            "estimate_minutes IS NULL OR estimate_minutes > 0", name="ck_tasks_estimate_positive"
        ),
        Index("ix_tasks_user_due", "user_id", "due_date"),
        Index("ix_tasks_user_status", "user_id", "status"),
    )


class FocusSession(Base):
    __tablename__ = "focus_sessions"

    id: Mapped[uuid.UUID] = _uuid_pk()
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    task_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("tasks.id", ondelete="SET NULL"), nullable=True
    )
    mode: Mapped[str] = mapped_column(String(16), nullable=False, default="pomodoro")
    planned_minutes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    actual_minutes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    sound: Mapped[str] = mapped_column(String(32), nullable=False, default="off")
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="active")
    # Pause bookkeeping: the timer is derived from timestamps, never from ticks.
    paused_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    paused_seconds: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    extended_minutes: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    session_index: Mapped[int] = mapped_column(Integer, nullable=False, default=1)

    user: Mapped[User] = relationship(back_populates="sessions")
    task: Mapped[Task | None] = relationship(back_populates="sessions")
    check_in: Mapped[CheckIn | None] = relationship(
        back_populates="session", cascade="all, delete-orphan", uselist=False
    )

    __table_args__ = (
        CheckConstraint(
            "mode IN ('pomodoro', 'countdown', 'flow')", name="ck_sessions_mode"
        ),
        CheckConstraint(
            "status IN ('active', 'paused', 'completed', 'stopped')", name="ck_sessions_status"
        ),
        Index("ix_sessions_user_started", "user_id", "started_at"),
        Index("ix_sessions_user_status", "user_id", "status"),
    )


class CheckIn(Base):
    __tablename__ = "check_ins"

    id: Mapped[uuid.UUID] = _uuid_pk()
    session_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("focus_sessions.id", ondelete="CASCADE"), nullable=False, unique=True
    )
    finished: Mapped[str] = mapped_column(String(8), nullable=False)
    energy: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    session: Mapped[FocusSession] = relationship(back_populates="check_in")
    distractions: Mapped[list[CheckInDistraction]] = relationship(
        back_populates="check_in", cascade="all, delete-orphan"
    )

    __table_args__ = (
        CheckConstraint("finished IN ('yes', 'partly', 'no')", name="ck_check_ins_finished"),
        CheckConstraint("energy BETWEEN 1 AND 5", name="ck_check_ins_energy"),
    )


class CheckInDistraction(Base):
    __tablename__ = "check_in_distractions"

    check_in_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("check_ins.id", ondelete="CASCADE"), primary_key=True
    )
    distraction: Mapped[str] = mapped_column(String(16), primary_key=True)

    check_in: Mapped[CheckIn] = relationship(back_populates="distractions")

    __table_args__ = (
        CheckConstraint(
            "distraction IN ('nothing', 'phone', 'people', 'noise', 'tiredness')",
            name="ck_distraction_value",
        ),
    )


class WeeklyReport(Base):
    __tablename__ = "weekly_reports"

    id: Mapped[uuid.UUID] = _uuid_pk()
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    week_start: Mapped[date] = mapped_column(Date, nullable=False)
    sentences: Mapped[list[str]] = mapped_column(JSONB, nullable=False, default=list)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )

    __table_args__ = (
        UniqueConstraint("user_id", "week_start", name="uq_reports_user_week"),
        Index("ix_reports_user_week", "user_id", "week_start"),
    )
