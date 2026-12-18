"""Insight queries.

All aggregation happens in SQL against the ``session_quality`` view. Python's
only job here is to turn the result rows into a sentence.

Hour-of-day and weekday are taken in the user's own timezone
(``started_at AT TIME ZONE :tz``), so "best hours" means the hours the user
actually lived through, not UTC.
"""
from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import date, timedelta

from sqlalchemy import text
from sqlalchemy.orm import Session

RANGES: dict[str, tuple[int, str]] = {
    "7d": (7, "the last 7 days"),
    "4w": (28, "the last 4 weeks"),
    "3m": (90, "the last 3 months"),
}
DEFAULT_RANGE = "4w"

# The heatmap covers waking working hours only; outside this the grid is noise.
HEATMAP_START_HOUR = 7
HEATMAP_END_HOUR = 21

WEEKDAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
WEEKDAY_FULL = [
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday",
]

MIN_SESSIONS_FOR_SOUND_CLAIM = 5


@dataclass(frozen=True)
class RangeWindow:
    """A resolved ?range= value."""

    key: str
    days: int
    label: str
    start: date
    end: date

    @property
    def params(self) -> dict[str, object]:
        return {"start": self.start, "end": self.end}


def resolve_range(range_key: str | None, today: date) -> RangeWindow:
    key = range_key if range_key in RANGES else DEFAULT_RANGE
    days, label = RANGES[key]
    # ``end`` is exclusive and sits at tomorrow, so today's sessions are included.
    return RangeWindow(
        key=key,
        days=days,
        label=label,
        start=today - timedelta(days=days - 1),
        end=today + timedelta(days=1),
    )


def _base_params(user_id: uuid.UUID, timezone_name: str, window: RangeWindow) -> dict[str, object]:
    return {
        "user_id": str(user_id),
        "tz": timezone_name,
        **window.params,
    }


# --------------------------------------------------------------------------
# Summary cards
# --------------------------------------------------------------------------

_FOCUS_MINUTES_BETWEEN_SQL = text(
    """
    SELECT COALESCE(SUM(fs.actual_minutes), 0)::int AS minutes
    FROM focus_sessions fs
    WHERE fs.user_id = :user_id
      AND fs.status = 'completed'
      AND (fs.started_at AT TIME ZONE :tz)::date >= :start
      AND (fs.started_at AT TIME ZONE :tz)::date < :end
    """
)

_ESTIMATE_RATIO_SQL = text(
    """
    -- Compare planned against actual per task, counting only tasks that were
    -- both estimated and actually worked on.
    WITH per_task AS (
        SELECT
            t.id,
            t.estimate_minutes                      AS planned,
            SUM(fs.actual_minutes)::int             AS actual
        FROM tasks t
        JOIN focus_sessions fs
          ON fs.task_id = t.id
         AND fs.status = 'completed'
         AND fs.actual_minutes IS NOT NULL
        WHERE t.user_id = :user_id
          AND t.estimate_minutes IS NOT NULL
          AND (fs.started_at AT TIME ZONE :tz)::date >= :start
          AND (fs.started_at AT TIME ZONE :tz)::date < :end
        GROUP BY t.id, t.estimate_minutes
    )
    SELECT
        COALESCE(SUM(planned), 0)::int AS planned_total,
        COALESCE(SUM(actual), 0)::int  AS actual_total,
        COUNT(*)::int                  AS task_count
    FROM per_task
    """
)

_AVERAGE_ENERGY_SQL = text(
    """
    SELECT
        AVG(sq.energy)::float AS average_energy,
        COUNT(*)::int         AS session_count
    FROM session_quality sq
    WHERE sq.user_id = :user_id
      AND (sq.started_at AT TIME ZONE :tz)::date >= :start
      AND (sq.started_at AT TIME ZONE :tz)::date < :end
    """
)

_FOCUS_DAYS_SQL = text(
    """
    -- Every local day with at least one completed session, newest first.
    SELECT DISTINCT (fs.started_at AT TIME ZONE :tz)::date AS local_day
    FROM focus_sessions fs
    WHERE fs.user_id = :user_id
      AND fs.status = 'completed'
      AND fs.actual_minutes > 0
    ORDER BY local_day DESC
    LIMIT 400
    """
)


def focus_minutes_between(
    *, user_id: uuid.UUID, timezone_name: str, start: date, end: date, db: Session
) -> int:
    row = db.execute(
        _FOCUS_MINUTES_BETWEEN_SQL,
        {"user_id": str(user_id), "tz": timezone_name, "start": start, "end": end},
    ).one()
    return int(row.minutes)


def focus_streak_days(
    *, user_id: uuid.UUID, timezone_name: str, today: date, db: Session
) -> int:
    """Consecutive days up to today (or yesterday) with at least one session.

    Counting from yesterday when today is still empty avoids telling someone
    their streak is broken at 9am.
    """
    days = [row.local_day for row in db.execute(
        _FOCUS_DAYS_SQL, {"user_id": str(user_id), "tz": timezone_name}
    )]
    if not days:
        return 0

    focus_days = set(days)
    cursor = today if today in focus_days else today - timedelta(days=1)
    if cursor not in focus_days:
        return 0

    streak = 0
    while cursor in focus_days:
        streak += 1
        cursor -= timedelta(days=1)
    return streak


def estimate_ratio(
    *, user_id: uuid.UUID, timezone_name: str, window: RangeWindow, db: Session
) -> tuple[float | None, int]:
    """Actual divided by planned across the range, plus the task count."""
    row = db.execute(_ESTIMATE_RATIO_SQL, _base_params(user_id, timezone_name, window)).one()
    if row.task_count == 0 or row.planned_total == 0:
        return None, 0
    return round(row.actual_total / row.planned_total, 2), int(row.task_count)


def average_energy(
    *, user_id: uuid.UUID, timezone_name: str, window: RangeWindow, db: Session
) -> tuple[float | None, int]:
    row = db.execute(_AVERAGE_ENERGY_SQL, _base_params(user_id, timezone_name, window)).one()
    if row.session_count == 0 or row.average_energy is None:
        return None, 0
    return round(float(row.average_energy), 1), int(row.session_count)


# --------------------------------------------------------------------------
# Heatmap
# --------------------------------------------------------------------------

_HEATMAP_SQL = text(
    """
    SELECT
        EXTRACT(ISODOW FROM sq.started_at AT TIME ZONE :tz)::int AS weekday,
        EXTRACT(HOUR   FROM sq.started_at AT TIME ZONE :tz)::int AS hour,
        AVG(sq.quality_score)::float                            AS score,
        COUNT(*)::int                                           AS session_count
    FROM session_quality sq
    WHERE sq.user_id = :user_id
      AND (sq.started_at AT TIME ZONE :tz)::date >= :start
      AND (sq.started_at AT TIME ZONE :tz)::date < :end
    GROUP BY weekday, hour
    ORDER BY weekday, hour
    """
)

_BEST_WINDOW_SQL = text(
    """
    -- Best two-hour window: average quality of each hour paired with the next.
    WITH hourly AS (
        SELECT
            EXTRACT(ISODOW FROM sq.started_at AT TIME ZONE :tz)::int AS weekday,
            EXTRACT(HOUR   FROM sq.started_at AT TIME ZONE :tz)::int AS hour,
            AVG(sq.quality_score)::float                            AS score,
            COUNT(*)::int                                           AS session_count
        FROM session_quality sq
        WHERE sq.user_id = :user_id
          AND (sq.started_at AT TIME ZONE :tz)::date >= :start
          AND (sq.started_at AT TIME ZONE :tz)::date < :end
        GROUP BY weekday, hour
    ),
    windows AS (
        SELECT
            a.weekday,
            a.hour                                            AS start_hour,
            (a.score * a.session_count + b.score * b.session_count)
                / (a.session_count + b.session_count)         AS score,
            a.session_count + b.session_count                 AS session_count
        FROM hourly a
        JOIN hourly b
          ON b.weekday = a.weekday
         AND b.hour = a.hour + 1
    )
    SELECT weekday, start_hour, score, session_count
    FROM windows
    WHERE session_count >= 2
    ORDER BY score DESC, session_count DESC
    LIMIT 1
    """
)


def _format_hour(hour: int) -> str:
    """7 -> '7 am', 13 -> '1 pm', 12 -> '12 pm', 0 -> '12 am'."""
    suffix = "am" if hour < 12 else "pm"
    display = hour % 12
    if display == 0:
        display = 12
    return f"{display} {suffix}"


def format_hour_window(start_hour: int, length: int = 2) -> str:
    return f"{_format_hour(start_hour)} to {_format_hour(start_hour + length)}"


# Best two-hour window across a whole range, ignoring which weekday it fell on.
# The heatmap's version splits by weekday, which is right for a four-week grid but
# too sparse inside a single week -- hence this separate query for the report.
_BEST_WINDOW_OVERALL_SQL = text(
    """
    WITH hourly AS (
        SELECT
            EXTRACT(HOUR FROM sq.started_at AT TIME ZONE :tz)::int AS hour,
            AVG(sq.quality_score)::float                           AS score,
            COUNT(*)::int                                          AS session_count
        FROM session_quality sq
        WHERE sq.user_id = :user_id
          AND (sq.started_at AT TIME ZONE :tz)::date >= :start
          AND (sq.started_at AT TIME ZONE :tz)::date < :end
        GROUP BY hour
    ),
    windows AS (
        SELECT
            a.hour AS start_hour,
            (a.score * a.session_count + b.score * b.session_count)
                / (a.session_count + b.session_count) AS score,
            a.session_count + b.session_count         AS session_count
        FROM hourly a
        JOIN hourly b ON b.hour = a.hour + 1
    )
    SELECT start_hour, score, session_count
    FROM windows
    ORDER BY score DESC, session_count DESC
    LIMIT 1
    """
)


def best_hour_window(
    *, user_id: uuid.UUID, timezone_name: str, window: RangeWindow, db: Session
) -> dict[str, object] | None:
    """The strongest two-hour stretch of the day across the whole range."""
    row = db.execute(
        _BEST_WINDOW_OVERALL_SQL, _base_params(user_id, timezone_name, window)
    ).first()
    if row is None:
        return None
    return {
        "start_hour": row.start_hour,
        "score": round(row.score, 1),
        "session_count": row.session_count,
    }


def heatmap_rows(
    *, user_id: uuid.UUID, timezone_name: str, window: RangeWindow, db: Session
) -> tuple[list[dict[str, object]], dict[str, object] | None]:
    params = _base_params(user_id, timezone_name, window)
    cells = [
        {
            "weekday": row.weekday,
            "hour": row.hour,
            "score": round(row.score, 1) if row.score is not None else None,
            "session_count": row.session_count,
        }
        for row in db.execute(_HEATMAP_SQL, params)
        if HEATMAP_START_HOUR <= row.hour <= HEATMAP_END_HOUR
    ]

    best = db.execute(_BEST_WINDOW_SQL, params).first()
    best_window = (
        {
            "weekday": best.weekday,
            "start_hour": best.start_hour,
            "score": round(best.score, 1),
            "session_count": best.session_count,
        }
        if best is not None
        else None
    )
    return cells, best_window


# --------------------------------------------------------------------------
# Estimate accuracy by project
# --------------------------------------------------------------------------

_ESTIMATES_BY_PROJECT_SQL = text(
    """
    WITH per_task AS (
        SELECT
            t.id,
            t.project_id,
            t.estimate_minutes          AS planned,
            SUM(fs.actual_minutes)::int AS actual
        FROM tasks t
        JOIN focus_sessions fs
          ON fs.task_id = t.id
         AND fs.status = 'completed'
         AND fs.actual_minutes IS NOT NULL
        WHERE t.user_id = :user_id
          AND t.estimate_minutes IS NOT NULL
          AND (fs.started_at AT TIME ZONE :tz)::date >= :start
          AND (fs.started_at AT TIME ZONE :tz)::date < :end
        GROUP BY t.id, t.project_id, t.estimate_minutes
    )
    SELECT
        pt.project_id::text                   AS project_id,
        COALESCE(p.name, 'No project')        AS project_name,
        COALESCE(p.color, '#6B7280')          AS project_color,
        SUM(pt.planned)::int                  AS planned_minutes,
        SUM(pt.actual)::int                   AS actual_minutes,
        COUNT(*)::int                         AS task_count,
        (SUM(pt.actual)::float / NULLIF(SUM(pt.planned), 0)) AS ratio
    FROM per_task pt
    LEFT JOIN projects p ON p.id = pt.project_id
    GROUP BY pt.project_id, p.name, p.color
    HAVING SUM(pt.planned) > 0
    ORDER BY ratio DESC NULLS LAST
    """
)


def estimates_by_project(
    *, user_id: uuid.UUID, timezone_name: str, window: RangeWindow, db: Session
) -> list[dict[str, object]]:
    return [
        {
            "project_id": row.project_id,
            "project_name": row.project_name,
            "project_color": row.project_color,
            "ratio": round(float(row.ratio), 2),
            "planned_minutes": row.planned_minutes,
            "actual_minutes": row.actual_minutes,
            "task_count": row.task_count,
        }
        for row in db.execute(
            _ESTIMATES_BY_PROJECT_SQL, _base_params(user_id, timezone_name, window)
        )
    ]


# --------------------------------------------------------------------------
# Distractions
# --------------------------------------------------------------------------

_DISTRACTIONS_SQL = text(
    """
    WITH scoped AS (
        SELECT sq.session_id
        FROM session_quality sq
        WHERE sq.user_id = :user_id
          AND (sq.started_at AT TIME ZONE :tz)::date >= :start
          AND (sq.started_at AT TIME ZONE :tz)::date < :end
    )
    SELECT
        cid.distraction        AS distraction,
        COUNT(*)::int          AS count,
        (SELECT COUNT(*) FROM scoped)::int AS total_sessions
    FROM scoped
    JOIN check_ins ci        ON ci.session_id = scoped.session_id
    JOIN check_in_distractions cid ON cid.check_in_id = ci.id
    WHERE cid.distraction <> 'nothing'
    GROUP BY cid.distraction
    ORDER BY count DESC
    """
)


def distraction_counts(
    *, user_id: uuid.UUID, timezone_name: str, window: RangeWindow, db: Session
) -> tuple[list[dict[str, object]], int]:
    rows = list(db.execute(_DISTRACTIONS_SQL, _base_params(user_id, timezone_name, window)))
    total = rows[0].total_sessions if rows else 0
    bars = [
        {
            "distraction": row.distraction,
            "count": row.count,
            "share": round(row.count / total, 3) if total else 0.0,
        }
        for row in rows
    ]
    return bars, total


# --------------------------------------------------------------------------
# Sound vs focus
# --------------------------------------------------------------------------

_SOUNDS_SQL = text(
    """
    SELECT
        sq.sound                      AS sound,
        AVG(sq.quality_score)::float  AS average_quality,
        COUNT(*)::int                 AS session_count
    FROM session_quality sq
    WHERE sq.user_id = :user_id
      AND (sq.started_at AT TIME ZONE :tz)::date >= :start
      AND (sq.started_at AT TIME ZONE :tz)::date < :end
    GROUP BY sq.sound
    ORDER BY average_quality DESC
    """
)


def sound_quality(
    *, user_id: uuid.UUID, timezone_name: str, window: RangeWindow, db: Session
) -> list[dict[str, object]]:
    return [
        {
            "sound": row.sound,
            "average_quality": round(float(row.average_quality), 1),
            "session_count": row.session_count,
        }
        for row in db.execute(_SOUNDS_SQL, _base_params(user_id, timezone_name, window))
    ]
