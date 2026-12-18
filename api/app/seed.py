"""Seed the demo account with four weeks of believable focus history.

Run with:

    python -m app.seed            # create or refresh the demo account
    python -m app.seed --reset    # delete the existing demo data first

The data is deliberately shaped so the insight screens have something true to
say about it:

  * focus quality peaks on weekday mornings, 9 to 11 am;
  * Coding tasks run about 1.5x over their estimates, Admin tasks land on time;
  * Phone is the most common distraction, and it clusters in the afternoon;
  * brown noise and rain score better than working in silence;
  * weekends are quiet, with the odd short session.

Everything is generated from a fixed seed, so the demo looks the same each time.
"""
from __future__ import annotations

import argparse
import random
import sys
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.config import settings
from app.db import SessionLocal
from app.models import (
    CheckIn,
    CheckInDistraction,
    FocusSession,
    Project,
    Task,
    User,
    WeeklyReport,
)
from app.security import hash_password
from app.services.timeutil import user_zone

RANDOM_SEED = 20_261_218
WEEKS_OF_HISTORY = 4
TASK_REPEATS = 3
DEMO_TIMEZONE = "Europe/London"

PROJECT_SPECS = [
    ("Coding", "#257DE0", 1.55),  # name, colour, how far over estimate it runs
    ("Writing", "#F47230", 1.20),
    ("Research", "#00B894", 1.05),
    ("Admin", "#F2A600", 0.95),
]

TASK_TITLES = {
    "Coding": [
        "Refactor the session timer",
        "Fix the timezone bug in reports",
        "Add pagination to the task list",
        "Write integration tests for auth",
        "Migrate the insights queries to views",
        "Debug the flaky CI step",
        "Clean up the API error handling",
        "Build the heatmap endpoint",
    ],
    "Writing": [
        "Draft the launch post",
        "Rewrite the onboarding copy",
        "Write the README walkthrough",
        "Summarise last month's feedback",
        "Outline the case study",
    ],
    "Research": [
        "Compare charting libraries",
        "Read up on focus measurement",
        "Review competitor onboarding",
        "Collect sample user interviews",
    ],
    "Admin": [
        "Clear the inbox",
        "Book the team retro",
        "File expenses",
        "Update the project board",
        "Renew the domain",
    ],
}

SOUNDS = ["off", "rain", "brown_noise", "lofi", "waves", "cafe"]
# Relative frequency of each sound, and how much it helps or hurts energy.
SOUND_WEIGHTS = [0.26, 0.22, 0.20, 0.14, 0.10, 0.08]
SOUND_ENERGY_BONUS = {
    "brown_noise": 0.55,
    "rain": 0.45,
    "waves": 0.15,
    "lofi": 0.05,
    "off": 0.0,
    "cafe": -0.25,
}

DISTRACTIONS = ["phone", "people", "noise", "tiredness"]
# Phone dominates, and the rest trail it -- the pattern the insights should find.
DISTRACTION_WEIGHTS = [0.52, 0.20, 0.14, 0.14]


@dataclass
class SessionPlan:
    """One planned focus session before it is written to the database."""

    local_start: datetime
    minutes: int
    task: Task
    sound: str
    energy: int
    finished: str
    distractions: list[str]


def _hour_quality_bonus(hour: int) -> float:
    """How good this hour tends to be, as an energy adjustment.

    Peaks at 9-11 am, dips after lunch, recovers a little late afternoon.
    """
    if 9 <= hour < 11:
        return 1.15
    if hour == 8 or hour == 11:
        return 0.55
    if 12 <= hour < 14:
        return -0.85
    if 14 <= hour < 16:
        return -0.35
    if 16 <= hour < 18:
        return 0.1
    return -0.5


def _sessions_for_day(day: date, rng: random.Random) -> int:
    """How many sessions this day gets. Weekends are mostly quiet."""
    if day.weekday() >= 5:
        return rng.choices([0, 0, 1, 2], weights=[0.45, 0.2, 0.25, 0.1])[0]
    return rng.choices([2, 3, 4, 5, 6], weights=[0.12, 0.26, 0.3, 0.22, 0.1])[0]


def _start_hours(count: int, rng: random.Random) -> list[int]:
    """Pick distinct start hours, favouring the morning."""
    candidates = list(range(8, 19))
    weights = [2.2 if 9 <= h < 11 else 1.6 if h in (8, 11) else 1.0 for h in candidates]
    chosen: list[int] = []
    for _ in range(count):
        remaining = [(h, w) for h, w in zip(candidates, weights) if h not in chosen]
        if not remaining:
            break
        hours, hour_weights = zip(*remaining)
        chosen.append(rng.choices(hours, weights=hour_weights)[0])
    return sorted(chosen)


def _pick_distractions(hour: int, rng: random.Random) -> list[str]:
    """Afternoons attract more interruptions than mornings."""
    base_chance = 0.28 if 9 <= hour < 11 else 0.62 if 12 <= hour < 16 else 0.45
    if rng.random() > base_chance:
        return []

    count = rng.choices([1, 2], weights=[0.78, 0.22])[0]
    picked: list[str] = []
    for _ in range(count):
        choice = rng.choices(DISTRACTIONS, weights=DISTRACTION_WEIGHTS)[0]
        if choice not in picked:
            picked.append(choice)
    return picked


def _energy_for(hour: int, sound: str, distractions: list[str], rng: random.Random) -> int:
    """Energy 1-5, built from the hour, the sound, and how much got in the way."""
    value = 3.3 + _hour_quality_bonus(hour) + SOUND_ENERGY_BONUS.get(sound, 0.0)
    value -= 0.45 * len(distractions)
    value += rng.uniform(-0.45, 0.45)
    return max(1, min(5, round(value)))


def _finished_for(energy: int, distractions: list[str], rng: random.Random) -> str:
    """Whether the planned work got done, driven by how the session went."""
    score = energy - len(distractions)
    if score >= 4:
        return rng.choices(["yes", "partly"], weights=[0.82, 0.18])[0]
    if score >= 2:
        return rng.choices(["yes", "partly", "no"], weights=[0.45, 0.45, 0.10])[0]
    return rng.choices(["partly", "no"], weights=[0.5, 0.5])[0]


def _clear_demo_user(db: Session, user: User) -> None:
    """Remove a demo user's generated history, keeping the account itself."""
    session_ids = select(FocusSession.id).where(FocusSession.user_id == user.id)
    check_in_ids = select(CheckIn.id).where(CheckIn.session_id.in_(session_ids))

    db.execute(
        delete(CheckInDistraction).where(CheckInDistraction.check_in_id.in_(check_in_ids))
    )
    db.execute(delete(CheckIn).where(CheckIn.session_id.in_(session_ids)))
    db.execute(delete(FocusSession).where(FocusSession.user_id == user.id))
    db.execute(delete(Task).where(Task.user_id == user.id))
    db.execute(delete(Project).where(Project.user_id == user.id))
    db.execute(delete(WeeklyReport).where(WeeklyReport.user_id == user.id))
    db.commit()


def _get_or_create_demo_user(db: Session) -> tuple[User, bool]:
    email = settings.demo_email.lower()
    user = db.scalar(select(User).where(User.email == email))
    if user is not None:
        return user, False

    user = User(
        email=email,
        password_hash=hash_password(settings.demo_password),
        name="Alex",
        timezone=DEMO_TIMEZONE,
        default_focus_minutes=25,
        default_break_minutes=5,
        default_long_break_minutes=15,
        default_sound="brown_noise",
        is_demo=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user, True


def seed_demo(*, reset: bool = False) -> dict[str, int]:
    """Create or refresh the demo account. Returns a few counts for the caller."""
    rng = random.Random(RANDOM_SEED)
    db = SessionLocal()
    try:
        user, created = _get_or_create_demo_user(db)
        if not created and not reset:
            existing = db.scalar(
                select(FocusSession.id).where(FocusSession.user_id == user.id).limit(1)
            )
            if existing is not None:
                print("Demo account already has data. Re-run with --reset to rebuild it.")
                return {"created": 0, "sessions": 0, "tasks": 0}
        if not created:
            _clear_demo_user(db, user)

        zone = user_zone(user.timezone)
        now = datetime.now(UTC)
        today = now.astimezone(zone).date()
        first_day = today - timedelta(weeks=WEEKS_OF_HISTORY)

        projects: dict[str, Project] = {}
        for name, color, _ in PROJECT_SPECS:
            project = Project(user_id=user.id, name=name, color=color)
            db.add(project)
            projects[name] = project
        db.flush()

        overrun = {name: ratio for name, _, ratio in PROJECT_SPECS}

        # --- Tasks -------------------------------------------------------
        tasks: list[Task] = []
        for project_name, titles in TASK_TITLES.items():
            # Each title recurs across the weeks, the way real work does, which
            # also gives four weeks of sessions enough tasks to attach to.
            for repeat in range(TASK_REPEATS):
                for title in titles:
                    estimate = rng.choice([25, 30, 45, 60, 90, 120])
                    created_offset = rng.randrange(0, WEEKS_OF_HISTORY * 7)
                    tasks.append(
                        Task(
                            user_id=user.id,
                            project_id=projects[project_name].id,
                            title=title if repeat == 0 else f"{title} ({repeat + 1})",
                            estimate_minutes=estimate,
                            status="not_started",
                            due_date=first_day
                            + timedelta(days=created_offset + rng.randrange(0, 4)),
                            created_at=datetime.combine(
                                first_day + timedelta(days=created_offset),
                                time(9, 0),
                                tzinfo=zone,
                            ).astimezone(UTC),
                        )
                    )
        db.add_all(tasks)
        db.flush()

        by_project: dict[str, list[Task]] = {name: [] for name in projects}
        project_name_by_id = {p.id: name for name, p in projects.items()}
        for task in tasks:
            by_project[project_name_by_id[task.project_id]].append(task)

        # --- Sessions ----------------------------------------------------
        plans: list[SessionPlan] = []
        for offset in range((today - first_day).days + 1):
            day = first_day + timedelta(days=offset)
            for hour in _start_hours(_sessions_for_day(day, rng), rng):
                # A demo that shows focus time from later today would be lying:
                # stop at the current moment.
                if datetime.combine(day, time(hour, 0), tzinfo=zone) >= now:
                    continue
                project_name = rng.choices(
                    list(projects), weights=[0.42, 0.22, 0.14, 0.22]
                )[0]
                task = rng.choice(by_project[project_name])

                sound = rng.choices(SOUNDS, weights=SOUND_WEIGHTS)[0]
                distractions = _pick_distractions(hour, rng)
                energy = _energy_for(hour, sound, distractions, rng)

                plans.append(
                    SessionPlan(
                        local_start=datetime.combine(
                            day, time(hour, rng.choice([0, 5, 10, 15, 20, 30, 45])), tzinfo=zone
                        ),
                        minutes=rng.choice([25, 25, 25, 30, 45, 50]),
                        task=task,
                        sound=sound,
                        energy=energy,
                        finished=_finished_for(energy, distractions, rng),
                        distractions=distractions,
                    )
                )

        # Spend time per task in line with its project's overrun ratio, so the
        # estimate-accuracy chart tells the truth about each project.
        spent: dict[str, int] = {}

        def remaining_budget(task: Task) -> int:
            """Minutes this task may still absorb before it is over-worked."""
            project_name = project_name_by_id[task.project_id]
            budget = int(round((task.estimate_minutes or 30) * overrun[project_name]))
            return budget - spent.get(str(task.id), 0)

        # Each session is kept paired with the plan that produced it, so the
        # check-in written below can never be attached to the wrong session.
        paired: list[tuple[FocusSession, SessionPlan]] = []
        for plan in plans:
            task = plan.task
            if remaining_budget(task) < 10:
                # That task has had its time. Give the session to another task in
                # the same project that still has room, rather than dropping it.
                project_name = project_name_by_id[task.project_id]
                alternatives = [
                    candidate
                    for candidate in by_project[project_name]
                    if remaining_budget(candidate) >= 10
                ]
                if not alternatives:
                    continue
                task = rng.choice(alternatives)
                plan.task = task

            minutes = min(plan.minutes, remaining_budget(task))
            started_at = plan.local_start.astimezone(UTC)
            if started_at + timedelta(minutes=minutes) > now:
                continue  # it would still be running, so it is not history yet

            spent[str(task.id)] = spent.get(str(task.id), 0) + minutes
            session = FocusSession(
                user_id=user.id,
                task_id=task.id,
                mode="pomodoro",
                planned_minutes=plan.minutes,
                started_at=started_at,
                ended_at=started_at + timedelta(minutes=minutes),
                actual_minutes=minutes,
                sound=plan.sound,
                status="completed",
                session_index=(len(paired) % 4) + 1,
            )
            paired.append((session, plan))
            task.status = "done"
            task.completed_at = started_at + timedelta(minutes=minutes)

        # Top-up pass: a task that was started but never revisited would make the
        # project look faster than it is, because its planned minutes count in
        # full while only part of its real time was recorded. Close that gap with
        # one final session, so actual/planned genuinely reflects each project's
        # overrun ratio.
        for task in tasks:
            already = spent.get(str(task.id), 0)
            if already == 0:
                continue
            gap = remaining_budget(task)
            if gap < 5:
                continue

            last_start = max(
                session.started_at
                for session, _ in paired
                if session.task_id == task.id
            )
            # The next working morning, in the 9-11 window the demo favours.
            follow_up = (last_start + timedelta(days=1)).astimezone(zone)
            while follow_up.weekday() >= 5:
                follow_up += timedelta(days=1)
            follow_up = follow_up.replace(hour=rng.choice([9, 10]), minute=rng.choice([0, 15, 30]))
            if follow_up >= now:
                # No room later; tuck it in just after the session it follows.
                follow_up = last_start.astimezone(zone) + timedelta(minutes=90)
            if follow_up >= now:
                continue

            sound = rng.choices(SOUNDS, weights=SOUND_WEIGHTS)[0]
            distractions = _pick_distractions(follow_up.hour, rng)
            energy = _energy_for(follow_up.hour, sound, distractions, rng)

            started_at = follow_up.astimezone(UTC)
            if started_at + timedelta(minutes=gap) > now:
                continue

            spent[str(task.id)] = already + gap
            session = FocusSession(
                user_id=user.id,
                task_id=task.id,
                mode="pomodoro",
                planned_minutes=min(gap, 50),
                started_at=started_at,
                ended_at=started_at + timedelta(minutes=gap),
                actual_minutes=gap,
                sound=sound,
                status="completed",
                session_index=(len(paired) % 4) + 1,
            )
            paired.append(
                (
                    session,
                    SessionPlan(
                        local_start=follow_up,
                        minutes=gap,
                        task=task,
                        sound=sound,
                        energy=energy,
                        finished=_finished_for(energy, distractions, rng),
                        distractions=distractions,
                    ),
                )
            )
            task.completed_at = started_at + timedelta(minutes=gap)

        assert all(
            session.ended_at is None or session.ended_at <= now for session, _ in paired
        ), "seed produced a session ending in the future"

        db.add_all(session for session, _ in paired)
        db.flush()

        # --- Check-ins ---------------------------------------------------
        for session_row, plan in paired:
            check_in = CheckIn(
                session_id=session_row.id,
                finished=plan.finished,
                energy=plan.energy,
                created_at=(session_row.ended_at or session_row.started_at),
            )
            db.add(check_in)
            db.flush()
            chosen = plan.distractions or ["nothing"]
            db.add_all(
                CheckInDistraction(check_in_id=check_in.id, distraction=value)
                for value in chosen
            )

        # Tasks that never received a session would sit on Today as a wall of
        # month-old overdue items, which is not what a real backlog looks like.
        # Drop them, then add a small, deliberate set of open tasks.
        unworked = [task for task in tasks if str(task.id) not in spent]
        for task in unworked:
            db.delete(task)
        tasks = [task for task in tasks if str(task.id) in spent]

        open_specs = [
            ("Coding", "Add keyboard shortcuts to the timer", 45, 0, "in_progress"),
            ("Coding", "Write the weekly report job", 90, 0, "not_started"),
            ("Writing", "Draft the launch post", 60, 0, "not_started"),
            ("Admin", "Clear the inbox", 25, 0, "not_started"),
            ("Research", "Compare charting libraries", 30, 1, "not_started"),
            ("Coding", "Fix the timezone bug in reports", 45, 1, "not_started"),
            ("Writing", "Outline the case study", 60, 3, "not_started"),
            ("Admin", "Book the team retro", 25, 4, "not_started"),
        ]
        for project_name, title, estimate, day_offset, task_status in open_specs:
            db.add(
                Task(
                    user_id=user.id,
                    project_id=projects[project_name].id,
                    title=title,
                    estimate_minutes=estimate,
                    status=task_status,
                    due_date=today + timedelta(days=day_offset),
                    created_at=datetime.combine(
                        today - timedelta(days=2), time(9, 0), tzinfo=zone
                    ).astimezone(UTC),
                )
            )

        db.commit()

        return {
            "created": 1 if created else 0,
            "sessions": len(paired),
            "tasks": len(tasks),
        }
    finally:
        db.close()


def main() -> int:
    parser = argparse.ArgumentParser(description="Seed the FocusLens demo account.")
    parser.add_argument(
        "--reset", action="store_true", help="Delete existing demo data before seeding."
    )
    args = parser.parse_args()

    counts = seed_demo(reset=args.reset)
    print(
        f"Demo account ready: {settings.demo_email} / {settings.demo_password}\n"
        f"  tasks:    {counts['tasks']}\n"
        f"  sessions: {counts['sessions']}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
