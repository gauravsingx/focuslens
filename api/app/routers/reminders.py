"""Break reminders: list, adjust, snooze and mark done.

The cycle for each reminder is anchored on the server. ``due_at`` is
``last_fired_at + every_minutes`` (falling back to when it was created), so a
reload, a second tab and a restarted browser all agree on the countdown
instead of each starting their own.
"""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, HTTPException, Response, status
from sqlalchemy import select

from app.deps import CurrentUser, DbSession
from app.models import Reminder, User
from app.schemas.reminders import (
    PauseRequest,
    ReminderCreate,
    ReminderResponse,
    RemindersState,
    ReminderUpdate,
    SettingsUpdate,
)
from app.services.timeutil import now_utc, today_for_user

router = APIRouter(prefix="/reminders", tags=["reminders"])

NOT_FOUND = HTTPException(
    status_code=status.HTTP_404_NOT_FOUND, detail="Reminder not found."
)

#: The set every account starts with. Chosen to be useful on day one rather
#: than leaving someone to invent their own break schedule from nothing.
DEFAULT_REMINDERS: tuple[dict, ...] = (
    {"key": "water", "label": "Drink water", "every_minutes": 45, "break_seconds": 0,
     "enabled": True},
    {"key": "stretch", "label": "Walk & stretch", "every_minutes": 60,
     "break_seconds": 300, "enabled": True},
    {"key": "eyes", "label": "Rest your eyes", "every_minutes": 20,
     "break_seconds": 20, "enabled": False},
    {"key": "outside", "label": "Touch grass", "every_minutes": 180,
     "break_seconds": 600, "enabled": True},
    {"key": "posture", "label": "Posture check", "every_minutes": 30,
     "break_seconds": 0, "enabled": False},
)

MAX_REMINDERS = 12


def _ensure_defaults(user: User, db: DbSession) -> list[Reminder]:
    """Give an account the starter set the first time it asks.

    Done here rather than at signup so accounts created before reminders
    existed get them too, without a data migration that would guess at what
    somebody wants.
    """
    existing = list(
        db.scalars(
            select(Reminder)
            .where(Reminder.user_id == user.id)
            .order_by(Reminder.sort_order, Reminder.created_at)
        ).all()
    )
    if existing:
        return existing

    created = [
        Reminder(user_id=user.id, sort_order=index, **spec)
        for index, spec in enumerate(DEFAULT_REMINDERS)
    ]
    db.add_all(created)
    db.commit()
    for reminder in created:
        db.refresh(reminder)
    return created


def _due_at(reminder: Reminder) -> datetime:
    anchor = reminder.last_fired_at or reminder.created_at
    if anchor.tzinfo is None:  # defensive: the column is timezone-aware
        anchor = anchor.replace(tzinfo=timezone.utc)
    return anchor + timedelta(minutes=reminder.every_minutes)


def _view(reminder: Reminder, now: datetime) -> ReminderResponse:
    due_at = _due_at(reminder)
    return ReminderResponse(
        id=reminder.id,
        key=reminder.key,
        label=reminder.label,
        every_minutes=reminder.every_minutes,
        break_seconds=reminder.break_seconds,
        enabled=reminder.enabled,
        sort_order=reminder.sort_order,
        due_in_seconds=int((due_at - now).total_seconds()),
        due_at=due_at,
    )


def _state(user: User, reminders: list[Reminder], now: datetime) -> RemindersState:
    paused_until = user.reminders_paused_until
    if paused_until is not None and paused_until.tzinfo is None:
        paused_until = paused_until.replace(tzinfo=timezone.utc)
    return RemindersState(
        enabled=user.reminders_enabled,
        paused_until=paused_until,
        paused=bool(paused_until and paused_until > now),
        # Soonest first, so the menu reads as a queue.
        reminders=sorted(
            (_view(r, now) for r in reminders), key=lambda r: r.due_in_seconds
        ),
    )


def _owned(db: DbSession, user_id: uuid.UUID, reminder_id: uuid.UUID) -> Reminder:
    """Look up inside this user's rows, so another user's id is simply absent."""
    reminder = db.scalar(
        select(Reminder).where(Reminder.id == reminder_id, Reminder.user_id == user_id)
    )
    if reminder is None:
        raise NOT_FOUND
    return reminder


@router.get("", response_model=RemindersState)
def read_reminders(current_user: CurrentUser, db: DbSession) -> RemindersState:
    reminders = _ensure_defaults(current_user, db)
    return _state(current_user, reminders, now_utc())


@router.post("", response_model=ReminderResponse, status_code=status.HTTP_201_CREATED)
def create_reminder(
    payload: ReminderCreate, current_user: CurrentUser, db: DbSession
) -> ReminderResponse:
    existing = _ensure_defaults(current_user, db)
    if len(existing) >= MAX_REMINDERS:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"That is the most reminders one account can have ({MAX_REMINDERS}). "
            "Remove one before adding another.",
        )

    reminder = Reminder(
        user_id=current_user.id,
        # Custom reminders get a unique key so the uniqueness rule still holds.
        key=f"custom-{uuid.uuid4().hex[:8]}",
        label=payload.label,
        every_minutes=payload.every_minutes,
        break_seconds=payload.break_seconds,
        enabled=True,
        sort_order=len(existing),
    )
    db.add(reminder)
    db.commit()
    db.refresh(reminder)
    return _view(reminder, now_utc())


@router.patch("/{reminder_id}", response_model=ReminderResponse)
def update_reminder(
    reminder_id: uuid.UUID,
    payload: ReminderUpdate,
    current_user: CurrentUser,
    db: DbSession,
) -> ReminderResponse:
    reminder = _owned(db, current_user.id, reminder_id)
    changes = payload.model_dump(exclude_unset=True)
    interval_changed = (
        "every_minutes" in changes and changes["every_minutes"] != reminder.every_minutes
    )

    for field, value in changes.items():
        setattr(reminder, field, value)

    # A new interval restarts the cycle, so "every 20 min" does not fire
    # immediately just because the old interval had nearly elapsed.
    if interval_changed or changes.get("enabled") is True:
        reminder.last_fired_at = now_utc()

    db.commit()
    db.refresh(reminder)
    return _view(reminder, now_utc())


@router.post("/{reminder_id}/done", response_model=ReminderResponse)
def mark_done(
    reminder_id: uuid.UUID, current_user: CurrentUser, db: DbSession
) -> ReminderResponse:
    """Acknowledge a reminder and start its next cycle from now."""
    reminder = _owned(db, current_user.id, reminder_id)
    reminder.last_fired_at = now_utc()
    db.commit()
    db.refresh(reminder)
    return _view(reminder, now_utc())


@router.delete(
    "/{reminder_id}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response
)
def delete_reminder(
    reminder_id: uuid.UUID, current_user: CurrentUser, db: DbSession
) -> Response:
    reminder = _owned(db, current_user.id, reminder_id)
    db.delete(reminder)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.put("/settings", response_model=RemindersState)
def update_settings(
    payload: SettingsUpdate, current_user: CurrentUser, db: DbSession
) -> RemindersState:
    current_user.reminders_enabled = payload.enabled
    db.commit()
    reminders = _ensure_defaults(current_user, db)
    return _state(current_user, reminders, now_utc())


@router.post("/pause", response_model=RemindersState)
def pause(payload: PauseRequest, current_user: CurrentUser, db: DbSession) -> RemindersState:
    now = now_utc()
    current_user.reminders_paused_until = (
        None if payload.minutes == 0 else now + timedelta(minutes=payload.minutes)
    )
    db.commit()
    reminders = _ensure_defaults(current_user, db)
    return _state(current_user, reminders, now_utc())


@router.post("/done-for-today", response_model=RemindersState)
def done_for_today(current_user: CurrentUser, db: DbSession) -> RemindersState:
    """Stay quiet until the user's own tomorrow, not the server's."""
    from zoneinfo import ZoneInfo

    zone = ZoneInfo(current_user.timezone)
    tomorrow = today_for_user(current_user.timezone) + timedelta(days=1)
    midnight_local = datetime.combine(tomorrow, datetime.min.time(), tzinfo=zone)
    current_user.reminders_paused_until = midnight_local.astimezone(timezone.utc)
    db.commit()
    reminders = _ensure_defaults(current_user, db)
    return _state(current_user, reminders, now_utc())
