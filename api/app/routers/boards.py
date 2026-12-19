"""Boards: create, rename, edit the canvas, delete. Always scoped to the owner."""
from __future__ import annotations

import uuid

from fastapi import APIRouter, HTTPException, Response, status
from sqlalchemy import func, select

from app.deps import CurrentUser, DbSession
from app.models import Board, FocusSession, Note, Task
from app.routers.tasks import find_or_create_project
from app.schemas.boards import (
    BoardCreate,
    BoardItem,
    BoardResponse,
    BoardSummary,
    BoardUpdate,
    LinkedNote,
    LinkedTask,
    SendToNote,
)
from app.services.quick_add import parse_quick_add
from app.services.timeutil import today_for_user

router = APIRouter(prefix="/boards", tags=["boards"])

NOT_FOUND = HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Board not found.")

MAX_BOARDS = 50

#: Matches ``Note.title``; a longer first line goes to the body instead.
TITLE_LIMIT = 200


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
    # item; a link out to a task or a note on a brand-new board would be
    # meaningless, so it is dropped rather than trusted.
    items = [item.model_dump(mode="json") for item in payload.items]
    for item in items:
        item["task_id"] = None
        item["note_id"] = None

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
        _scrub_links(items, current_user.id, db)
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


def _scrub_links(items: list[dict], user_id: uuid.UUID, db: DbSession) -> None:
    """Drop any link on the board that does not point at this user's own row.

    Mutates ``items`` in place. Boards are saved as whole documents, so this
    is the one place a client-supplied task or note id can reach the database.
    A link to something that has since been deleted is cleared the same way,
    which is what keeps a stale badge off the canvas.
    """
    for field, model in (("task_id", Task), ("note_id", Note)):
        claimed = {str(item[field]) for item in items if item.get(field)}
        if not claimed:
            continue
        owned = {
            str(row_id)
            for row_id in db.scalars(
                select(model.id).where(
                    model.user_id == user_id, model.id.in_(claimed)
                )
            ).all()
        }
        for item in items:
            if item.get(field) and str(item[field]) not in owned:
                item[field] = None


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


#: Roughly how wide a note's pinboard is on a desktop. The server cannot know
#: the reader's window, so arrivals are laid out against this and the client
#: can always drag them or press Tidy up.
PINBOARD_WIDTH = 640
PINBOARD_PAD = 18
PINBOARD_GAP = 16


def _next_slot(existing: list[dict], width: float, height: float) -> tuple[float, float]:
    """Where the next sticky goes: beside the last one, or on a new row.

    Stickies arriving one after another should read as a row of pinned scraps,
    not a pile. Each lands to the right of the one before until the row runs
    out of space, then starts a new row under it.
    """
    if not existing:
        return float(PINBOARD_PAD), float(PINBOARD_PAD)

    last_y = max(float(item.get("y", 0)) for item in existing)
    row = [item for item in existing if abs(float(item.get("y", 0)) - last_y) < 1]
    right = max(float(item.get("x", 0)) + float(item.get("width", 0)) for item in row)
    x = right + PINBOARD_GAP
    if x + width <= PINBOARD_WIDTH - PINBOARD_PAD:
        return x, last_y

    row_height = max(float(item.get("height", 0)) for item in row)
    return float(PINBOARD_PAD), last_y + row_height + PINBOARD_GAP


def _as_note_item(item: dict, existing: list[dict]) -> dict:
    """The board sticky, as a sticky on a note.

    Everything that makes it look like itself comes across -- the text, the
    colour, the typeface, the size it was given. Only the position is new,
    because a note is not the board it came from.
    """
    width = float(item.get("width") or 240)
    height = float(item.get("height") or 170)
    x, y = _next_slot(existing, width, height)
    return {
        "id": f"s{uuid.uuid4().hex[:12]}",
        "x": x,
        "y": y,
        "width": width,
        "height": height,
        "text": item.get("text", ""),
        "color": item.get("color") or "butter",
        "font": item.get("font") or "sans",
        "z": len(existing) + 1,
    }


def _as_linked_note(note: Note) -> LinkedNote:
    return LinkedNote(
        id=note.id,
        title=note.title,
        project_name=note.project.name if note.project else None,
    )


@router.get("/{board_id}/linked-notes", response_model=list[LinkedNote])
def read_linked_notes(
    board_id: uuid.UUID, current_user: CurrentUser, db: DbSession
) -> list[LinkedNote]:
    """Every note this board's stickies were saved into.

    Fetched once when the canvas opens, like the linked tasks, so a sticky can
    show that its thinking has a home without a request of its own.
    """
    board = _owned(db, current_user.id, board_id)
    note_ids = [
        uuid.UUID(str(item["note_id"]))
        for item in board.items
        if isinstance(item, dict) and item.get("note_id")
    ]
    if not note_ids:
        return []

    notes = db.scalars(
        select(Note).where(Note.user_id == current_user.id, Note.id.in_(note_ids))
    ).all()
    return [_as_linked_note(note) for note in notes]


@router.post(
    "/{board_id}/items/{item_id}/note",
    response_model=LinkedNote,
    status_code=status.HTTP_201_CREATED,
)
def send_item_to_notes(
    board_id: uuid.UUID,
    item_id: str,
    current_user: CurrentUser,
    db: DbSession,
    payload: SendToNote | None = None,
) -> LinkedNote:
    """Send a sticky note into Notes, to a note the user picks.

    A sticky is a fragment on a canvas you have to remember to go back to. Some
    of what lands there is work to do, which becomes a task; the rest is
    thinking worth keeping, which belongs in Notes, filed under a project and
    searchable. This is that second door.

    With a ``note_id`` the sticky is appended to that note, after a blank line,
    so it joins writing that is already there rather than starting a page of
    its own. Without one a new note is made, and a ``#project`` tag on the
    first line files it -- the same tag the quick-add box and Make task use.
    Making a new note is idempotent: pressing twice gives back the same note.
    """
    board = _owned(db, current_user.id, board_id)
    target_id = payload.note_id if payload else None

    items = [dict(item) for item in board.items if isinstance(item, dict)]
    index = next((i for i, item in enumerate(items) if item.get("id") == item_id), None)
    if index is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="That note is not on this board."
        )
    item = items[index]

    raw = item.get("text", "").strip()
    if not raw:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Write something on the note first -- its text becomes the note.",
        )

    if target_id is not None:
        target = db.scalar(
            select(Note).where(Note.id == target_id, Note.user_id == current_user.id)
        )
        if target is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="That note was not found."
            )
        target.items = [*target.items, _as_note_item(item, list(target.items))]
        target.updated_at = func.now()
        items[index]["note_id"] = str(target.id)
        board.items = items
        board.updated_at = func.now()
        db.commit()
        db.refresh(target)
        return _as_linked_note(target)

    existing_id = item.get("note_id")
    if existing_id:
        existing = db.scalar(
            select(Note).where(
                Note.id == uuid.UUID(str(existing_id)), Note.user_id == current_user.id
            )
        )
        if existing is not None:
            return _as_linked_note(existing)

    # Only the first line goes through the parser, to pull out a #project tag
    # and leave a clean title for the list.
    first_line = raw.partition("\n")[0]
    parsed = parse_quick_add(
        first_line.strip(), today=today_for_user(current_user.timezone)
    )
    if not parsed.title:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Write something on the note first -- its text becomes the note.",
        )

    # The first line names the note so it can be found in the list; the sticky
    # itself keeps every word, so a long first line is only shortened here.
    title = (
        parsed.title
        if len(parsed.title) <= TITLE_LIMIT
        else parsed.title[: TITLE_LIMIT - 1].rstrip() + "\u2026"
    )

    project_id = (
        find_or_create_project(parsed.project_name, current_user.id, db).id
        if parsed.project_name
        else None
    )

    note = Note(
        user_id=current_user.id,
        project_id=project_id,
        title=title,
        body="",
        # The sticky arrives as a sticky, not as prose: the square, its colour,
        # its typeface and its size all come across, and the body is left empty
        # for whatever gets written around it.
        items=[_as_note_item(item, [])],
    )
    db.add(note)
    db.flush()

    items[index]["note_id"] = str(note.id)
    board.items = items
    board.updated_at = func.now()
    db.commit()
    db.refresh(note)

    return _as_linked_note(note)
