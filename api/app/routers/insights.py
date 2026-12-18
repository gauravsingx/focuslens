"""Insight endpoints. Each one answers with numbers *and* the finding in words."""
from __future__ import annotations

from datetime import timedelta

from fastapi import APIRouter, Query

from app.deps import CurrentUser, DbSession
from app.schemas.insights import (
    DistractionBar,
    DistractionsResponse,
    EstimateBar,
    EstimatesResponse,
    HeatmapCell,
    HeatmapResponse,
    InsightsSummary,
    SoundBar,
    SoundsResponse,
    StatCard,
)
from app.services import insights as q
from app.services.timeutil import format_duration, today_for_user, week_start

router = APIRouter(prefix="/insights", tags=["insights"])

RangeQuery = Query(default=q.DEFAULT_RANGE, pattern="^(7d|4w|3m)$", alias="range")

DISTRACTION_LABELS = {
    "phone": "Phone",
    "people": "People",
    "noise": "Noise",
    "tiredness": "Tiredness",
    "nothing": "Nothing",
}

SOUND_LABELS = {
    "off": "No sound",
    "rain": "Rain",
    "brown_noise": "Brown noise",
    "lofi": "Lo-fi",
    "waves": "Waves",
    "cafe": "Café",
}


@router.get("/summary", response_model=InsightsSummary)
def read_summary(
    current_user: CurrentUser,
    db: DbSession,
    range_key: str = RangeQuery,
) -> InsightsSummary:
    """The four stat cards at the top of Insights."""
    today = today_for_user(current_user.timezone)
    window = q.resolve_range(range_key, today)
    common = {"user_id": current_user.id, "timezone_name": current_user.timezone, "db": db}

    this_week_start = week_start(today)
    last_week_start = this_week_start - timedelta(days=7)

    this_week = q.focus_minutes_between(
        start=this_week_start, end=today + timedelta(days=1), **common
    )
    last_week = q.focus_minutes_between(
        start=last_week_start, end=this_week_start, **common
    )

    if last_week > 0:
        difference = this_week - last_week
        percent = round(abs(difference) / last_week * 100)
        direction = "up" if difference > 0 else "down" if difference < 0 else "flat"
        change_label = (
            "same as last week"
            if direction == "flat"
            else f"{percent}% {'more' if direction == 'up' else 'less'} than last week"
        )
    else:
        direction = None
        change_label = "no focus recorded last week"

    ratio, task_count = q.estimate_ratio(window=window, **common)
    energy, energy_sessions = q.average_energy(window=window, **common)
    streak = q.focus_streak_days(today=today, **common)

    cards = [
        StatCard(
            key="deep_work",
            label="Deep work this week",
            value=format_duration(this_week),
            numeric=round(this_week / 60, 2),
            change_label=change_label,
            change_direction=direction,
        ),
        StatCard(
            key="estimate_accuracy",
            label="Estimate accuracy",
            value=f"{ratio}x" if ratio is not None else "Not enough data",
            numeric=ratio,
            note=(
                f"across {task_count} estimated task{'s' if task_count != 1 else ''}"
                if ratio is not None
                else "estimate a few tasks and focus on them"
            ),
        ),
        StatCard(
            key="focus_streak",
            label="Focus streak",
            value=f"{streak} day{'s' if streak != 1 else ''}",
            numeric=float(streak),
            note="consecutive days with a focus session" if streak else "start one today",
        ),
        StatCard(
            key="average_energy",
            label="Average energy",
            value=f"{energy} / 5" if energy is not None else "Not enough data",
            numeric=energy,
            note=(
                f"from {energy_sessions} check-in{'s' if energy_sessions != 1 else ''}"
                if energy is not None
                else "check in after a session to see this"
            ),
        ),
    ]
    return InsightsSummary(range_label=window.label, cards=cards)


@router.get("/heatmap", response_model=HeatmapResponse)
def read_heatmap(
    current_user: CurrentUser,
    db: DbSession,
    range_key: str = RangeQuery,
) -> HeatmapResponse:
    """Focus quality by weekday and hour, in the user's own timezone."""
    today = today_for_user(current_user.timezone)
    window = q.resolve_range(range_key, today)
    cells, best = q.heatmap_rows(
        user_id=current_user.id, timezone_name=current_user.timezone, window=window, db=db
    )

    if best is None:
        headline = "Not enough check-ins yet to find your best hours."
        best_window = None
    else:
        day_name = q.WEEKDAY_FULL[best["weekday"] - 1]  # type: ignore[index]
        best_window = q.format_hour_window(best["start_hour"])  # type: ignore[arg-type]
        weekday_group = "weekday" if best["weekday"] <= 5 else "weekend"  # type: ignore[operator]
        headline = (
            f"You focus best on {weekday_group} "
            f"{'mornings' if best['start_hour'] < 12 else 'afternoons'}, {best_window} "
            f"({day_name} is your strongest)."
        )

    return HeatmapResponse(
        headline=headline,
        hours=list(range(q.HEATMAP_START_HOUR, q.HEATMAP_END_HOUR + 1)),
        weekdays=q.WEEKDAY_LABELS,
        cells=[HeatmapCell(**cell) for cell in cells],  # type: ignore[arg-type]
        best_window=best_window,
    )


@router.get("/estimates", response_model=EstimatesResponse)
def read_estimates(
    current_user: CurrentUser,
    db: DbSession,
    range_key: str = RangeQuery,
) -> EstimatesResponse:
    """How far each project's real time ran past its estimate."""
    today = today_for_user(current_user.timezone)
    window = q.resolve_range(range_key, today)
    rows = q.estimates_by_project(
        user_id=current_user.id, timezone_name=current_user.timezone, window=window, db=db
    )

    if not rows:
        headline = "Estimate a few tasks and focus on them to see how accurate you are."
    else:
        worst = rows[0]
        ratio = worst["ratio"]
        if ratio > 1.1:
            headline = (
                f"{worst['project_name']} tasks took {ratio}x longer than you planned."
            )
        elif ratio < 0.9:
            headline = (
                f"You finish {worst['project_name']} tasks faster than you expect "
                f"({ratio}x of the estimate)."
            )
        else:
            headline = "Your estimates are close to reality across every project."

    return EstimatesResponse(
        headline=headline,
        bars=[EstimateBar(**row) for row in rows],  # type: ignore[arg-type]
    )


@router.get("/distractions", response_model=DistractionsResponse)
def read_distractions(
    current_user: CurrentUser,
    db: DbSession,
    range_key: str = RangeQuery,
) -> DistractionsResponse:
    today = today_for_user(current_user.timezone)
    window = q.resolve_range(range_key, today)
    rows, total = q.distraction_counts(
        user_id=current_user.id, timezone_name=current_user.timezone, window=window, db=db
    )

    if not rows:
        headline = (
            "No distractions recorded yet."
            if total == 0
            else "Nothing distracted you in any session this range. Rare and excellent."
        )
    else:
        top = rows[0]
        share = round(top["share"] * 100)  # type: ignore[operator]
        headline = (
            f"{DISTRACTION_LABELS[top['distraction']]} broke your focus in "  # type: ignore[index]
            f"{top['count']} of {total} sessions ({share}%)."
        )

    return DistractionsResponse(
        headline=headline,
        total_sessions=total,
        bars=[
            DistractionBar(
                distraction=row["distraction"],  # type: ignore[arg-type]
                label=DISTRACTION_LABELS[row["distraction"]],  # type: ignore[index]
                count=row["count"],  # type: ignore[arg-type]
                share=row["share"],  # type: ignore[arg-type]
            )
            for row in rows
        ],
    )


@router.get("/sounds", response_model=SoundsResponse)
def read_sounds(
    current_user: CurrentUser,
    db: DbSession,
    range_key: str = RangeQuery,
) -> SoundsResponse:
    """Average focus quality for each sound the user actually used."""
    today = today_for_user(current_user.timezone)
    window = q.resolve_range(range_key, today)
    rows = q.sound_quality(
        user_id=current_user.id, timezone_name=current_user.timezone, window=window, db=db
    )

    # Only make a claim about a sound with a real sample behind it.
    confident = [r for r in rows if r["session_count"] >= q.MIN_SESSIONS_FOR_SOUND_CLAIM]  # type: ignore[operator]
    if not confident:
        headline = (
            f"Use a sound for at least {q.MIN_SESSIONS_FOR_SOUND_CLAIM} sessions "
            "to see whether it helps."
        )
    else:
        best = confident[0]
        headline = (
            f"{SOUND_LABELS[best['sound']]} gives you your best focus "  # type: ignore[index]
            f"({best['average_quality']} out of 100 across "
            f"{best['session_count']} sessions)."
        )

    return SoundsResponse(
        headline=headline,
        bars=[
            SoundBar(
                sound=row["sound"],  # type: ignore[arg-type]
                label=SOUND_LABELS.get(row["sound"], str(row["sound"])),  # type: ignore[arg-type]
                average_quality=row["average_quality"],  # type: ignore[arg-type]
                session_count=row["session_count"],  # type: ignore[arg-type]
            )
            for row in rows
        ],
    )
