"""Timezone helpers.

Everything is stored in UTC. These helpers are the single place where a stored
instant becomes a date or an hour-of-day in the user's own timezone -- which is
what makes "best hours" and "due today" mean what the user expects.
"""
from __future__ import annotations

from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError


def user_zone(timezone_name: str) -> ZoneInfo:
    """Resolve a timezone name, falling back to UTC rather than raising."""
    try:
        return ZoneInfo(timezone_name)
    except (ZoneInfoNotFoundError, ValueError):
        return ZoneInfo("UTC")


def now_utc() -> datetime:
    return datetime.now(UTC)


def today_for_user(timezone_name: str, *, at: datetime | None = None) -> date:
    """The calendar date it currently is for the user."""
    moment = at or now_utc()
    return moment.astimezone(user_zone(timezone_name)).date()


def day_bounds_utc(day: date, timezone_name: str) -> tuple[datetime, datetime]:
    """UTC half-open range [start, end) covering one local calendar day."""
    zone = user_zone(timezone_name)
    start_local = datetime.combine(day, time.min, tzinfo=zone)
    end_local = datetime.combine(day + timedelta(days=1), time.min, tzinfo=zone)
    return start_local.astimezone(UTC), end_local.astimezone(UTC)


def week_start(day: date) -> date:
    """The Monday of the week containing ``day``."""
    return day - timedelta(days=day.weekday())


def greeting_for(timezone_name: str, *, at: datetime | None = None) -> str:
    """'morning' / 'afternoon' / 'evening' in the user's local time."""
    local_hour = (at or now_utc()).astimezone(user_zone(timezone_name)).hour
    if local_hour < 12:
        return "morning"
    if local_hour < 18:
        return "afternoon"
    return "evening"


def format_duration(total_minutes: int) -> str:
    """Render minutes the way the UI shows them: '3h 50m', '45m', '0m'."""
    minutes = max(0, int(total_minutes))
    hours, rest = divmod(minutes, 60)
    if hours and rest:
        return f"{hours}h {rest}m"
    if hours:
        return f"{hours}h"
    return f"{rest}m"
