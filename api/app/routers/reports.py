"""Weekly reports: list past reports and generate one on demand."""
from __future__ import annotations

import uuid
from datetime import date

from fastapi import APIRouter, HTTPException, Query, status
from pydantic import BaseModel, ConfigDict
from sqlalchemy import select

from app.deps import CurrentUser, DbSession
from app.models import WeeklyReport
from app.services.reports import generate_report, last_complete_week
from app.services.timeutil import week_start

router = APIRouter(prefix="/reports", tags=["reports"])


class WeeklyReportResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    week_start: date
    sentences: list[str]
    created_at: object


class GenerateRequest(BaseModel):
    """Optional week to (re)generate. Defaults to the last complete week."""

    week_start: date | None = None


@router.get("", response_model=list[WeeklyReportResponse])
def list_reports(
    current_user: CurrentUser,
    db: DbSession,
    limit: int = Query(default=26, ge=1, le=104),
) -> list[WeeklyReport]:
    return list(
        db.scalars(
            select(WeeklyReport)
            .where(WeeklyReport.user_id == current_user.id)
            .order_by(WeeklyReport.week_start.desc())
            .limit(limit)
        )
    )


@router.post("/generate", response_model=WeeklyReportResponse, status_code=status.HTTP_201_CREATED)
def generate(
    payload: GenerateRequest,
    current_user: CurrentUser,
    db: DbSession,
) -> WeeklyReport:
    """Generate a report now, rather than waiting for Sunday night."""
    target = payload.week_start or last_complete_week(current_user)
    normalised = week_start(target)  # always anchor on a Monday

    if normalised > last_complete_week(current_user):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="That week has not finished yet. Reports cover completed weeks only.",
        )

    return generate_report(user=current_user, week_start_date=normalised, db=db)
