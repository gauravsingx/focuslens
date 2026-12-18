"""The quick-add line parser. Pure function, so tested directly."""
from __future__ import annotations

from datetime import date

import pytest

from app.services.quick_add import parse_quick_add

TODAY = date(2026, 12, 18)  # a Friday


@pytest.mark.parametrize(
    ("line", "title", "project", "estimate", "due"),
    [
        ("Just a plain task", "Just a plain task", None, None, None),
        (
            "Write the API docs #focuslens ~45m !today",
            "Write the API docs",
            "focuslens",
            45,
            TODAY,
        ),
        ("Refactor sessions ~1h30m !tomorrow", "Refactor sessions", None, 90, date(2026, 12, 19)),
        ('Deep thinking #"deep work" ~2h', "Deep thinking", "deep work", 120, None),
        ("Review PR ~90 !2026-12-25 #coding", "Review PR", "coding", 90, date(2026, 12, 25)),
        ("Email Dana ~2h", "Email Dana", None, 120, None),
        # Tokens may appear in any order, and anywhere in the line.
        ("~30m !today #admin File expenses", "File expenses", "admin", 30, TODAY),
    ],
)
def test_parses_each_token(
    line: str,
    title: str,
    project: str | None,
    estimate: int | None,
    due: date | None,
) -> None:
    parsed = parse_quick_add(line, today=TODAY)
    assert parsed.title == title
    assert parsed.project_name == project
    assert parsed.estimate_minutes == estimate
    assert parsed.due_date == due


def test_a_bare_tilde_is_not_an_estimate() -> None:
    parsed = parse_quick_add("Think ~ about it", today=TODAY)
    assert parsed.estimate_minutes is None
    assert "Think" in parsed.title


def test_an_absurd_estimate_is_ignored() -> None:
    # More than 24 hours is a typo, not an estimate.
    parsed = parse_quick_add("Big job ~5000m", today=TODAY)
    assert parsed.estimate_minutes is None


def test_whitespace_is_collapsed_in_the_title() -> None:
    parsed = parse_quick_add("  Tidy   up   #admin  ", today=TODAY)
    assert parsed.title == "Tidy up"
