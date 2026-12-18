"""Boards: the canvas document, its validation, and the owner boundary."""
from __future__ import annotations

from fastapi.testclient import TestClient


def _item(**overrides) -> dict:
    item = {
        "id": "a1",
        "kind": "note",
        "x": 100,
        "y": 120,
        "width": 220,
        "height": 160,
        "text": "Ship the migration",
        "color": "butter",
        "z": 1,
    }
    item.update(overrides)
    return item


def _new_board(client: TestClient, headers: dict[str, str], name="My moodboard") -> dict:
    created = client.post("/api/boards", json={"name": name}, headers=headers)
    assert created.status_code == 201
    return created.json()


def test_a_new_board_starts_empty(client: TestClient, auth_headers) -> None:
    board = _new_board(client, auth_headers)
    assert board["name"] == "My moodboard"
    assert board["items"] == []


def test_a_blank_name_falls_back_rather_than_failing(client: TestClient, auth_headers) -> None:
    board = client.post("/api/boards", json={"name": "   "}, headers=auth_headers).json()
    assert board["name"] == "Untitled board"


def test_the_canvas_round_trips(client: TestClient, auth_headers) -> None:
    board = _new_board(client, auth_headers)
    items = [
        _item(id="a1", kind="note", text="Ship the migration"),
        _item(id="b2", kind="text", text="Q1 plan", color="white", z=2),
        _item(id="c3", kind="rect", text="", color="sky", z=3),
    ]
    saved = client.patch(
        f"/api/boards/{board['id']}", json={"items": items}, headers=auth_headers
    )
    assert saved.status_code == 200
    assert [i["id"] for i in saved.json()["items"]] == ["a1", "b2", "c3"]

    reread = client.get(f"/api/boards/{board['id']}", headers=auth_headers).json()
    assert reread["items"] == saved.json()["items"], "a reload shows the same canvas"
    assert reread["items"][0]["text"] == "Ship the migration"


def test_the_list_carries_a_count_but_not_the_canvas(client: TestClient, auth_headers) -> None:
    board = _new_board(client, auth_headers)
    client.patch(
        f"/api/boards/{board['id']}",
        json={"items": [_item(id="a1"), _item(id="b2")]},
        headers=auth_headers,
    )
    listed = client.get("/api/boards", headers=auth_headers).json()
    assert len(listed) == 1
    assert listed[0]["item_count"] == 2
    assert "items" not in listed[0], "the list stays small"


def test_renaming_leaves_the_canvas_alone(client: TestClient, auth_headers) -> None:
    board = _new_board(client, auth_headers)
    client.patch(
        f"/api/boards/{board['id']}", json={"items": [_item()]}, headers=auth_headers
    )
    renamed = client.patch(
        f"/api/boards/{board['id']}", json={"name": "Renamed"}, headers=auth_headers
    )
    assert renamed.status_code == 200
    assert renamed.json()["name"] == "Renamed"
    assert len(renamed.json()["items"]) == 1, "an unsent field is left alone"


def test_an_unknown_item_kind_is_refused(client: TestClient, auth_headers) -> None:
    board = _new_board(client, auth_headers)
    response = client.patch(
        f"/api/boards/{board['id']}",
        json={"items": [_item(kind="hologram")]},
        headers=auth_headers,
    )
    assert response.status_code == 422
    assert client.get(f"/api/boards/{board['id']}", headers=auth_headers).json()["items"] == []


def test_an_item_off_in_the_distance_is_refused(client: TestClient, auth_headers) -> None:
    board = _new_board(client, auth_headers)
    response = client.patch(
        f"/api/boards/{board['id']}",
        json={"items": [_item(x=9_999_999)]},
        headers=auth_headers,
    )
    assert response.status_code == 422


def test_a_board_cannot_hold_unbounded_items(client: TestClient, auth_headers) -> None:
    board = _new_board(client, auth_headers)
    too_many = [_item(id=f"i{n}") for n in range(400)]
    response = client.patch(
        f"/api/boards/{board['id']}", json={"items": too_many}, headers=auth_headers
    )
    assert response.status_code == 422


def test_boards_are_private_to_their_owner(client: TestClient, auth_headers) -> None:
    mine = _new_board(client, auth_headers)

    client.post(
        "/api/auth/signup",
        json={"email": "snoop@example.com", "password": "snooppass123", "name": "Snoop"},
    )
    token = client.post(
        "/api/auth/login", json={"email": "snoop@example.com", "password": "snooppass123"}
    ).json()["access_token"]
    theirs = {"Authorization": f"Bearer {token}"}

    assert client.get("/api/boards", headers=theirs).json() == []
    # Another user's id must read as "not found", never as "forbidden".
    assert client.get(f"/api/boards/{mine['id']}", headers=theirs).status_code == 404
    assert client.patch(
        f"/api/boards/{mine['id']}", json={"name": "Taken"}, headers=theirs
    ).status_code == 404
    assert client.delete(f"/api/boards/{mine['id']}", headers=theirs).status_code == 404

    assert client.get(f"/api/boards/{mine['id']}", headers=auth_headers).status_code == 200


def test_deleting_a_board(client: TestClient, auth_headers) -> None:
    board = _new_board(client, auth_headers)
    assert client.delete(f"/api/boards/{board['id']}", headers=auth_headers).status_code == 204
    assert client.get("/api/boards", headers=auth_headers).json() == []


def test_boards_need_a_token(client: TestClient) -> None:
    assert client.get("/api/boards").status_code in (401, 403)
