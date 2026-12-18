"""Task CRUD, filters, quick-add and completion behaviour."""
from __future__ import annotations

from datetime import date, timedelta

from fastapi.testclient import TestClient


def test_quick_add_creates_a_project_and_reuses_it_case_insensitively(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    first = client.post(
        "/api/tasks/quick-add",
        json={"text": "Write the docs #Focuslens ~45m !today"},
        headers=auth_headers,
    )
    assert first.status_code == 201
    body = first.json()
    assert body["title"] == "Write the docs"
    assert body["estimate_minutes"] == 45
    assert body["project"]["name"] == "Focuslens"

    second = client.post(
        "/api/tasks/quick-add", json={"text": "More docs #focuslens"}, headers=auth_headers
    )
    # Same project, not a near-duplicate.
    assert second.json()["project"]["id"] == body["project"]["id"]


def test_quick_add_rejects_a_line_with_no_title(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    response = client.post(
        "/api/tasks/quick-add", json={"text": "#admin ~30m !today"}, headers=auth_headers
    )
    assert response.status_code == 422
    assert "no task title" in response.json()["detail"]


def test_completing_a_task_sets_completed_at_and_clearing_it_unsets(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    task_id = client.post(
        "/api/tasks", json={"title": "Finish me"}, headers=auth_headers
    ).json()["id"]

    done = client.patch(
        f"/api/tasks/{task_id}", json={"status": "done"}, headers=auth_headers
    ).json()
    assert done["status"] == "done"
    assert done["completed_at"] is not None

    reopened = client.patch(
        f"/api/tasks/{task_id}", json={"status": "not_started"}, headers=auth_headers
    ).json()
    assert reopened["completed_at"] is None


def test_filters_narrow_the_list(client: TestClient, auth_headers: dict[str, str]) -> None:
    today = date.today()
    client.post(
        "/api/tasks",
        json={"title": "Due today", "due_date": today.isoformat()},
        headers=auth_headers,
    )
    client.post(
        "/api/tasks",
        json={"title": "Due later", "due_date": (today + timedelta(days=5)).isoformat()},
        headers=auth_headers,
    )
    in_progress_id = client.post(
        "/api/tasks", json={"title": "Running"}, headers=auth_headers
    ).json()["id"]
    client.patch(
        f"/api/tasks/{in_progress_id}", json={"status": "in_progress"}, headers=auth_headers
    )

    by_due = client.get(f"/api/tasks?due={today.isoformat()}", headers=auth_headers).json()
    assert [task["title"] for task in by_due] == ["Due today"]

    by_status = client.get("/api/tasks?status=in_progress", headers=auth_headers).json()
    assert [task["title"] for task in by_status] == ["Running"]

    assert client.get("/api/tasks?status=nonsense", headers=auth_headers).status_code == 422


def test_invalid_estimates_are_rejected(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    assert (
        client.post(
            "/api/tasks", json={"title": "Bad", "estimate_minutes": 0}, headers=auth_headers
        ).status_code
        == 422
    )
    assert (
        client.post("/api/tasks", json={"title": "   "}, headers=auth_headers).status_code
        == 422
    )


def test_deleting_a_project_keeps_its_tasks(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    project_id = client.post(
        "/api/projects", json={"name": "Temporary"}, headers=auth_headers
    ).json()["id"]
    task_id = client.post(
        "/api/tasks", json={"title": "Survivor", "project_id": project_id}, headers=auth_headers
    ).json()["id"]

    assert client.delete(f"/api/projects/{project_id}", headers=auth_headers).status_code == 204

    task = client.get("/api/tasks", headers=auth_headers).json()
    assert [t["id"] for t in task] == [task_id]
    assert task[0]["project"] is None


def test_today_groups_tasks_into_sections(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    today = date.today()
    client.post(
        "/api/tasks",
        json={"title": "Today task", "due_date": today.isoformat(), "estimate_minutes": 60},
        headers=auth_headers,
    )
    client.post(
        "/api/tasks",
        json={"title": "Later task", "due_date": (today + timedelta(days=3)).isoformat()},
        headers=auth_headers,
    )

    body = client.get("/api/today", headers=auth_headers).json()
    sections = {section["key"]: section for section in body["sections"]}

    assert [t["title"] for t in sections["today"]["tasks"]] == ["Today task"]
    assert [t["title"] for t in sections["upcoming"]["tasks"]] == ["Later task"]
    assert body["summary"]["due_today"] == 1
    assert body["greeting"] in {"morning", "afternoon", "evening"}
    # With no history there is no capacity to compare against.
    assert body["reality_check"]["over_capacity"] is False
