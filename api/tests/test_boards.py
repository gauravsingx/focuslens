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


# --- Turning a sticky note into a task ------------------------------------


def _other_user(client: TestClient, email="rival@example.com") -> dict[str, str]:
    client.post(
        "/api/auth/signup",
        json={"email": email, "password": "rivalpass123", "name": "Rival"},
    )
    token = client.post(
        "/api/auth/login", json={"email": email, "password": "rivalpass123"}
    ).json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def _board_with_note(client: TestClient, headers: dict[str, str], text: str) -> dict:
    board = _new_board(client, headers)
    client.patch(
        f"/api/boards/{board['id']}",
        json={"items": [_item(id="n1", text=text)]},
        headers=headers,
    )
    return board


def test_a_note_becomes_a_task_through_the_quick_add_parser(client, auth_headers) -> None:
    board = _board_with_note(client, auth_headers, "Revise SQL joins #Study ~45m !today")

    made = client.post(
        f"/api/boards/{board['id']}/items/n1/task", headers=auth_headers
    )
    assert made.status_code == 201
    linked = made.json()
    # The tokens are read out of the note exactly as they are from quick-add.
    assert linked["title"] == "Revise SQL joins"
    assert linked["project_name"] == "Study"
    assert linked["estimate_minutes"] == 45
    assert linked["focused_minutes"] == 0
    assert linked["status"] == "not_started"

    # The task knows which note it came from.
    task = next(
        t for t in client.get("/api/tasks", headers=auth_headers).json()
        if t["id"] == linked["id"]
    )
    assert task["source_board_id"] == board["id"]
    assert task["source_item_id"] == "n1"

    # And the board keeps the other half of the link.
    saved = client.get(f"/api/boards/{board['id']}", headers=auth_headers).json()
    assert saved["items"][0]["task_id"] == linked["id"]


def test_making_a_task_twice_returns_the_same_task(client, auth_headers) -> None:
    board = _board_with_note(client, auth_headers, "Draft the launch email #Admin")

    first = client.post(f"/api/boards/{board['id']}/items/n1/task", headers=auth_headers)
    second = client.post(f"/api/boards/{board['id']}/items/n1/task", headers=auth_headers)

    assert first.json()["id"] == second.json()["id"]
    assert len(client.get("/api/tasks", headers=auth_headers).json()) == 1


def test_an_empty_note_cannot_become_a_task(client, auth_headers) -> None:
    board = _board_with_note(client, auth_headers, "   ")
    made = client.post(f"/api/boards/{board['id']}/items/n1/task", headers=auth_headers)
    assert made.status_code == 422


def test_a_note_that_is_not_on_the_board_is_not_found(client, auth_headers) -> None:
    board = _board_with_note(client, auth_headers, "Something")
    assert client.post(
        f"/api/boards/{board['id']}/items/nope/task", headers=auth_headers
    ).status_code == 404


def test_another_user_cannot_make_a_task_from_my_note(client, auth_headers) -> None:
    board = _board_with_note(client, auth_headers, "Mine alone #Admin")
    theirs = _other_user(client)

    assert client.post(
        f"/api/boards/{board['id']}/items/n1/task", headers=theirs
    ).status_code == 404
    assert client.get(
        f"/api/boards/{board['id']}/linked-tasks", headers=theirs
    ).status_code == 404
    # Nothing was created in their account either.
    assert client.get("/api/tasks", headers=theirs).json() == []


def test_linked_tasks_reports_progress_and_focused_minutes(client, auth_headers) -> None:
    board = _board_with_note(client, auth_headers, "Revise SQL joins #Study ~45m")
    linked = client.post(
        f"/api/boards/{board['id']}/items/n1/task", headers=auth_headers
    ).json()

    started = client.post(
        "/api/sessions/start",
        json={"task_id": linked["id"], "mode": "countdown", "planned_minutes": 45},
        headers=auth_headers,
    ).json()
    client.post(f"/api/sessions/{started['id']}/stop", headers=auth_headers)
    client.patch(
        f"/api/tasks/{linked['id']}", json={"status": "done"}, headers=auth_headers
    )

    rows = client.get(f"/api/boards/{board['id']}/linked-tasks", headers=auth_headers).json()
    assert len(rows) == 1
    assert rows[0]["id"] == linked["id"]
    assert rows[0]["status"] == "done"
    # The session was stopped immediately, so it is under the 30s floor and
    # scores zero; what matters here is that the sum is reported at all.
    assert rows[0]["focused_minutes"] >= 0


def test_a_board_with_no_linked_notes_reports_nothing(client, auth_headers) -> None:
    board = _board_with_note(client, auth_headers, "Just a thought")
    assert client.get(
        f"/api/boards/{board['id']}/linked-tasks", headers=auth_headers
    ).json() == []


def test_a_task_link_from_another_user_is_scrubbed_on_save(client, auth_headers) -> None:
    """A board is saved as a whole document, so the link is checked on write."""
    theirs = _other_user(client, email="forger@example.com")
    their_task = client.post(
        "/api/tasks/quick-add", json={"text": "Their work"}, headers=theirs
    ).json()

    board = _new_board(client, auth_headers)
    saved = client.patch(
        f"/api/boards/{board['id']}",
        json={"items": [_item(id="n1", task_id=their_task["id"])]},
        headers=auth_headers,
    )
    assert saved.status_code == 200
    # Saved, but pointing at nothing: another user's task is not linkable.
    assert saved.json()["items"][0]["task_id"] is None


# --- Templates: a board can be created with a starting canvas -------------


def test_a_board_can_be_created_from_a_template(client, auth_headers) -> None:
    created = client.post(
        "/api/boards",
        json={
            "name": "Week of 5 January",
            "items": [_item(id="t1", kind="text", text="Monday"), _item(id="t2", text="")],
        },
        headers=auth_headers,
    )
    assert created.status_code == 201
    board = created.json()
    assert board["name"] == "Week of 5 January"
    assert [item["id"] for item in board["items"]] == ["t1", "t2"]

    # And it is an ordinary board immediately: nothing records the template.
    fetched = client.get(f"/api/boards/{board['id']}", headers=auth_headers).json()
    assert len(fetched["items"]) == 2


def test_a_template_cannot_smuggle_in_a_task_link(client, auth_headers) -> None:
    """A brand-new board has produced no tasks, so any link on it is noise."""
    mine = client.post(
        "/api/tasks/quick-add", json={"text": "Real work"}, headers=auth_headers
    ).json()
    board = client.post(
        "/api/boards",
        json={"name": "Sneaky", "items": [_item(id="t1", task_id=mine["id"])]},
        headers=auth_headers,
    ).json()
    assert board["items"][0]["task_id"] is None


def test_a_board_still_works_with_no_items_given(client, auth_headers) -> None:
    board = client.post("/api/boards", json={"name": "Blank"}, headers=auth_headers).json()
    assert board["items"] == []


# --- Sticky note -> Notes: thinking worth keeping gets a home -------------


def _fetch_note(client: TestClient, headers: dict[str, str], note_id: str) -> dict:
    """Notes are read from the list; there is no single-note GET."""
    notes = client.get("/api/notes", headers=headers).json()
    return next(note for note in notes if note["id"] == note_id)


def test_a_sticky_becomes_a_note_with_its_first_line_as_the_title(
    client, auth_headers
) -> None:
    board = _board_with_note(
        client,
        auth_headers,
        "Why the migration stalled #Study\nThe lock waits on the index.\nTry CONCURRENTLY.",
    )
    made = client.post(
        f"/api/boards/{board['id']}/items/n1/note", headers=auth_headers
    )
    assert made.status_code == 201
    note = made.json()
    assert note["title"] == "Why the migration stalled", "the #project tag is stripped"
    assert note["project_name"] == "Study", "and files the note"

    full = _fetch_note(client, auth_headers, note["id"])
    assert len(full["items"]) == 1, "the sticky came across as a sticky"
    sticky = full["items"][0]
    assert sticky["text"] == (
        "Why the migration stalled #Study\nThe lock waits on the index.\nTry CONCURRENTLY."
    ), "every word of it, exactly as written"
    assert full["body"] == "", "nothing was poured into the prose"


def test_a_one_line_sticky_makes_a_note_with_no_body(client, auth_headers) -> None:
    board = _board_with_note(client, auth_headers, "Ask Dana about the index")
    note = client.post(
        f"/api/boards/{board['id']}/items/n1/note", headers=auth_headers
    ).json()
    assert note["title"] == "Ask Dana about the index"
    assert note["project_name"] is None
    full = _fetch_note(client, auth_headers, note["id"])
    assert full["body"] == ""
    assert [i["text"] for i in full["items"]] == ["Ask Dana about the index"]


def test_the_board_remembers_which_note_a_sticky_became(client, auth_headers) -> None:
    board = _board_with_note(client, auth_headers, "Keep this thought")
    note = client.post(
        f"/api/boards/{board['id']}/items/n1/note", headers=auth_headers
    ).json()

    reread = client.get(f"/api/boards/{board['id']}", headers=auth_headers).json()
    assert reread["items"][0]["note_id"] == note["id"], "the link is on the sticky"

    linked = client.get(
        f"/api/boards/{board['id']}/linked-notes", headers=auth_headers
    ).json()
    assert [n["id"] for n in linked] == [note["id"]]


def test_saving_a_sticky_to_notes_twice_does_not_duplicate(client, auth_headers) -> None:
    board = _board_with_note(client, auth_headers, "Only once")
    first = client.post(
        f"/api/boards/{board['id']}/items/n1/note", headers=auth_headers
    ).json()
    again = client.post(
        f"/api/boards/{board['id']}/items/n1/note", headers=auth_headers
    )
    assert again.status_code == 201
    assert again.json()["id"] == first["id"]
    assert len(client.get("/api/notes", headers=auth_headers).json()) == 1


def test_an_empty_sticky_cannot_become_a_note(client, auth_headers) -> None:
    board = _board_with_note(client, auth_headers, "   ")
    failed = client.post(
        f"/api/boards/{board['id']}/items/n1/note", headers=auth_headers
    )
    assert failed.status_code == 422


def test_saving_a_sticky_that_is_not_on_the_board_is_not_found(
    client, auth_headers
) -> None:
    board = _board_with_note(client, auth_headers, "Here")
    missing = client.post(
        f"/api/boards/{board['id']}/items/nope/note", headers=auth_headers
    )
    assert missing.status_code == 404


def test_another_user_cannot_save_a_sticky_from_your_board(client, auth_headers) -> None:
    board = _board_with_note(client, auth_headers, "Mine alone")
    theirs = _other_user(client, email="peeker@example.com")
    assert (
        client.post(
            f"/api/boards/{board['id']}/items/n1/note", headers=theirs
        ).status_code
        == 404
    )
    assert (
        client.get(f"/api/boards/{board['id']}/linked-notes", headers=theirs).status_code
        == 404
    )


def test_a_note_link_from_another_user_is_scrubbed_on_save(client, auth_headers) -> None:
    """The same write-time check the task link gets, for the note link."""
    theirs = _other_user(client, email="noteforger@example.com")
    their_note = client.post(
        "/api/notes", json={"title": "Their thinking"}, headers=theirs
    ).json()

    board = _new_board(client, auth_headers)
    saved = client.patch(
        f"/api/boards/{board['id']}",
        json={"items": [_item(id="n1", note_id=their_note["id"])]},
        headers=auth_headers,
    )
    assert saved.status_code == 200
    assert saved.json()["items"][0]["note_id"] is None


def test_a_template_cannot_arrive_with_a_note_link(client, auth_headers) -> None:
    mine = client.post(
        "/api/notes", json={"title": "Real note"}, headers=auth_headers
    ).json()
    created = client.post(
        "/api/boards",
        json={"name": "Fresh", "items": [_item(id="n1", note_id=mine["id"])]},
        headers=auth_headers,
    )
    assert created.status_code == 201
    assert created.json()["items"][0]["note_id"] is None


def test_a_sticky_can_be_both_a_task_and_a_note(client, auth_headers) -> None:
    """The two doors are independent: work to do, and thinking to keep."""
    board = _board_with_note(client, auth_headers, "Revise SQL joins #Study ~45m")
    task = client.post(
        f"/api/boards/{board['id']}/items/n1/task", headers=auth_headers
    ).json()
    note = client.post(
        f"/api/boards/{board['id']}/items/n1/note", headers=auth_headers
    ).json()

    item = client.get(f"/api/boards/{board['id']}", headers=auth_headers).json()["items"][0]
    assert item["task_id"] == task["id"]
    assert item["note_id"] == note["id"], "making the note kept the task link"


# --- Sending a sticky to a note the user picks ----------------------------


def test_a_sticky_is_appended_to_the_note_you_choose(client, auth_headers) -> None:
    target = client.post(
        "/api/notes",
        json={"title": "Study log", "body": "Monday: read chapter 3."},
        headers=auth_headers,
    ).json()
    board = _board_with_note(client, auth_headers, "The lock waits on the index.")

    sent = client.post(
        f"/api/boards/{board['id']}/items/n1/note",
        json={"note_id": target["id"]},
        headers=auth_headers,
    )
    assert sent.status_code == 201
    assert sent.json()["id"] == target["id"], "no new note was made"

    after = _fetch_note(client, auth_headers, target["id"])
    assert after["body"] == "Monday: read chapter 3.", "the writing there is untouched"
    assert [i["text"] for i in after["items"]] == ["The lock waits on the index."]
    assert len(client.get("/api/notes", headers=auth_headers).json()) == 1


def test_the_sticky_keeps_its_look_when_it_lands(client, auth_headers) -> None:
    """The square comes across, not just the words in it."""
    target = client.post("/api/notes", json={"title": "Empty"}, headers=auth_headers).json()
    board = _new_board(client, auth_headers)
    client.patch(
        f"/api/boards/{board['id']}",
        json={
            "items": [
                _item(id="n1", text="First thought", color="mint", font="marker",
                      width=300, height=210)
            ]
        },
        headers=auth_headers,
    )
    client.post(
        f"/api/boards/{board['id']}/items/n1/note",
        json={"note_id": target["id"]},
        headers=auth_headers,
    )
    sticky = _fetch_note(client, auth_headers, target["id"])["items"][0]
    assert sticky["color"] == "mint"
    assert sticky["font"] == "marker"
    assert (sticky["width"], sticky["height"]) == (300, 210)


def test_the_board_records_which_note_a_sticky_was_sent_to(client, auth_headers) -> None:
    target = client.post("/api/notes", json={"title": "Log"}, headers=auth_headers).json()
    board = _board_with_note(client, auth_headers, "Something")
    client.post(
        f"/api/boards/{board['id']}/items/n1/note",
        json={"note_id": target["id"]},
        headers=auth_headers,
    )
    item = client.get(f"/api/boards/{board['id']}", headers=auth_headers).json()["items"][0]
    assert item["note_id"] == target["id"]


def test_a_sticky_cannot_be_sent_into_another_users_note(client, auth_headers) -> None:
    theirs = _other_user(client, email="target@example.com")
    their_note = client.post(
        "/api/notes", json={"title": "Private", "body": "Mine"}, headers=theirs
    ).json()
    board = _board_with_note(client, auth_headers, "Trying it on")

    refused = client.post(
        f"/api/boards/{board['id']}/items/n1/note",
        json={"note_id": their_note["id"]},
        headers=auth_headers,
    )
    assert refused.status_code == 404
    assert _fetch_note(client, theirs, their_note["id"])["body"] == "Mine", "untouched"


def test_sending_twice_pins_two_stickies(client, auth_headers) -> None:
    """Unlike making a new note, sending into one is a deliberate act each time."""
    target = client.post("/api/notes", json={"title": "Log"}, headers=auth_headers).json()
    board = _board_with_note(client, auth_headers, "Same thought")
    for _ in range(2):
        client.post(
            f"/api/boards/{board['id']}/items/n1/note",
            json={"note_id": target["id"]},
            headers=auth_headers,
        )
    items = _fetch_note(client, auth_headers, target["id"])["items"]
    assert [i["text"] for i in items] == ["Same thought", "Same thought"]
    assert items[0]["id"] != items[1]["id"], "each is its own sticky"
    assert (items[0]["x"], items[0]["y"]) != (items[1]["x"], items[1]["y"]), (
        "the second lands clear of the first"
    )


def test_a_sticky_carries_a_font(client, auth_headers) -> None:
    board = _new_board(client, auth_headers)
    saved = client.patch(
        f"/api/boards/{board['id']}",
        json={"items": [_item(id="n1", font="marker")]},
        headers=auth_headers,
    )
    assert saved.json()["items"][0]["font"] == "marker"
    assert _new_board(client, auth_headers, name="Plain")["items"] == []


def test_a_sticky_font_defaults_to_sans(client, auth_headers) -> None:
    board = _board_with_note(client, auth_headers, "No font given")
    item = client.get(f"/api/boards/{board['id']}", headers=auth_headers).json()["items"][0]
    assert item["font"] == "sans"


def test_stickies_land_in_a_row_before_starting_a_new_one(client, auth_headers) -> None:
    """Arrivals read as a row of pinned scraps, not a pile."""
    target = client.post("/api/notes", json={"title": "Wall"}, headers=auth_headers).json()
    board = _new_board(client, auth_headers)
    client.patch(
        f"/api/boards/{board['id']}",
        json={
            "items": [
                _item(id=f"n{i}", text=f"Thought {i}", width=240, height=170)
                for i in range(4)
            ]
        },
        headers=auth_headers,
    )
    for i in range(4):
        client.post(
            f"/api/boards/{board['id']}/items/n{i}/note",
            json={"note_id": target["id"]},
            headers=auth_headers,
        )

    items = _fetch_note(client, auth_headers, target["id"])["items"]
    assert len(items) == 4
    assert items[0]["y"] == items[1]["y"], "the second sits beside the first"
    assert items[1]["x"] > items[0]["x"]
    assert items[2]["y"] > items[1]["y"], "the third starts a new row"
    assert items[2]["x"] == items[0]["x"], "lined up under the first"
    assert all(i["x"] + i["width"] <= 640 for i in items), "none hangs off the board"
