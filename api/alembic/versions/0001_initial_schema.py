"""initial schema: users, projects, tasks, focus_sessions, check_ins, weekly_reports

Revision ID: 0001
Revises:
Create Date: 2026-12-18
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0001"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("email", sa.String(255), nullable=False),
        sa.Column("password_hash", sa.String(255), nullable=False),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("timezone", sa.String(64), nullable=False, server_default="UTC"),
        sa.Column("default_focus_minutes", sa.Integer(), nullable=False, server_default="25"),
        sa.Column("default_break_minutes", sa.Integer(), nullable=False, server_default="5"),
        sa.Column("default_long_break_minutes", sa.Integer(), nullable=False, server_default="15"),
        sa.Column("default_sound", sa.String(32), nullable=False, server_default="off"),
        sa.Column("is_demo", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
    )
    # Unique *index*, matching the model's unique=True + index=True on email.
    op.create_index("ix_users_email", "users", ["email"], unique=True)

    op.create_table(
        "projects",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("name", sa.String(80), nullable=False),
        sa.Column("color", sa.String(9), nullable=False, server_default="#3355E8"),
        sa.Column("archived", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("user_id", "name", name="uq_projects_user_name"),
    )
    op.create_index("ix_projects_user_id", "projects", ["user_id"])

    op.create_table(
        "tasks",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "project_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("projects.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("title", sa.String(300), nullable=False),
        sa.Column("estimate_minutes", sa.Integer(), nullable=True),
        sa.Column("status", sa.String(16), nullable=False, server_default="not_started"),
        sa.Column("due_date", sa.Date(), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint(
            "status IN ('not_started', 'in_progress', 'done')", name="ck_tasks_status"
        ),
        sa.CheckConstraint(
            "estimate_minutes IS NULL OR estimate_minutes > 0",
            name="ck_tasks_estimate_positive",
        ),
    )
    op.create_index("ix_tasks_user_due", "tasks", ["user_id", "due_date"])
    op.create_index("ix_tasks_user_status", "tasks", ["user_id", "status"])

    op.create_table(
        "focus_sessions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "task_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("tasks.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("mode", sa.String(16), nullable=False, server_default="pomodoro"),
        sa.Column("planned_minutes", sa.Integer(), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("actual_minutes", sa.Integer(), nullable=True),
        sa.Column("sound", sa.String(32), nullable=False, server_default="off"),
        sa.Column("status", sa.String(16), nullable=False, server_default="active"),
        sa.Column("paused_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("paused_seconds", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("extended_minutes", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("session_index", sa.Integer(), nullable=False, server_default="1"),
        sa.CheckConstraint("mode IN ('pomodoro', 'countdown', 'flow')", name="ck_sessions_mode"),
        sa.CheckConstraint(
            "status IN ('active', 'paused', 'completed', 'stopped')", name="ck_sessions_status"
        ),
    )
    op.create_index("ix_sessions_user_started", "focus_sessions", ["user_id", "started_at"])
    op.create_index("ix_sessions_user_status", "focus_sessions", ["user_id", "status"])

    op.create_table(
        "check_ins",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "session_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("focus_sessions.id", ondelete="CASCADE"),
            nullable=False,
            unique=True,
        ),
        sa.Column("finished", sa.String(8), nullable=False),
        sa.Column("energy", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("finished IN ('yes', 'partly', 'no')", name="ck_check_ins_finished"),
        sa.CheckConstraint("energy BETWEEN 1 AND 5", name="ck_check_ins_energy"),
    )

    op.create_table(
        "check_in_distractions",
        sa.Column(
            "check_in_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("check_ins.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("distraction", sa.String(16), primary_key=True),
        sa.CheckConstraint(
            "distraction IN ('nothing', 'phone', 'people', 'noise', 'tiredness')",
            name="ck_distraction_value",
        ),
    )

    op.create_table(
        "weekly_reports",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("week_start", sa.Date(), nullable=False),
        sa.Column("sentences", postgresql.JSONB(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("user_id", "week_start", name="uq_reports_user_week"),
    )
    op.create_index("ix_reports_user_week", "weekly_reports", ["user_id", "week_start"])


def downgrade() -> None:
    op.drop_table("weekly_reports")
    op.drop_table("check_in_distractions")
    op.drop_table("check_ins")
    op.drop_table("focus_sessions")
    op.drop_table("tasks")
    op.drop_table("projects")
    op.drop_table("users")
