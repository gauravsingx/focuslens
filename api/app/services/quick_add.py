"""Parser for the one-line quick-add box.

Grammar (tokens may appear in any order, anywhere in the line):

    #project      -> project name, quoted for multi-word: #"deep work"
    ~45m ~1h ~90  -> estimate; bare numbers are minutes, h/m suffixes understood
    !today        -> due today
    !tomorrow     -> due tomorrow
    !2026-12-25   -> due on an explicit date

Whatever is left over, with whitespace collapsed, becomes the title.
Parsing lives on the server so web, mobile and tests all behave identically.
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date, timedelta

PROJECT_TOKEN = re.compile(r'#(?:"([^"]{1,80})"|([^\s#~!]{1,80}))')
ESTIMATE_TOKEN = re.compile(r"~(?:(\d{1,2})\s*h)?\s*(?:(\d{1,4})\s*m?)?(?=\s|$)", re.IGNORECASE)
DUE_TOKEN = re.compile(r"!(today|tomorrow|\d{4}-\d{2}-\d{2})\b", re.IGNORECASE)

MAX_ESTIMATE_MINUTES = 24 * 60


@dataclass(frozen=True)
class ParsedQuickAdd:
    """The structured result of one quick-add line."""

    title: str
    project_name: str | None
    estimate_minutes: int | None
    due_date: date | None


def parse_quick_add(text: str, *, today: date) -> ParsedQuickAdd:
    """Turn a quick-add line into task fields.

    ``today`` is passed in (already converted to the user's timezone) rather than
    read from the clock, so "!today" means the user's today, not the server's.
    """
    remaining = text
    project_name: str | None = None
    estimate_minutes: int | None = None
    due_date: date | None = None

    project_match = PROJECT_TOKEN.search(remaining)
    if project_match:
        project_name = (project_match.group(1) or project_match.group(2)).strip()
        remaining = _cut(remaining, project_match.span())

    due_match = DUE_TOKEN.search(remaining)
    if due_match:
        due_date = _parse_due(due_match.group(1).lower(), today)
        remaining = _cut(remaining, due_match.span())

    for estimate_match in ESTIMATE_TOKEN.finditer(remaining):
        hours, minutes = estimate_match.group(1), estimate_match.group(2)
        if hours is None and minutes is None:
            continue  # a bare "~" is not an estimate
        total = (int(hours or 0) * 60) + int(minutes or 0)
        if 0 < total <= MAX_ESTIMATE_MINUTES:
            estimate_minutes = total
            remaining = _cut(remaining, estimate_match.span())
        break

    title = " ".join(remaining.split())
    return ParsedQuickAdd(
        title=title,
        project_name=project_name,
        estimate_minutes=estimate_minutes,
        due_date=due_date,
    )


def _cut(text: str, span: tuple[int, int]) -> str:
    """Remove a matched token, leaving a space so words do not run together."""
    start, end = span
    return f"{text[:start]} {text[end:]}"


def _parse_due(token: str, today: date) -> date:
    if token == "today":
        return today
    if token == "tomorrow":
        return today + timedelta(days=1)
    return date.fromisoformat(token)
