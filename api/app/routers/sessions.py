"""Starting, pausing, extending and ending focus sessions, plus the check-in."""
from __future__ import annotations

import uuid

from fastapi import APIRouter, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.deps import CurrentUser, DbSession
from app.models import CheckIn, CheckInDistraction, FocusSession, Task, User
from app.routers.tasks import get_owned_task
from app.schemas.sessions import (
    POMODOROS_BEFORE_LONG_BREAK,
    CheckInRequest,
    CheckInResponse,
    SessionExtendRequest,
    SessionResponse,
    SessionSoundRequest,
    SessionStartRequest,
)
from app.services.sessions import close_session, quality_score, to_response
from app.services.timeutil import day_bounds_utc, now_utc, today_for_user

router = APIRouter(prefix="/sessions", tags=["sessions"])

LIVE_STATUSES = ("active", "paused")


def _load_session(session_id: uuid.UUID, user_id: uuid.UUID, db: Session) -> FocusSession:
    found = db.scalar(
        select(FocusSession)
        .options(selectinload(FocusSession.task), selectinload(FocusSession.check_in))
        .where(FocusSession.id == session_id, FocusSession.user_id == user_id)
    )
    if found is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found.")
    return found


def _live_session(user_id: uuid.UUID, db: Session) -> FocusSession | None:
    """The one session that is currently running or paused, if any."""
    return db.scalar(
        select(FocusSession)
        .options(selectinload(FocusSession.task), selectinload(FocusSession.check_in))
        .where(FocusSession.user_id == user_id, FocusSession.status.in_(LIVE_STATUSES))
        .order_by(FocusSession.started_at.desc())
    )


def _require_live(session: FocusSession) -> None:
    if session.status not in LIVE_STATUSES:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="That session has already ended.",
        )


def _next_session_index(user: User, db: Session) -> int:
    """Position in the pomodoro cycle, 1 to 4, based on today's finished sessions."""
    day_start, day_end = day_bounds_utc(today_for_user(user.timezone), user.timezone)
    finished_today = db.scalar(
        select(func.count(FocusSession.id)).where(
            FocusSession.user_id == user.id,
            FocusSession.status == "completed",
            FocusSession.mode == "pomodoro",
            FocusSession.started_at >= day_start,
            FocusSession.started_at < day_end,
        )
    ) or 0
    return int(finished_today % POMODOROS_BEFORE_LONG_BREAK) + 1


@router.get("/active", response_model=SessionResponse | None)
def read_active_session(current_user: CurrentUser, db: DbSession) -> SessionResponse | None:
    """What the timer should show after a refresh.

    Also surfaces a finished session that still owes a check-in, so the check-in
    card reappears if the user closed the tab before answering it.
    """
    live = _live_session(current_user.id, db)
    if live is not None:
        return to_response(live)

    awaiting = db.scalar(
        select(FocusSession)
        .options(selectinload(FocusSession.task), selectinload(FocusSession.check_in))
        .outerjoin(CheckIn, CheckIn.session_id == FocusSession.id)
        .where(
            FocusSession.user_id == current_user.id,
            FocusSession.status == "completed",
            CheckIn.id.is_(None),
        )
        .order_by(FocusSession.ended_at.desc())
    )
    return to_response(awaiting) if awaiting is not None else None


@router.post("/start", response_model=SessionResponse, status_code=status.HTTP_201_CREATED)
def start_session(
    payload: SessionStartRequest, current_user: CurrentUser, db: DbSession
) -> SessionResponse:
    """Begin a focus session. Only one can be live at a time."""
    if _live_session(current_user.id, db) is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A focus session is already running. Finish or stop it first.",
        )

    task: Task | None = None
    if payload.task_id is not None:
        task = get_owned_task(payload.task_id, current_user.id, db)
        if task.status == "done":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="That task is already done.",
            )

    if payload.mode == "flow":
        planned = None
    else:
        planned = payload.planned_minutes or current_user.default_focus_minutes

    session = FocusSession(
        user_id=current_user.id,
        task_id=task.id if task else None,
        mode=payload.mode,
        planned_minutes=planned,
        started_at=now_utc(),
        sound=payload.sound,
        status="active",
        session_index=_next_session_index(current_user, db)
        if payload.mode == "pomodoro"
        else 1,
    )
    db.add(session)

    # Starting work on a task is what moves it to "in progress".
    if task is not None and task.status == "not_started":
        task.status = "in_progress"

    db.commit()
    return to_response(_load_session(session.id, current_user.id, db))


@router.post("/{session_id}/pause", response_model=SessionResponse)
def pause_session(
    session_id: uuid.UUID, current_user: CurrentUser, db: DbSession
) -> SessionResponse:
    session = _load_session(session_id, current_user.id, db)
    _require_live(session)
    if session.status == "paused":
        return to_response(session)

    session.status = "paused"
    session.paused_at = now_utc()
    db.commit()
    return to_response(_load_session(session.id, current_user.id, db))


@router.post("/{session_id}/resume", response_model=SessionResponse)
def resume_session(
    session_id: uuid.UUID, current_user: CurrentUser, db: DbSession
) -> SessionResponse:
    session = _load_session(session_id, current_user.id, db)
    _require_live(session)
    if session.status == "active":
        return to_response(session)

    # Bank the pause that just ended, so elapsed time stays accurate.
    moment = now_utc()
    if session.paused_at is not None:
        session.paused_seconds += max(0, int((moment - session.paused_at).total_seconds()))
    session.paused_at = None
    session.status = "active"
    db.commit()
    return to_response(_load_session(session.id, current_user.id, db))


@router.post("/{session_id}/extend", response_model=SessionResponse)
def extend_session(
    session_id: uuid.UUID,
    payload: SessionExtendRequest,
    current_user: CurrentUser,
    db: DbSession,
) -> SessionResponse:
    session = _load_session(session_id, current_user.id, db)
    _require_live(session)
    if session.mode == "flow":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Flow sessions have no end to extend.",
        )
    session.extended_minutes += payload.minutes
    db.commit()
    return to_response(_load_session(session.id, current_user.id, db))


@router.post("/{session_id}/sound", response_model=SessionResponse)
def change_sound(
    session_id: uuid.UUID,
    payload: SessionSoundRequest,
    current_user: CurrentUser,
    db: DbSession,
) -> SessionResponse:
    """Record a sound change mid-session so 'sound vs focus' stays honest."""
    session = _load_session(session_id, current_user.id, db)
    _require_live(session)
    session.sound = payload.sound
    db.commit()
    return to_response(_load_session(session.id, current_user.id, db))


@router.post("/{session_id}/finish", response_model=SessionResponse)
def finish_session(
    session_id: uuid.UUID, current_user: CurrentUser, db: DbSession
) -> SessionResponse:
    """End a session and count it. The check-in comes next."""
    session = _load_session(session_id, current_user.id, db)
    _require_live(session)
    close_session(session, status="completed")
    db.commit()
    return to_response(_load_session(session.id, current_user.id, db))


@router.post("/{session_id}/stop", response_model=SessionResponse)
def stop_session(
    session_id: uuid.UUID, current_user: CurrentUser, db: DbSession
) -> SessionResponse:
    """Abandon a session. Stopped sessions are kept but excluded from insights."""
    session = _load_session(session_id, current_user.id, db)
    _require_live(session)
    close_session(session, status="stopped")
    db.commit()
    return to_response(_load_session(session.id, current_user.id, db))


@router.post(
    "/{session_id}/check-in",
    response_model=CheckInResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_check_in(
    session_id: uuid.UUID,
    payload: CheckInRequest,
    current_user: CurrentUser,
    db: DbSession,
) -> CheckInResponse:
    """The 5-second question after a session ends."""
    session = _load_session(session_id, current_user.id, db)

    if session.status in LIVE_STATUSES:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Finish the session before checking in.",
        )
    if session.check_in is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This session already has a check-in.",
        )

    check_in = CheckIn(
        session_id=session.id,
        finished=payload.finished,
        energy=payload.energy,
    )
    db.add(check_in)
    db.flush()

    chosen = payload.distractions or ["nothing"]
    db.add_all(
        CheckInDistraction(check_in_id=check_in.id, distraction=value) for value in chosen
    )
    db.flush()
    db.refresh(check_in)

    score = quality_score(check_in)
    db.commit()

    return CheckInResponse(
        session_id=session.id,
        finished=check_in.finished,
        energy=check_in.energy,
        distractions=chosen,
        quality_score=score,
        created_at=check_in.created_at,
    )
