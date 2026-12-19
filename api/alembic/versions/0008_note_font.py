"""Give a note a typeface.

Revision ID: 0008
Revises: 0007
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # A server default rather than a backfill: every note that exists was
    # written in the sans face, which is exactly what the default says.
    op.add_column(
        "notes",
        sa.Column("font", sa.String(length=16), nullable=False, server_default="sans"),
    )


def downgrade() -> None:
    op.drop_column("notes", "font")
