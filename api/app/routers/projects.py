"""Project CRUD, always scoped to the logged-in user."""
from __future__ import annotations

import uuid

from fastapi import APIRouter, HTTPException, Query, Response, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.deps import CurrentUser, DbSession
from app.models import Project, Task
from app.schemas.projects import ProjectCreate, ProjectResponse, ProjectUpdate

router = APIRouter(prefix="/projects", tags=["projects"])

NAME_TAKEN = HTTPException(
    status_code=status.HTTP_409_CONFLICT,
    detail="You already have a project with that name.",
)


def get_owned_project(project_id: uuid.UUID, user_id: uuid.UUID, db: Session) -> Project:
    """Fetch a project or 404. The user filter is part of the lookup, not a
    check afterwards, so another user's id simply does not exist here."""
    project = db.scalar(
        select(Project).where(Project.id == project_id, Project.user_id == user_id)
    )
    if project is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Project not found."
        )
    return project


@router.get("", response_model=list[ProjectResponse])
def list_projects(
    current_user: CurrentUser,
    db: DbSession,
    include_archived: bool = Query(default=False),
) -> list[Project]:
    query = select(Project).where(Project.user_id == current_user.id)
    if not include_archived:
        query = query.where(Project.archived.is_(False))
    return list(db.scalars(query.order_by(Project.name)))


@router.post("", response_model=ProjectResponse, status_code=status.HTTP_201_CREATED)
def create_project(payload: ProjectCreate, current_user: CurrentUser, db: DbSession) -> Project:
    project = Project(user_id=current_user.id, name=payload.name, color=payload.color)
    db.add(project)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise NAME_TAKEN from None
    db.refresh(project)
    return project


@router.patch("/{project_id}", response_model=ProjectResponse)
def update_project(
    project_id: uuid.UUID,
    payload: ProjectUpdate,
    current_user: CurrentUser,
    db: DbSession,
) -> Project:
    project = get_owned_project(project_id, current_user.id, db)
    for field, value in payload.model_dump(exclude_unset=True, exclude_none=True).items():
        setattr(project, field, value)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise NAME_TAKEN from None
    db.refresh(project)
    return project


@router.delete("/{project_id}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def delete_project(project_id: uuid.UUID, current_user: CurrentUser, db: DbSession) -> Response:
    """Delete a project. Its tasks survive, unassigned, so no history is lost."""
    project = get_owned_project(project_id, current_user.id, db)
    db.query(Task).filter(Task.project_id == project.id).update({Task.project_id: None})
    db.delete(project)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
