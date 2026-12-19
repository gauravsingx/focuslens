"""Link a task back to the sticky note it was written on.

Revision ID: 0007
Revises: 0006
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision: str = "0007"
down_revision: str | None = "0006"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("tasks", sa.Column("source_board_id", sa.Uuid(), nullable=True))
    op.add_column("tasks", sa.Column("source_item_id", sa.String(length=64), nullable=True))
    op.create_foreign_key(
        "fk_tasks_source_board_id_boards",
        "tasks",
        "boards",
        ["source_board_id"],
        ["id"],
        ondelete="SET NULL",
    )
    # Reading a board loads every task it produced in one query, so the lookup
    # goes by board rather than by task.
    op.create_index("ix_tasks_source_board_id", "tasks", ["source_board_id"])


def downgrade() -> None:
    op.drop_index("ix_tasks_source_board_id", table_name="tasks")
    op.drop_constraint("fk_tasks_source_board_id_boards", "tasks", type_="foreignkey")
    op.drop_column("tasks", "source_item_id")
    op.drop_column("tasks", "source_board_id")
