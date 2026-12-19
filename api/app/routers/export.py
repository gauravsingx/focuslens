"""Export every row belonging to the signed-in user as CSV."""
from __future__ import annotations

import csv
import io

from fastapi import APIRouter
from fastapi.responses import StreamingResponse
from sqlalchemy import text

from app.deps import CurrentUser, DbSession

router = APIRouter(tags=["export"])

# One wide row per session, with its task, project and check-in alongside, which
# is the shape a spreadsheet or notebook actually wants.
_EXPORT_SQL = text(
    """
    SELECT
        fs.id::text                                   AS session_id,
        (fs.started_at AT TIME ZONE :tz)              AS started_at_local,
        fs.started_at                                 AS started_at_utc,
        fs.ended_at                                   AS ended_at_utc,
        fs.mode                                       AS mode,
        fs.status                                     AS status,
        fs.planned_minutes                            AS planned_minutes,
        fs.actual_minutes                             AS actual_minutes,
        fs.sound                                      AS sound,
        t.title                                       AS task_title,
        t.estimate_minutes                            AS task_estimate_minutes,
        t.status                                      AS task_status,
        p.name                                        AS project_name,
        b.name                                        AS board_name,
        t.source_item_id                              AS board_note_id,
        ci.finished                                   AS check_in_finished,
        ci.energy                                     AS check_in_energy,
        COALESCE(
            (
                SELECT string_agg(cid.distraction, '; ' ORDER BY cid.distraction)
                FROM check_in_distractions cid
                WHERE cid.check_in_id = ci.id
            ),
            ''
        )                                             AS distractions,
        sq.quality_score                              AS quality_score
    FROM focus_sessions fs
    LEFT JOIN tasks t            ON t.id = fs.task_id
    LEFT JOIN projects p         ON p.id = t.project_id
    LEFT JOIN boards b           ON b.id = t.source_board_id
    LEFT JOIN check_ins ci       ON ci.session_id = fs.id
    LEFT JOIN session_quality sq ON sq.session_id = fs.id
    WHERE fs.user_id = :user_id
    ORDER BY fs.started_at
    """
)

COLUMNS = [
    "session_id",
    "started_at_local",
    "started_at_utc",
    "ended_at_utc",
    "mode",
    "status",
    "planned_minutes",
    "actual_minutes",
    "sound",
    "task_title",
    "task_estimate_minutes",
    "task_status",
    "project_name",
    # Set when the task was written on a board rather than typed into quick-add.
    "board_name",
    "board_note_id",
    "check_in_finished",
    "check_in_energy",
    "distractions",
    "quality_score",
]


@router.get("/export.csv")
def export_csv(current_user: CurrentUser, db: DbSession) -> StreamingResponse:
    """Download everything. Scoped to the signed-in user by the query itself."""
    rows = db.execute(
        _EXPORT_SQL, {"user_id": str(current_user.id), "tz": current_user.timezone}
    ).mappings()

    buffer = io.StringIO()
    writer = csv.DictWriter(buffer, fieldnames=COLUMNS, extrasaction="ignore")
    writer.writeheader()
    for row in rows:
        writer.writerow({column: row.get(column, "") for column in COLUMNS})

    buffer.seek(0)
    return StreamingResponse(
        iter([buffer.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="focuslens-export.csv"'},
    )
