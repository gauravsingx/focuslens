"""Boards: create, rename, edit the canvas, delete. Always scoped to the owner."""
from __future__ import annotations

import uuid

from fastapi import APIRouter, HTTPException, Response, status
from sqlalchemy import func, select

from app.deps import CurrentUser, DbSession
from app.models import Board
from app.schemas.boards import (
    BoardCreate,
    BoardItem,
    BoardResponse,
    BoardSummary,
    BoardUpdate,
)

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

    board = Board(user_id=current_user.id, name=payload.name, items=[])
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
        # Pydantic has already validated every item; store plain dicts so the
        # JSONB column round-trips cleanly.
        board.items = [
            item.model_dump() if isinstance(item, BoardItem) else item
            for item in (payload.items or [])
        ]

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
