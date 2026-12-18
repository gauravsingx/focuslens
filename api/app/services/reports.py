"""Weekly report: a handful of plain sentences about the week just finished.

Each sentence comes from one rule, and a rule stays silent unless it has enough
evidence to be worth saying. The queries are the same ones Insights uses, so the
report can never contradict the charts.
"""
from __future__ import annotations

import uuid
from datetime import date, timedelta

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.models import User, WeeklyReport
from app.services import insights as q
from app.services.timeutil import format_duration, today_for_user, week_start

MIN_SESSIONS_FOR_WINDOW_CLAIM = 3
MIN_SESSIONS_FOR_SOUND_CLAIM = q.MIN_SESSIONS_FOR_SOUND_CLAIM
MAX_SENTENCES = 5

_TASKS_DONE_SQL = text(
    """
    SELECT COUNT(*)::int AS done_count
    FROM tasks t
    WHERE t.user_id = :user_id
      AND t.status = 'done'
      AND t.completed_at IS NOT NULL
      AND (t.completed_at AT TIME ZONE :tz)::date >= :start
      AND (t.completed_at AT TIME ZONE :tz)::date < :end
    """
)

_WEEK_SESSION_COUNT_SQL = text(
    """
    SELECT COUNT(*)::int AS session_count
    FROM session_quality sq
    WHERE sq.user_id = :user_id
      AND (sq.started_at AT TIME ZONE :tz)::date >= :start
      AND (sq.started_at AT TIME ZONE :tz)::date < :end
    """
)


def _window(start: date, end: date) -> q.RangeWindow:
    """Wrap an explicit week as the range object the insight queries expect."""
    return q.RangeWindow(key="week", days=(end - start).days, label="this week", start=start, end=end)


def _count(sql, *, user_id: uuid.UUID, tz: str, start: date, end: date, db: Session) -> int:
    row = db.execute(
        sql, {"user_id": str(user_id), "tz": tz, "start": start, "end": end}
    ).one()
    return int(row[0])


def build_sentences(
    *, user: User, week_start_date: date, db: Session
) -> list[str]:
    """Produce 3-5 sentences about the week beginning ``week_start_date``."""
    week_end = week_start_date + timedelta(days=7)
    previous_start = week_start_date - timedelta(days=7)

    window = _window(week_start_date, week_end)
    common = {"user_id": user.id, "timezone_name": user.timezone, "db": db}
    sentences: list[str] = []

    minutes = q.focus_minutes_between(start=week_start_date, end=week_end, **common)
    sessions = _count(
        _WEEK_SESSION_COUNT_SQL,
        user_id=user.id,
        tz=user.timezone,
        start=week_start_date,
        end=week_end,
        db=db,
    )

    # Rule 0: nothing happened. Say so plainly rather than inventing findings.
    if minutes == 0:
        return [
            "You did not record any focus sessions this week.",
            "Start one from the Today screen and the next report will have something to say.",
        ]

    previous_minutes = q.focus_minutes_between(
        start=previous_start, end=week_start_date, **common
    )

    # Rule 1: how much focus, and how that compares with last week.
    if previous_minutes > 0:
        difference = minutes - previous_minutes
        percent = round(abs(difference) / previous_minutes * 100)
        if percent < 5:
            comparison = "about the same as the week before"
        else:
            comparison = (
                f"{percent}% {'more' if difference > 0 else 'less'} than the week before"
            )
        sentences.append(
            f"You focused for {format_duration(minutes)} across {sessions} sessions, "
            f"{comparison}."
        )
    else:
        sentences.append(
            f"You focused for {format_duration(minutes)} across {sessions} sessions."
        )

    # Rule 2: the best two-hour window of the day.
    best = q.best_hour_window(
        user_id=user.id, timezone_name=user.timezone, window=window, db=db
    )
    if best is not None and best["session_count"] >= MIN_SESSIONS_FOR_WINDOW_CLAIM:
        sentences.append(
            f"Your sharpest stretch was {q.format_hour_window(best['start_hour'])}, "
            f"scoring {best['score']} out of 100 across "
            f"{best['session_count']} sessions."
        )

    # Rule 3: the project whose estimates were furthest off.
    estimates = q.estimates_by_project(
        user_id=user.id, timezone_name=user.timezone, window=window, db=db
    )
    if estimates:
        worst = estimates[0]
        if worst["ratio"] >= 1.2:
            sentences.append(
                f"{worst['project_name']} tasks took {worst['ratio']}x longer than "
                f"you planned -- {format_duration(worst['actual_minutes'])} against "
                f"an estimated {format_duration(worst['planned_minutes'])}."
            )
        elif worst["ratio"] <= 0.8:
            sentences.append(
                f"You over-estimated {worst['project_name']}: it took only "
                f"{worst['ratio']}x the time you set aside."
            )

    # Rule 4: the top distraction.
    distractions, total = q.distraction_counts(
        user_id=user.id, timezone_name=user.timezone, window=window, db=db
    )
    if distractions and total:
        top = distractions[0]
        sentences.append(
            f"{top['distraction'].capitalize()} was your most common distraction, "
            f"affecting {top['count']} of {total} sessions."
        )

    # Rule 5: the best sound, only with a real sample behind it.
    sounds = q.sound_quality(
        user_id=user.id, timezone_name=user.timezone, window=window, db=db
    )
    confident = [s for s in sounds if s["session_count"] >= MIN_SESSIONS_FOR_SOUND_CLAIM]
    if confident:
        best_sound = confident[0]
        if best_sound["sound"] != "off":
            sentences.append(
                f"You focused best with {best_sound['sound'].replace('_', ' ')} playing "
                f"({best_sound['average_quality']} out of 100 across "
                f"{best_sound['session_count']} sessions)."
            )

    # Rule 6: what actually got finished.
    done_this_week = _count(
        _TASKS_DONE_SQL,
        user_id=user.id,
        tz=user.timezone,
        start=week_start_date,
        end=week_end,
        db=db,
    )
    done_last_week = _count(
        _TASKS_DONE_SQL,
        user_id=user.id,
        tz=user.timezone,
        start=previous_start,
        end=week_start_date,
        db=db,
    )
    if done_this_week or done_last_week:
        if done_last_week:
            change = done_this_week - done_last_week
            trend = (
                "the same as last week"
                if change == 0
                else f"{abs(change)} {'more' if change > 0 else 'fewer'} than last week"
            )
            sentences.append(
                f"You finished {done_this_week} task"
                f"{'s' if done_this_week != 1 else ''}, {trend}."
            )
        else:
            sentences.append(
                f"You finished {done_this_week} task"
                f"{'s' if done_this_week != 1 else ''} this week."
            )

    return sentences[:MAX_SENTENCES]


def generate_report(
    *, user: User, week_start_date: date, db: Session, overwrite: bool = True
) -> WeeklyReport:
    """Build and store one week's report, replacing any existing one."""
    existing = db.query(WeeklyReport).filter(
        WeeklyReport.user_id == user.id, WeeklyReport.week_start == week_start_date
    ).one_or_none()

    sentences = build_sentences(user=user, week_start_date=week_start_date, db=db)

    if existing is not None:
        if not overwrite:
            return existing
        existing.sentences = sentences
        db.commit()
        db.refresh(existing)
        return existing

    report = WeeklyReport(
        user_id=user.id, week_start=week_start_date, sentences=sentences
    )
    db.add(report)
    db.commit()
    db.refresh(report)
    return report


def last_complete_week(user: User) -> date:
    """Monday of the most recently finished week, in the user's timezone."""
    today = today_for_user(user.timezone)
    return week_start(today) - timedelta(days=7)


def generate_for_all_users(db: Session) -> int:
    """Run the weekly job for everyone. Returns how many reports were written."""
    from sqlalchemy import select

    written = 0
    for user in db.scalars(select(User)):
        try:
            generate_report(user=user, week_start_date=last_complete_week(user), db=db)
            written += 1
        except Exception as error:  # noqa: BLE001 - one bad user must not stop the job
            db.rollback()
            print(f"Weekly report failed for {user.email}: {error}")
    return written
