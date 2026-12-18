"""Break reminders: defaults, the countdown, snoozing and the owner boundary."""
from __future__ import annotations

from fastapi.testclient import TestClient


def _state(client: TestClient, headers: dict[str, str]) -> dict:
    response = client.get("/api/reminders", headers=headers)
    assert response.status_code == 200
    return response.json()


def test_an_account_gets_a_starter_set(client: TestClient, auth_headers) -> None:
    state = _state(client, auth_headers)
    labels = {r["label"] for r in state["reminders"]}
    assert labels == {
        "Drink water",
        "Walk & stretch",
        "Rest your eyes",
        "Touch grass",
        "Posture check",
    }
    assert state["enabled"] is True
    assert state["paused"] is False
    assert state["paused_until"] is None


def test_the_starter_set_is_only_created_once(client: TestClient, auth_headers) -> None:
    first = _state(client, auth_headers)
    second = _state(client, auth_headers)
    assert [r["id"] for r in first["reminders"]] == [r["id"] for r in second["reminders"]]


def test_reminders_are_listed_soonest_first(client: TestClient, auth_headers) -> None:
    state = _state(client, auth_headers)
    due = [r["due_in_seconds"] for r in state["reminders"]]
    assert due == sorted(due)
    # "Rest your eyes" runs every 20 minutes, so it is first on a fresh account.
    assert state["reminders"][0]["label"] == "Rest your eyes"


def test_marking_one_done_restarts_its_cycle(client: TestClient, auth_headers) -> None:
    state = _state(client, auth_headers)
    eyes = next(r for r in state["reminders"] if r["key"] == "eyes")

    done = client.post(f"/api/reminders/{eyes['id']}/done", headers=auth_headers)
    assert done.status_code == 200
    # Back to a full interval, give or take the time the request took.
    assert 20 * 60 - 5 <= done.json()["due_in_seconds"] <= 20 * 60


def test_changing_the_interval_restarts_the_cycle(client: TestClient, auth_headers) -> None:
    state = _state(client, auth_headers)
    water = next(r for r in state["reminders"] if r["key"] == "water")

    changed = client.patch(
        f"/api/reminders/{water['id']}", json={"every_minutes": 90}, headers=auth_headers
    )
    assert changed.status_code == 200
    assert changed.json()["every_minutes"] == 90
    assert 90 * 60 - 5 <= changed.json()["due_in_seconds"] <= 90 * 60


def test_a_reminder_can_be_turned_off_and_renamed(client: TestClient, auth_headers) -> None:
    state = _state(client, auth_headers)
    posture = next(r for r in state["reminders"] if r["key"] == "posture")

    changed = client.patch(
        f"/api/reminders/{posture['id']}",
        json={"enabled": False, "label": "Sit up straight"},
        headers=auth_headers,
    )
    assert changed.status_code == 200
    assert changed.json()["enabled"] is False
    assert changed.json()["label"] == "Sit up straight"


def test_an_impossible_interval_is_refused(client: TestClient, auth_headers) -> None:
    state = _state(client, auth_headers)
    water = next(r for r in state["reminders"] if r["key"] == "water")
    for bad in (0, -5, 10_000):
        response = client.patch(
            f"/api/reminders/{water['id']}", json={"every_minutes": bad}, headers=auth_headers
        )
        assert response.status_code == 422


def test_pausing_and_resuming(client: TestClient, auth_headers) -> None:
    paused = client.post("/api/reminders/pause", json={"minutes": 60}, headers=auth_headers)
    assert paused.status_code == 200
    assert paused.json()["paused"] is True
    assert paused.json()["paused_until"] is not None

    resumed = client.post("/api/reminders/pause", json={"minutes": 0}, headers=auth_headers)
    assert resumed.status_code == 200
    assert resumed.json()["paused"] is False
    assert resumed.json()["paused_until"] is None


def test_done_for_today_is_quiet_until_the_users_own_tomorrow(client: TestClient) -> None:
    # Kolkata is UTC+5:30, so "tomorrow" there is not "tomorrow" in UTC.
    client.post(
        "/api/auth/signup",
        json={
            "email": "kolkata@example.com",
            "password": "kolkatapass123",
            "name": "Ravi",
            "timezone": "Asia/Kolkata",
        },
    )
    token = client.post(
        "/api/auth/login",
        json={"email": "kolkata@example.com", "password": "kolkatapass123"},
    ).json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    response = client.post("/api/reminders/done-for-today", headers=headers)
    assert response.status_code == 200
    assert response.json()["paused"] is True

    from datetime import datetime
    from zoneinfo import ZoneInfo

    paused_until = datetime.fromisoformat(response.json()["paused_until"])
    local = paused_until.astimezone(ZoneInfo("Asia/Kolkata"))
    assert (local.hour, local.minute) == (0, 0), "quiet until local midnight"


def test_the_master_switch_turns_them_all_off(client: TestClient, auth_headers) -> None:
    off = client.put("/api/reminders/settings", json={"enabled": False}, headers=auth_headers)
    assert off.status_code == 200
    assert off.json()["enabled"] is False
    assert _state(client, auth_headers)["enabled"] is False


def test_a_custom_reminder_can_be_added_and_removed(client: TestClient, auth_headers) -> None:
    created = client.post(
        "/api/reminders",
        json={"label": "Refill the kettle", "every_minutes": 75, "break_seconds": 120},
        headers=auth_headers,
    )
    assert created.status_code == 201
    assert created.json()["label"] == "Refill the kettle"

    labels = {r["label"] for r in _state(client, auth_headers)["reminders"]}
    assert "Refill the kettle" in labels

    removed = client.delete(f"/api/reminders/{created.json()['id']}", headers=auth_headers)
    assert removed.status_code == 204
    labels = {r["label"] for r in _state(client, auth_headers)["reminders"]}
    assert "Refill the kettle" not in labels


def test_reminders_are_private_to_their_owner(client: TestClient, auth_headers) -> None:
    mine = _state(client, auth_headers)["reminders"][0]

    client.post(
        "/api/auth/signup",
        json={"email": "nosy@example.com", "password": "nosypass1234", "name": "Nosy"},
    )
    token = client.post(
        "/api/auth/login", json={"email": "nosy@example.com", "password": "nosypass1234"}
    ).json()["access_token"]
    theirs = {"Authorization": f"Bearer {token}"}

    # Another user's id must read as "not found", never as "forbidden".
    assert client.patch(
        f"/api/reminders/{mine['id']}", json={"enabled": False}, headers=theirs
    ).status_code == 404
    assert client.post(f"/api/reminders/{mine['id']}/done", headers=theirs).status_code == 404
    assert client.delete(f"/api/reminders/{mine['id']}", headers=theirs).status_code == 404


def test_reminders_need_a_token(client: TestClient) -> None:
    assert client.get("/api/reminders").status_code in (401, 403)
