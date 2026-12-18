"""Insight response bodies.

Every chart carries a ``headline``: the finding stated in words, so the user does
not have to interpret the picture themselves.
"""
from __future__ import annotations

from pydantic import BaseModel


class StatCard(BaseModel):
    key: str
    label: str
    value: str
    # Raw number behind ``value``, for charts and tests.
    numeric: float | None = None
    change_label: str | None = None
    change_direction: str | None = None  # 'up' | 'down' | 'flat' | None
    note: str | None = None


class InsightsSummary(BaseModel):
    range_label: str
    cards: list[StatCard]


class HeatmapCell(BaseModel):
    weekday: int  # 1 = Monday ... 7 = Sunday
    hour: int  # local hour, 7..21
    score: float | None
    session_count: int


class HeatmapResponse(BaseModel):
    headline: str
    hours: list[int]
    weekdays: list[str]
    cells: list[HeatmapCell]
    best_window: str | None = None


class EstimateBar(BaseModel):
    project_id: str | None
    project_name: str
    project_color: str
    ratio: float
    planned_minutes: int
    actual_minutes: int
    task_count: int


class EstimatesResponse(BaseModel):
    headline: str
    bars: list[EstimateBar]


class DistractionBar(BaseModel):
    distraction: str
    label: str
    count: int
    share: float


class DistractionsResponse(BaseModel):
    headline: str
    bars: list[DistractionBar]
    total_sessions: int


class SoundBar(BaseModel):
    sound: str
    label: str
    average_quality: float
    session_count: int


class SoundsResponse(BaseModel):
    headline: str
    bars: list[SoundBar]
