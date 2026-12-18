"""Task CRUD, filters, quick-add and completion."""
from __future__ import annotations

import uuid
from datetime import date

from fastapi import APIRouter, HTTPException, Query, Response, status
from sqlalchemy import Select, func, select
from sqlalchemy.orm import Session, selectinload

from app.deps import CurrentUser, DbSession
from app.models import Project, Task
from app.routers.projects import get_owned_project
from app.schemas.tasks import QuickAddRequest, TaskCreate, TaskResponse, TaskUpdate
from app.services.quick_add import parse_quick_add
from app.services.timeutil import now_utc, today_for_user

router = APIRouter(prefix="/tasks", tags=["tasks"])

PROJECT_PALETTE = [
    "#257DE0",  # blue
    "#F47230",  # orange
    "#00B894",  # aqua
    "#F2A600",  # yellow
    "#EE7FAC",  # magenta
    "#008A17",  # green
]


def get_owned_task(task_id: uuid.UUID, user_id: uuid.UUID, db: Session) -> Task:
    task = db.scalar(
        select(Task)
        .options(selectinload(Task.project))
        .where(Task.id == task_id, Task.user_id == user_id)
    )
    if task is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found.")
    return task


def base_task_query(user_id: uuid.UUID) -> Select[tuple[Task]]:
    return (
        select(Task)
        .options(selectinload(Task.project))
        .where(Task.user_id == user_id)
    )


def find_or_create_project(name: str, user_id: uuid.UUID, db: Session) -> Project:
    """Match a quick-add #project case-insensitively, or create it."""
    existing = db.scalar(
        select(Project).where(Project.user_id == user_id, Project.name.ilike(name))
    )
    if existing is not None:
        return existing

    # Pick the next palette colour so new projects stay visually distinct.
    existing_count = db.scalar(
        select(func.count(Project.id)).where(Project.user_id == user_id)
    ) or 0
    project = Project(
        user_id=user_id,
        name=name,
        color=PROJECT_PALETTE[existing_count % len(PROJECT_PALETTE)],
    )
    db.add(project)
    db.flush()
    return project


@router.get("", response_model=list[TaskResponse])
def list_tasks(
    current_user: CurrentUser,
    db: DbSession,
    status_filter: str | None = Query(default=None, alias="status"),
    project_id: uuid.UUID | None = Query(default=None),
    due: date | None = Query(default=None, description="Exact due date"),
    due_before: date | None = Query(default=None),
    limit: int = Query(default=200, ge=1, le=500),
) -> list[Task]:
    query = base_task_query(current_user.id)

    if status_filter is not None:
        from app.models import TASK_STATUSES

        if status_filter not in TASK_STATUSES:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Status must be one of: {', '.join(TASK_STATUSES)}.",
            )
        query = query.where(Task.status == status_filter)
    if project_id is not None:
        get_owned_project(project_id, current_user.id, db)  # 404s on someone else's project
        query = query.where(Task.project_id == project_id)
    if due is not None:
        query = query.where(Task.due_date == due)
    if due_before is not None:
        query = query.where(Task.due_date < due_before)

    query = query.order_by(Task.due_date.nulls_last(), Task.created_at).limit(limit)
    return list(db.scalars(query))


@router.post("", response_model=TaskResponse, status_code=status.HTTP_201_CREATED)
def create_task(payload: TaskCreate, current_user: CurrentUser, db: DbSession) -> Task:
    if payload.project_id is not None:
        get_owned_project(payload.project_id, current_user.id, db)

    task = Task(
        user_id=current_user.id,
        project_id=payload.project_id,
        title=payload.title,
        estimate_minutes=payload.estimate_minutes,
        due_date=payload.due_date,
        status=payload.status,
    )
    db.add(task)
    db.commit()
    return get_owned_task(task.id, current_user.id, db)


@router.post("/quick-add", response_model=TaskResponse, status_code=status.HTTP_201_CREATED)
def quick_add(payload: QuickAddRequest, current_user: CurrentUser, db: DbSession) -> Task:
    """Create a task from one line such as 'Write docs #focuslens ~45m !today'."""
    parsed = parse_quick_add(payload.text, today=today_for_user(current_user.timezone))
    if not parsed.title:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="That line has no task title -- add some words describing the task.",
        )

    if parsed.project_name:
        project_id = find_or_create_project(parsed.project_name, current_user.id, db).id
    elif payload.project_id is not None:
        # Never trust a project id from the client: resolve it inside this
        # user's rows, so another user's project is simply not found.
        project_id = db.scalar(
            select(Project.id).where(
                Project.id == payload.project_id, Project.user_id == current_user.id
            )
        )
        if project_id is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Project not found."
            )
    else:
        project_id = None

    task = Task(
        user_id=current_user.id,
        project_id=project_id,
        title=parsed.title,
        # A typed token wins; the picker only fills a gap.
        estimate_minutes=parsed.estimate_minutes or payload.estimate_minutes,
        due_date=parsed.due_date or payload.due_date,
    )
    db.add(task)
    db.commit()
    return get_owned_task(task.id, current_user.id, db)


@router.patch("/{task_id}", response_model=TaskResponse)
def update_task(
    task_id: uuid.UUID,
    payload: TaskUpdate,
    current_user: CurrentUser,
    db: DbSession,
) -> Task:
    task = get_owned_task(task_id, current_user.id, db)
    changes = payload.model_dump(exclude_unset=True, exclude_none=True)

    clear_project = changes.pop("clear_project", False)
    clear_due_date = changes.pop("clear_due_date", False)
    clear_estimate = changes.pop("clear_estimate", False)

    if changes.get("project_id") is not None:
        get_owned_project(changes["project_id"], current_user.id, db)

    new_status = changes.get("status")
    if new_status is not None and new_status != task.status:
        # completed_at is derived from the status, never sent by the client.
        task.completed_at = now_utc() if new_status == "done" else None

    for field, value in changes.items():
        setattr(task, field, value)

    if clear_project:
        task.project_id = None
    if clear_due_date:
        task.due_date = None
    if clear_estimate:
        task.estimate_minutes = None

    db.commit()
    return get_owned_task(task.id, current_user.id, db)


@router.delete("/{task_id}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def delete_task(task_id: uuid.UUID, current_user: CurrentUser, db: DbSession) -> Response:
    task = get_owned_task(task_id, current_user.id, db)
    db.delete(task)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
