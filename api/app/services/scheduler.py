"""Background scheduler for the weekly report.

Reports are written just after midnight on Monday UTC, which is Sunday night for
most of the world. The job is idempotent -- re-running it rewrites the same week
rather than creating duplicates -- so a missed or repeated run is harmless.
"""
from __future__ import annotations

from apscheduler.schedulers.background import BackgroundScheduler
from apscheduler.triggers.cron import CronTrigger

from app.db import SessionLocal
from app.services.reports import generate_for_all_users


def run_weekly_reports() -> None:
    db = SessionLocal()
    try:
        written = generate_for_all_users(db)
        print(f"Weekly reports written: {written}")
    finally:
        db.close()


def start_scheduler() -> BackgroundScheduler:
    scheduler = BackgroundScheduler(timezone="UTC")
    scheduler.add_job(
        run_weekly_reports,
        CronTrigger(day_of_week="mon", hour=0, minute=15),
        id="weekly_reports",
        replace_existing=True,
        # If the API was down at the scheduled moment, still run on restart.
        misfire_grace_time=60 * 60 * 6,
        coalesce=True,
    )
    scheduler.start()
    print("Scheduler started: weekly reports run Mondays at 00:15 UTC.")
    return scheduler
