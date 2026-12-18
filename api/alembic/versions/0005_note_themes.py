"""A background style for each note.

Stored as a short key, not colours, so the look can be retuned in CSS without
another migration and a note reads the same on every client.

Revision ID: 0005
Revises: 0004
"""
from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision: str = "0005"
down_revision: str | None = "0004"
branch_labels = None
depends_on = None

THEME_CHECK = "theme IN ('plain', 'nature', 'cozy', 'ocean', 'dusk', 'paper')"


def upgrade() -> None:
    op.add_column(
        "notes",
        sa.Column("theme", sa.String(16), nullable=False, server_default="plain"),
    )
    op.create_check_constraint("ck_notes_theme", "notes", THEME_CHECK)


def downgrade() -> None:
    op.drop_constraint("ck_notes_theme", "notes", type_="check")
    op.drop_column("notes", "theme")
