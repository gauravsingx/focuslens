"""Notes: create, list, edit and delete, always scoped to the logged-in user."""
from __future__ import annotations

import uuid

from fastapi import APIRouter, HTTPException, Query, Response, status
from sqlalchemy import or_, select
from sqlalchemy.orm import joinedload

from app.deps import CurrentUser, DbSession
from app.models import Note, Project
from app.schemas.notes import NoteCreate, NoteResponse, NoteUpdate

router = APIRouter(prefix="/notes", tags=["notes"])

NOT_FOUND = HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Note not found.")


def _owned_note(db: DbSession, user_id: uuid.UUID, note_id: uuid.UUID) -> Note:
    """Look a note up *within* this user's rows, so another user's id simply
    does not exist rather than being found and then refused."""
    note = db.scalar(
        select(Note)
        .options(joinedload(Note.project))
        .where(Note.id == note_id, Note.user_id == user_id)
    )
    if note is None:
        raise NOT_FOUND
    return note


def _check_project(db: DbSession, user_id: uuid.UUID, project_id: uuid.UUID | None) -> None:
    """A note may only point at a project the same user owns."""
    if project_id is None:
        return
    owned = db.scalar(
        select(Project.id).where(Project.id == project_id, Project.user_id == user_id)
    )
    if owned is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Project not found."
        )


@router.get("", response_model=list[NoteResponse])
def list_notes(
    current_user: CurrentUser,
    db: DbSession,
    project_id: uuid.UUID | None = Query(default=None),
    unfiled: bool = Query(
        default=False, description="Only notes with no project. Ignored if project_id is set."
    ),
    search: str | None = Query(default=None, max_length=200),
) -> list[Note]:
    """Pinned notes first, then the most recently edited."""
    query = (
        select(Note)
        .options(joinedload(Note.project))
        .where(Note.user_id == current_user.id)
    )
    if project_id is not None:
        query = query.where(Note.project_id == project_id)
    elif unfiled:
        query = query.where(Note.project_id.is_(None))
    if search:
        term = f"%{search.strip()}%"
        query = query.where(or_(Note.title.ilike(term), Note.body.ilike(term)))
    query = query.order_by(Note.pinned.desc(), Note.updated_at.desc())
    return list(db.scalars(query).all())


@router.post("", response_model=NoteResponse, status_code=status.HTTP_201_CREATED)
def create_note(payload: NoteCreate, current_user: CurrentUser, db: DbSession) -> Note:
    if not payload.title and not payload.body:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="A note needs a title or some text.",
        )
    _check_project(db, current_user.id, payload.project_id)

    note = Note(
        user_id=current_user.id,
        title=payload.title,
        body=payload.body,
        project_id=payload.project_id,
        pinned=payload.pinned,
        theme=payload.theme,
        font=payload.font,
    )
    db.add(note)
    db.commit()
    db.refresh(note)
    return note


@router.patch("/{note_id}", response_model=NoteResponse)
def update_note(
    note_id: uuid.UUID, payload: NoteUpdate, current_user: CurrentUser, db: DbSession
) -> Note:
    note = _owned_note(db, current_user.id, note_id)
    # exclude_unset keeps "project_id": null (clear it) apart from "not sent".
    changes = payload.model_dump(exclude_unset=True)

    if "project_id" in changes:
        _check_project(db, current_user.id, changes["project_id"])

    for field, value in changes.items():
        setattr(note, field, value)

    if not note.title and not note.body and not note.items:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="A note needs a title, some text, or a sticky note.",
        )

    # The list is ordered by this, so an edit moves the note to the top.
    from sqlalchemy import func as sa_func

    note.updated_at = sa_func.now()
    db.commit()
    db.refresh(note)
    return note


@router.delete("/{note_id}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def delete_note(note_id: uuid.UUID, current_user: CurrentUser, db: DbSession) -> Response:
    note = _owned_note(db, current_user.id, note_id)
    db.delete(note)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
