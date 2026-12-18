"""session_quality view: the one definition of a session's focus quality

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-18
"""
from collections.abc import Sequence

from alembic import op

revision: str = "0002"
down_revision: str | None = "0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Focus quality for one checked-in session:
#   energy 1-5 scaled onto 0-100  -> (energy - 1) * 25
#   minus 15 when nothing planned got finished
#   minus 10 for each real distraction ('nothing' does not count)
#   clamped to 0-100
#
# Defining it here means the API, the weekly report and any ad-hoc SQL all agree,
# and no Python loop ever recomputes it.
CREATE_VIEW = """
CREATE VIEW session_quality AS
SELECT
    fs.id                                   AS session_id,
    fs.user_id                              AS user_id,
    fs.task_id                              AS task_id,
    t.project_id                            AS project_id,
    fs.mode                                 AS mode,
    fs.sound                                AS sound,
    fs.started_at                           AS started_at,
    fs.ended_at                             AS ended_at,
    fs.planned_minutes                      AS planned_minutes,
    fs.actual_minutes                       AS actual_minutes,
    ci.energy                               AS energy,
    ci.finished                             AS finished,
    COALESCE(d.distraction_count, 0)        AS distraction_count,
    GREATEST(0, LEAST(100,
        (ci.energy - 1) * 25
        - CASE WHEN ci.finished = 'no' THEN 15 ELSE 0 END
        - 10 * COALESCE(d.distraction_count, 0)
    ))                                      AS quality_score
FROM focus_sessions fs
JOIN check_ins ci
  ON ci.session_id = fs.id
LEFT JOIN tasks t
  ON t.id = fs.task_id
LEFT JOIN (
    SELECT
        check_in_id,
        COUNT(*) AS distraction_count
    FROM check_in_distractions
    WHERE distraction <> 'nothing'
    GROUP BY check_in_id
) d
  ON d.check_in_id = ci.id
WHERE fs.status = 'completed'
"""


def upgrade() -> None:
    op.execute(CREATE_VIEW)


def downgrade() -> None:
    op.execute("DROP VIEW IF EXISTS session_quality")
