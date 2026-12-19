"""Boards: create, rename, edit the canvas, delete. Always scoped to the owner."""
from __future__ import annotations

import uuid

from fastapi import APIRouter, HTTPException, Response, status
from sqlalchemy import func, select

from app.deps import CurrentUser, DbSession
from app.models import Board, FocusSession, Task
from app.routers.tasks import find_or_create_project
from app.schemas.boards import (
    BoardCreate,
    BoardItem,
    BoardResponse,
    BoardSummary,
    BoardUpdate,
    LinkedTask,
)
from app.services.quick_add import parse_quick_add
from app.services.timeutil import today_for_user

router = APIRouter(prefix="/boards", tags=["boards"])

NOT_FOUND = HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Board not found.")

MAX_BOARDS = 50


def _owned(db: DbSession, user_id: uuid.UUID, board_id: uuid.UUID) -> Board:
    board = db.scalar(select(Board).where(Board.id == board_id, Board.user_id == user_id))
    if board is None:
        raise NOT_FOUND
    return board


@router.get("", response_model=list[BoardSummary])
def list_boards(current_user: CurrentUser, db: DbSession) -> list[BoardSummary]:
    """Most recently edited first. The canvases themselves are not sent."""
    boards = db.scalars(
        select(Board)
        .where(Board.user_id == current_user.id)
        .order_by(Board.updated_at.desc())
    ).all()
    return [
        BoardSummary(
            id=board.id,
            name=board.name,
            item_count=len(board.items or []),
            created_at=board.created_at,
            updated_at=board.updated_at,
        )
        for board in boards
    ]


@router.post("", response_model=BoardResponse, status_code=status.HTTP_201_CREATED)
def create_board(
    payload: BoardCreate, current_user: CurrentUser, db: DbSession
) -> Board:
    count = db.scalar(
        select(func.count(Board.id)).where(Board.user_id == current_user.id)
    )
    if (count or 0) >= MAX_BOARDS:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"That is the most boards one account can have ({MAX_BOARDS}).",
        )

    # A template arrives as items on create. They are validated like any other
    # item; a task link on a brand-new board would be meaningless, so it is
    # dropped rather than trusted.
    items = [item.model_dump(mode="json") for item in payload.items]
    for item in items:
        item["task_id"] = None

    board = Board(user_id=current_user.id, name=payload.name, items=items)
    db.add(board)
    db.commit()
    db.refresh(board)
    return board


@router.get("/{board_id}", response_model=BoardResponse)
def read_board(board_id: uuid.UUID, current_user: CurrentUser, db: DbSession) -> Board:
    return _owned(db, current_user.id, board_id)


@router.patch("/{board_id}", response_model=BoardResponse)
def update_board(
    board_id: uuid.UUID,
    payload: BoardUpdate,
    current_user: CurrentUser,
    db: DbSession,
) -> Board:
    board = _owned(db, current_user.id, board_id)
    changes = payload.model_dump(exclude_unset=True)

    if "name" in changes:
        board.name = changes["name"]
    if "items" in changes:
        # Pydantic has validated the shape; mode="json" turns the UUID link
        # into a string so the JSONB column round-trips cleanly.
        items = [
            item.model_dump(mode="json") if isinstance(item, BoardItem) else item
            for item in (payload.items or [])
        ]
        # A task id arriving from the client is only honoured if it is this
        # user's task. Anything else is cleared rather than rejected, so a
        # stale link from a deleted task does not make the board unsaveable.
        _scrub_task_links(items, current_user.id, db)
        board.items = items

    board.updated_at = func.now()
    db.commit()
    db.refresh(board)
    return board


@router.delete(
    "/{board_id}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response
)
def delete_board(
    board_id: uuid.UUID, current_user: CurrentUser, db: DbSession
) -> Response:
    board = _owned(db, current_user.id, board_id)
    db.delete(board)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


def _scrub_task_links(items: list[dict], user_id: uuid.UUID, db: DbSession) -> None:
    """Drop any task link on the board that is not this user's task.

    Mutates ``items`` in place. Boards are saved as whole documents, so this
    is the one place a client-supplied task id can reach the database.
    """
    claimed = {item["task_id"] for item in items if item.get("task_id")}
    if not claimed:
        return
    owned = set(
        db.scalars(
            select(Task.id).where(Task.user_id == user_id, Task.id.in_(claimed))
        ).all()
    )
    owned_text = {str(task_id) for task_id in owned}
    for item in items:
        if item.get("task_id") and str(item["task_id"]) not in owned_text:
            item["task_id"] = None


def _focused_minutes_by_task(
    task_ids: list[uuid.UUID], user_id: uuid.UUID, db: DbSession
) -> dict[uuid.UUID, int]:
    """Minutes actually focused per task, in one query rather than one each."""
    if not task_ids:
        return {}
    rows = db.execute(
        select(FocusSession.task_id, func.sum(FocusSession.actual_minutes))
        .where(
            FocusSession.user_id == user_id,
            FocusSession.task_id.in_(task_ids),
            FocusSession.actual_minutes.is_not(None),
        )
        .group_by(FocusSession.task_id)
    ).all()
    return {task_id: int(minutes or 0) for task_id, minutes in rows}


def _as_linked(task: Task, focused: dict[uuid.UUID, int]) -> LinkedTask:
    return LinkedTask(
        id=task.id,
        title=task.title,
        status=task.status,
        estimate_minutes=task.estimate_minutes,
        project_name=task.project.name if task.project else None,
        focused_minutes=focused.get(task.id, 0),
    )


@router.get("/{board_id}/linked-tasks", response_model=list[LinkedTask])
def read_linked_tasks(
    board_id: uuid.UUID, current_user: CurrentUser, db: DbSession
) -> list[LinkedTask]:
    """Every task this board's notes point at, with its progress.

    The canvas calls this once when it opens and again after a focus session,
    rather than asking per note.
    """
    board = _owned(db, current_user.id, board_id)
    task_ids = [
        uuid.UUID(str(item["task_id"]))
        for item in board.items
        if isinstance(item, dict) and item.get("task_id")
    ]
    if not task_ids:
        return []

    tasks = list(
        db.scalars(
            select(Task).where(Task.user_id == current_user.id, Task.id.in_(task_ids))
        ).all()
    )
    focused = _focused_minutes_by_task([task.id for task in tasks], current_user.id, db)
    return [_as_linked(task, focused) for task in tasks]


@router.post(
    "/{board_id}/items/{item_id}/task",
    response_model=LinkedTask,
    status_code=status.HTTP_201_CREATED,
)
def make_task_from_item(
    board_id: uuid.UUID,
    item_id: str,
    current_user: CurrentUser,
    db: DbSession,
) -> LinkedTask:
    """Turn a sticky note into a task, reading its text with the quick-add parser.

    Idempotent on purpose: pressing the button twice, or on two devices, gives
    back the task that already exists rather than a duplicate.
    """
    board = _owned(db, current_user.id, board_id)

    items = [dict(item) for item in board.items if isinstance(item, dict)]
    index = next((i for i, item in enumerate(items) if item.get("id") == item_id), None)
    if index is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="That note is not on this board."
        )
    item = items[index]

    existing_id = item.get("task_id")
    if existing_id:
        existing = db.scalar(
            select(Task).where(
                Task.id == uuid.UUID(str(existing_id)), Task.user_id == current_user.id
            )
        )
        if existing is not None:
            focused = _focused_minutes_by_task([existing.id], current_user.id, db)
            return _as_linked(existing, focused)

    parsed = parse_quick_add(
        item.get("text", ""), today=today_for_user(current_user.timezone)
    )
    if not parsed.title:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Write something on the note first -- its text becomes the task.",
        )

    project_id = (
        find_or_create_project(parsed.project_name, current_user.id, db).id
        if parsed.project_name
        else None
    )

    task = Task(
        user_id=current_user.id,
        project_id=project_id,
        title=parsed.title,
        estimate_minutes=parsed.estimate_minutes,
        due_date=parsed.due_date,
        source_board_id=board.id,
        source_item_id=item_id,
    )
    db.add(task)
    db.flush()

    items[index]["task_id"] = str(task.id)
    board.items = items
    board.updated_at = func.now()
    db.commit()
    db.refresh(task)

    return _as_linked(task, {})
