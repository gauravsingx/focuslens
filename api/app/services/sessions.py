"""Focus session timing.

Everything about "how much time is left" is derived from stored timestamps:

    elapsed = (now - started_at) - paused_seconds - current_pause
    remaining = (planned_minutes + extended_minutes) * 60 - elapsed

No counter is ever incremented on a tick, so a backgrounded tab, a sleeping
laptop and a page refresh all produce the same answer. Flow mode has no end, so
``remaining_seconds`` is None and the UI counts up instead.
"""
from __future__ import annotations

from datetime import datetime

from app.models import CheckIn, FocusSession
from app.schemas.sessions import SessionResponse
from app.services.timeutil import now_utc

SECONDS_PER_MINUTE = 60


def current_pause_seconds(session: FocusSession, *, at: datetime) -> int:
    """Seconds spent inside the pause that is open right now (0 if running)."""
    if session.status != "paused" or session.paused_at is None:
        return 0
    return max(0, int((at - session.paused_at).total_seconds()))


def elapsed_seconds(session: FocusSession, *, at: datetime | None = None) -> int:
    """Seconds of actual focus so far, excluding every paused stretch."""
    moment = at or now_utc()
    end = session.ended_at or moment
    gross = int((end - session.started_at).total_seconds())
    paused = session.paused_seconds + current_pause_seconds(session, at=moment)
    return max(0, gross - paused)


def total_planned_seconds(session: FocusSession) -> int | None:
    """Target length including any '+5 min' extensions. None in flow mode."""
    if session.mode == "flow" or session.planned_minutes is None:
        return None
    return (session.planned_minutes + session.extended_minutes) * SECONDS_PER_MINUTE


def remaining_seconds(session: FocusSession, *, at: datetime | None = None) -> int | None:
    """Seconds left, floored at zero. None in flow mode."""
    planned = total_planned_seconds(session)
    if planned is None:
        return None
    return max(0, planned - elapsed_seconds(session, at=at))


def is_due_to_end(session: FocusSession, *, at: datetime | None = None) -> bool:
    """True when a countdown session has run past its planned length."""
    left = remaining_seconds(session, at=at)
    return left is not None and left <= 0


def to_response(session: FocusSession, *, at: datetime | None = None) -> SessionResponse:
    """Serialise a session together with its derived timing."""
    moment = at or now_utc()
    finished = session.status in ("completed", "stopped")
    return SessionResponse(
        id=session.id,
        task_id=session.task_id,
        task_title=session.task.title if session.task else None,
        mode=session.mode,
        status=session.status,
        planned_minutes=session.planned_minutes,
        started_at=session.started_at,
        ended_at=session.ended_at,
        actual_minutes=session.actual_minutes,
        sound=session.sound,
        session_index=session.session_index,
        paused_seconds=session.paused_seconds + current_pause_seconds(session, at=moment),
        paused_at=session.paused_at,
        extended_minutes=session.extended_minutes,
        remaining_seconds=remaining_seconds(session, at=moment),
        elapsed_seconds=elapsed_seconds(session, at=moment),
        needs_check_in=finished and session.check_in is None,
    )


def close_session(session: FocusSession, *, status: str, at: datetime | None = None) -> None:
    """Finish or stop a session, recording how long it actually ran.

    ``actual_minutes`` is rounded to the nearest minute but never to zero for a
    session that genuinely ran, so short bursts still count as one minute.
    """
    moment = at or now_utc()
    if session.status == "paused" and session.paused_at is not None:
        session.paused_seconds += current_pause_seconds(session, at=moment)
        session.paused_at = None

    session.ended_at = moment
    session.status = status

    seconds = elapsed_seconds(session, at=moment)
    minutes = round(seconds / SECONDS_PER_MINUTE)
    session.actual_minutes = max(1, minutes) if seconds >= 30 else 0


def quality_score(check_in: CheckIn) -> int:
    """Mirror of the ``session_quality`` SQL view, for immediate API responses.

    energy 1-5 scaled to 0-100, minus 15 when nothing planned got finished,
    minus 10 for each real distraction, clamped to 0-100.
    """
    score = (check_in.energy - 1) * 25
    if check_in.finished == "no":
        score -= 15
    real_distractions = [d for d in check_in.distractions if d.distraction != "nothing"]
    score -= 10 * len(real_distractions)
    return max(0, min(100, score))
