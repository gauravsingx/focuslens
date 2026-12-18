"""Sign-up, sign-in, and the rule that a user only ever sees their own data."""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient


def test_signup_returns_a_token_and_creates_starter_projects(
    client: TestClient, signup_payload: dict[str, str]
) -> None:
    response = client.post("/api/auth/signup", json=signup_payload)
    assert response.status_code == 201
    token = response.json()["access_token"]

    headers = {"Authorization": f"Bearer {token}"}
    me = client.get("/api/auth/me", headers=headers)
    assert me.status_code == 200
    assert me.json()["email"] == signup_payload["email"]
    assert me.json()["timezone"] == "Europe/London"

    projects = client.get("/api/projects", headers=headers).json()
    assert {project["name"] for project in projects} == {"Coding", "Admin"}


def test_signup_rejects_a_duplicate_email(
    client: TestClient, signup_payload: dict[str, str]
) -> None:
    assert client.post("/api/auth/signup", json=signup_payload).status_code == 201
    second = client.post("/api/auth/signup", json=signup_payload)
    assert second.status_code == 409
    assert "already exists" in second.json()["detail"]


def test_signup_rejects_an_unknown_timezone(
    client: TestClient, signup_payload: dict[str, str]
) -> None:
    response = client.post(
        "/api/auth/signup", json={**signup_payload, "timezone": "Mars/Olympus"}
    )
    assert response.status_code == 422


@pytest.mark.parametrize(
    "legacy_name",
    ["Asia/Calcutta", "US/Eastern", "Europe/Kiev", "Asia/Saigon"],
)
def test_signup_accepts_legacy_timezone_names(
    client: TestClient, signup_payload: dict[str, str], legacy_name: str
) -> None:
    """Browsers still report the old IANA aliases, so signup must take them.

    Chrome on Windows reports Asia/Calcutta rather than Asia/Kolkata for India.
    A slim base image ships a tzdata without those backward-compatibility
    links, which made every such signup fail validation; the `tzdata` package
    in requirements.txt supplies the full database.
    """
    payload = {**signup_payload, "email": f"{legacy_name.replace('/', '-')}@example.com"}
    response = client.post("/api/auth/signup", json={**payload, "timezone": legacy_name})
    assert response.status_code == 201, response.text


def test_signup_rejects_a_short_password(
    client: TestClient, signup_payload: dict[str, str]
) -> None:
    response = client.post("/api/auth/signup", json={**signup_payload, "password": "short"})
    assert response.status_code == 422


def test_login_with_a_wrong_password_does_not_reveal_whether_the_email_exists(
    client: TestClient, signup_payload: dict[str, str]
) -> None:
    client.post("/api/auth/signup", json=signup_payload)

    wrong_password = client.post(
        "/api/auth/login",
        json={"email": signup_payload["email"], "password": "not-the-password"},
    )
    unknown_email = client.post(
        "/api/auth/login",
        json={"email": "nobody@example.com", "password": "not-the-password"},
    )

    assert wrong_password.status_code == unknown_email.status_code == 401
    assert wrong_password.json()["detail"] == unknown_email.json()["detail"]


def test_protected_routes_reject_missing_and_malformed_tokens(client: TestClient) -> None:
    assert client.get("/api/auth/me").status_code == 401
    assert (
        client.get("/api/auth/me", headers={"Authorization": "Bearer nonsense"}).status_code
        == 401
    )


def test_a_user_cannot_read_or_change_another_users_task(client: TestClient) -> None:
    def make_user(email: str) -> dict[str, str]:
        response = client.post(
            "/api/auth/signup",
            json={"email": email, "password": "a-good-password", "name": "Someone"},
        )
        return {"Authorization": f"Bearer {response.json()['access_token']}"}

    alice = make_user("alice@example.com")
    bob = make_user("bob@example.com")

    task_id = client.post(
        "/api/tasks", json={"title": "Alice's private task"}, headers=alice
    ).json()["id"]

    # Bob must not be able to see it, change it, or delete it.
    assert client.get(f"/api/tasks?status=not_started", headers=bob).json() == []
    assert client.patch(f"/api/tasks/{task_id}", json={"title": "hijacked"}, headers=bob).status_code == 404
    assert client.delete(f"/api/tasks/{task_id}", headers=bob).status_code == 404

    # ...and it is untouched for Alice.
    assert client.get("/api/tasks", headers=alice).json()[0]["title"] == "Alice's private task"


def test_settings_update_and_demo_login_when_unseeded(
    client: TestClient, auth_headers: dict[str, str]
) -> None:
    response = client.patch(
        "/api/auth/me",
        json={"name": "Renamed", "default_focus_minutes": 50, "default_sound": "rain"},
        headers=auth_headers,
    )
    assert response.status_code == 200
    assert response.json()["name"] == "Renamed"
    assert response.json()["default_focus_minutes"] == 50
    assert response.json()["default_sound"] == "rain"

    # No demo account has been seeded in the test database.
    assert client.post("/api/auth/demo").status_code == 503
