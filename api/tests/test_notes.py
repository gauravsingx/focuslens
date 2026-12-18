"""Notes: CRUD, ordering, project links, and the ownership boundary."""
from __future__ import annotations

from fastapi.testclient import TestClient


def _project_id(client: TestClient, headers: dict[str, str]) -> str:
    """Signup creates starter projects; reuse one rather than making a duplicate."""
    return client.get("/api/projects", headers=headers).json()[0]["id"]


def test_create_list_and_edit_a_note(client: TestClient, auth_headers) -> None:
    created = client.post(
        "/api/notes",
        json={"title": "Retro", "body": "Mornings were best."},
        headers=auth_headers,
    )
    assert created.status_code == 201
    note = created.json()
    assert note["title"] == "Retro"
    assert note["project"] is None
    assert note["pinned"] is False

    listed = client.get("/api/notes", headers=auth_headers).json()
    assert [n["id"] for n in listed] == [note["id"]]

    edited = client.patch(
        f"/api/notes/{note['id']}", json={"body": "Afternoons too."}, headers=auth_headers
    )
    assert edited.status_code == 200
    assert edited.json()["body"] == "Afternoons too."
    assert edited.json()["title"] == "Retro", "an unsent field is left alone"


def test_a_note_needs_a_title_or_a_body(client: TestClient, auth_headers) -> None:
    response = client.post("/api/notes", json={"title": "   ", "body": ""}, headers=auth_headers)
    assert response.status_code == 422


def test_pinned_notes_come_first(client: TestClient, auth_headers) -> None:
    client.post("/api/notes", json={"title": "First"}, headers=auth_headers)
    second = client.post("/api/notes", json={"title": "Second"}, headers=auth_headers).json()
    client.patch(f"/api/notes/{second['id']}", json={"pinned": True}, headers=auth_headers)

    titles = [n["title"] for n in client.get("/api/notes", headers=auth_headers).json()]
    assert titles[0] == "Second", "a pinned note sorts above an unpinned one"


def test_a_note_can_be_filed_under_a_project_and_unfiled(client: TestClient, auth_headers) -> None:
    pid = _project_id(client, auth_headers)
    note = client.post(
        "/api/notes", json={"title": "Filed", "project_id": pid}, headers=auth_headers
    ).json()
    assert note["project"]["id"] == pid

    # Filtering by that project finds it.
    found = client.get(f"/api/notes?project_id={pid}", headers=auth_headers).json()
    assert [n["id"] for n in found] == [note["id"]]

    # Sending null clears the project rather than being ignored.
    cleared = client.patch(
        f"/api/notes/{note['id']}", json={"project_id": None}, headers=auth_headers
    )
    assert cleared.status_code == 200
    assert cleared.json()["project"] is None


def test_search_matches_title_and_body(client: TestClient, auth_headers) -> None:
    client.post("/api/notes", json={"title": "Timer design"}, headers=auth_headers)
    client.post("/api/notes", json={"title": "Other", "body": "about the TIMER"}, headers=auth_headers)
    client.post("/api/notes", json={"title": "Unrelated"}, headers=auth_headers)

    hits = client.get("/api/notes?search=timer", headers=auth_headers).json()
    assert len(hits) == 2, "search is case-insensitive and covers the body"


def test_deleting_a_project_keeps_its_notes(client: TestClient, auth_headers) -> None:
    """Notes outlive the project they were filed under; they just lose the label."""
    pid = _project_id(client, auth_headers)
    note = client.post(
        "/api/notes", json={"title": "Survivor", "project_id": pid}, headers=auth_headers
    ).json()

    assert client.delete(f"/api/projects/{pid}", headers=auth_headers).status_code == 204

    remaining = client.get("/api/notes", headers=auth_headers).json()
    assert [n["id"] for n in remaining] == [note["id"]]
    assert remaining[0]["project"] is None


def test_notes_are_private_to_their_owner(client: TestClient, auth_headers) -> None:
    mine = client.post("/api/notes", json={"title": "Private"}, headers=auth_headers).json()

    client.post(
        "/api/auth/signup",
        json={"email": "intruder@example.com", "password": "intruder1234", "name": "Nosy"},
    )
    token = client.post(
        "/api/auth/login", json={"email": "intruder@example.com", "password": "intruder1234"}
    ).json()["access_token"]
    theirs = {"Authorization": f"Bearer {token}"}

    assert client.get("/api/notes", headers=theirs).json() == []
    # Another user's note id must read as "not found", never as "forbidden".
    assert client.patch(f"/api/notes/{mine['id']}", json={"title": "Hacked"}, headers=theirs).status_code == 404
    assert client.delete(f"/api/notes/{mine['id']}", headers=theirs).status_code == 404

    still_there = client.get("/api/notes", headers=auth_headers).json()
    assert still_there[0]["title"] == "Private"


def test_a_note_cannot_point_at_someone_elses_project(client: TestClient, auth_headers) -> None:
    client.post(
        "/api/auth/signup",
        json={"email": "other@example.com", "password": "otherpass123", "name": "Other"},
    )
    token = client.post(
        "/api/auth/login", json={"email": "other@example.com", "password": "otherpass123"}
    ).json()["access_token"]
    their_project = client.get(
        "/api/projects", headers={"Authorization": f"Bearer {token}"}
    ).json()[0]["id"]

    response = client.post(
        "/api/notes",
        json={"title": "Sneaky", "project_id": their_project},
        headers=auth_headers,
    )
    assert response.status_code == 404


def test_notes_require_a_token(client: TestClient) -> None:
    assert client.get("/api/notes").status_code in (401, 403)
    assert client.post("/api/notes", json={"title": "x"}).status_code in (401, 403)
