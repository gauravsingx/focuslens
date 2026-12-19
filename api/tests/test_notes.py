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


# --- backgrounds -----------------------------------------------------------


def test_a_new_note_is_plain_by_default(client: TestClient, auth_headers) -> None:
    note = client.post("/api/notes", json={"title": "Plain"}, headers=auth_headers).json()
    assert note["theme"] == "plain"


def test_a_note_can_be_given_a_background(client: TestClient, auth_headers) -> None:
    created = client.post(
        "/api/notes", json={"title": "Calm", "theme": "nature"}, headers=auth_headers
    )
    assert created.status_code == 201
    assert created.json()["theme"] == "nature"

    changed = client.patch(
        f"/api/notes/{created.json()['id']}", json={"theme": "cozy"}, headers=auth_headers
    )
    assert changed.status_code == 200
    assert changed.json()["theme"] == "cozy"
    assert changed.json()["title"] == "Calm", "changing the style leaves the text alone"


def test_an_unknown_background_is_refused(client: TestClient, auth_headers) -> None:
    created = client.post(
        "/api/notes", json={"title": "Nope", "theme": "neon"}, headers=auth_headers
    )
    assert created.status_code == 422

    note = client.post("/api/notes", json={"title": "Fine"}, headers=auth_headers).json()
    patched = client.patch(
        f"/api/notes/{note['id']}", json={"theme": "neon"}, headers=auth_headers
    )
    assert patched.status_code == 422
    assert patched.json()["detail"][0]["msg"].endswith("paper.")


# --- filtering by project --------------------------------------------------


def test_notes_can_be_listed_for_one_project(client: TestClient, auth_headers) -> None:
    project = _project_id(client, auth_headers)
    client.post(
        "/api/notes",
        json={"title": "Filed", "project_id": project},
        headers=auth_headers,
    )
    client.post("/api/notes", json={"title": "Loose"}, headers=auth_headers)

    in_project = client.get(
        f"/api/notes?project_id={project}", headers=auth_headers
    ).json()
    assert [n["title"] for n in in_project] == ["Filed"]

    unfiled = client.get("/api/notes?unfiled=true", headers=auth_headers).json()
    assert [n["title"] for n in unfiled] == ["Loose"]

    everything = client.get("/api/notes", headers=auth_headers).json()
    assert {n["title"] for n in everything} == {"Filed", "Loose"}


def test_project_id_wins_over_unfiled(client: TestClient, auth_headers) -> None:
    """Both set is not a contradiction worth a 422; the explicit project wins."""
    project = _project_id(client, auth_headers)
    client.post(
        "/api/notes", json={"title": "Filed", "project_id": project}, headers=auth_headers
    )
    client.post("/api/notes", json={"title": "Loose"}, headers=auth_headers)

    listed = client.get(
        f"/api/notes?project_id={project}&unfiled=true", headers=auth_headers
    ).json()
    assert [n["title"] for n in listed] == ["Filed"]


def test_a_note_can_be_written_in_another_face(client: TestClient, auth_headers) -> None:
    note = client.post(
        "/api/notes", json={"title": "Serif", "font": "serif"}, headers=auth_headers
    ).json()
    assert note["font"] == "serif"

    changed = client.patch(
        f"/api/notes/{note['id']}", json={"font": "marker"}, headers=auth_headers
    )
    assert changed.status_code == 200
    assert changed.json()["font"] == "marker"


def test_a_note_font_defaults_to_sans(client: TestClient, auth_headers) -> None:
    note = client.post("/api/notes", json={"title": "Plain"}, headers=auth_headers).json()
    assert note["font"] == "sans"


def test_an_unknown_font_is_refused(client: TestClient, auth_headers) -> None:
    refused = client.post(
        "/api/notes", json={"title": "Nope", "font": "comic"}, headers=auth_headers
    )
    assert refused.status_code == 422


def test_a_notes_stickies_round_trip(client: TestClient, auth_headers) -> None:
    note = client.post("/api/notes", json={"title": "Board dump"}, headers=auth_headers).json()
    items = [
        {"id": "s1", "x": 24, "y": 24, "width": 240, "height": 170,
         "text": "Move me", "color": "mint", "font": "marker", "z": 1},
        {"id": "s2", "x": 300, "y": 90, "width": 200, "height": 140,
         "text": "And me", "color": "sky", "font": "serif", "z": 2},
    ]
    saved = client.patch(
        f"/api/notes/{note['id']}", json={"items": items}, headers=auth_headers
    )
    assert saved.status_code == 200
    assert saved.json()["items"] == items, "position, size, colour and face all stay"


def test_a_sticky_can_be_moved_and_resized_in_a_note(client: TestClient, auth_headers) -> None:
    note = client.post("/api/notes", json={"title": "Move"}, headers=auth_headers).json()
    client.patch(
        f"/api/notes/{note['id']}",
        json={"items": [{"id": "s1", "x": 0, "y": 0, "width": 240, "height": 170,
                         "text": "Here", "color": "butter", "font": "sans", "z": 1}]},
        headers=auth_headers,
    )
    moved = client.patch(
        f"/api/notes/{note['id']}",
        json={"items": [{"id": "s1", "x": 420, "y": 260, "width": 320, "height": 240,
                         "text": "Here", "color": "butter", "font": "sans", "z": 1}]},
        headers=auth_headers,
    ).json()
    assert (moved["items"][0]["x"], moved["items"][0]["y"]) == (420, 260)
    assert (moved["items"][0]["width"], moved["items"][0]["height"]) == (320, 240)


def test_a_note_made_only_of_stickies_is_allowed(client: TestClient, auth_headers) -> None:
    """Clearing the words off a note that still has stickies on it is fine."""
    note = client.post("/api/notes", json={"title": "Pinboard"}, headers=auth_headers).json()
    client.patch(
        f"/api/notes/{note['id']}",
        json={"items": [{"id": "s1", "x": 0, "y": 0, "width": 240, "height": 170,
                         "text": "Only this", "color": "butter", "font": "sans", "z": 1}]},
        headers=auth_headers,
    )
    emptied = client.patch(
        f"/api/notes/{note['id']}", json={"title": "", "body": ""}, headers=auth_headers
    )
    assert emptied.status_code == 200


def test_a_sticky_cannot_be_dropped_outside_the_allowed_size(
    client: TestClient, auth_headers
) -> None:
    note = client.post("/api/notes", json={"title": "Limits"}, headers=auth_headers).json()
    refused = client.patch(
        f"/api/notes/{note['id']}",
        json={"items": [{"id": "s1", "x": 0, "y": 0, "width": 4, "height": 170,
                         "text": "Too small", "color": "butter", "font": "sans", "z": 1}]},
        headers=auth_headers,
    )
    assert refused.status_code == 422


def test_another_user_cannot_pin_stickies_to_your_note(client: TestClient, auth_headers) -> None:
    note = client.post("/api/notes", json={"title": "Mine"}, headers=auth_headers).json()
    client.post(
        "/api/auth/signup",
        json={"email": "pinner@example.com", "password": "pinpass123", "name": "P"},
    )
    token = client.post(
        "/api/auth/login", json={"email": "pinner@example.com", "password": "pinpass123"}
    ).json()["access_token"]
    refused = client.patch(
        f"/api/notes/{note['id']}",
        json={"items": [{"id": "s1", "x": 0, "y": 0, "width": 240, "height": 170,
                         "text": "Theirs", "color": "butter", "font": "sans", "z": 1}]},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert refused.status_code == 404
