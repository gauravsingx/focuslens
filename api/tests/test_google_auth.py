"""Sign in with Google.

The real Google verification call is replaced with a stub, so these tests
check *our* behaviour: that an unverified token is rejected, that a Google
sign-in links to an existing account rather than duplicating it, and that a
password-less account cannot be entered through the password form.
"""
from __future__ import annotations

import pytest
from fastapi import HTTPException
from sqlalchemy import select

from app.config import settings
from app.models import Project, User
from app.services import google_auth
from app.services.google_auth import GoogleIdentity


@pytest.fixture
def google_enabled(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "google_client_id", "test-client-id.apps.googleusercontent.com")


def _stub_verify(monkeypatch: pytest.MonkeyPatch, identity: GoogleIdentity) -> None:
    """Pretend Google verified the token and returned these claims."""
    monkeypatch.setattr(google_auth, "verify_id_token", lambda credential: identity)
    monkeypatch.setattr("app.routers.auth.google_auth.verify_id_token", lambda c: identity)


@pytest.fixture
def google_disabled(monkeypatch: pytest.MonkeyPatch) -> None:
    """Pin the setting off, so the test does not depend on the environment."""
    monkeypatch.setattr(settings, "google_client_id", "")


def test_providers_hides_google_when_unconfigured(client, google_disabled) -> None:
    response = client.get("/api/auth/providers")
    assert response.status_code == 200
    assert response.json() == {"google": False, "google_client_id": None}


def test_providers_advertises_google_when_configured(client, google_enabled) -> None:
    body = client.get("/api/auth/providers").json()
    assert body["google"] is True
    assert body["google_client_id"] == "test-client-id.apps.googleusercontent.com"


def test_google_sign_in_is_refused_when_unconfigured(client, google_disabled) -> None:
    response = client.post("/api/auth/google", json={"credential": "anything"})
    assert response.status_code == 503


def test_google_sign_in_creates_an_account(client, db, monkeypatch, google_enabled) -> None:
    _stub_verify(monkeypatch, GoogleIdentity(subject="g-1", email="ada@example.com", name="Ada"))

    response = client.post("/api/auth/google", json={"credential": "token", "timezone": "Europe/Paris"})
    assert response.status_code == 200
    assert response.json()["access_token"]

    user = db.scalar(select(User).where(User.email == "ada@example.com"))
    assert user is not None
    assert user.google_sub == "g-1"
    assert user.password_hash is None, "a Google account stores no password"
    assert user.timezone == "Europe/Paris"
    # New accounts still get their starter projects.
    projects = db.scalars(select(Project).where(Project.user_id == user.id)).all()
    assert {p.name for p in projects} == {"Coding", "Admin"}


def test_google_sign_in_is_idempotent(client, db, monkeypatch, google_enabled) -> None:
    identity = GoogleIdentity(subject="g-2", email="grace@example.com", name="Grace")
    _stub_verify(monkeypatch, identity)

    client.post("/api/auth/google", json={"credential": "token"})
    client.post("/api/auth/google", json={"credential": "token"})

    users = db.scalars(select(User).where(User.email == "grace@example.com")).all()
    assert len(users) == 1, "signing in twice must not create a second account"


def test_google_links_to_an_existing_password_account(
    client, db, monkeypatch, google_enabled
) -> None:
    """Someone who signed up with a password keeps that one account."""
    client.post(
        "/api/auth/signup",
        json={"email": "linus@example.com", "password": "hunter2hunter2", "name": "Linus"},
    )
    _stub_verify(
        monkeypatch, GoogleIdentity(subject="g-3", email="linus@example.com", name="Linus")
    )

    assert client.post("/api/auth/google", json={"credential": "token"}).status_code == 200

    users = db.scalars(select(User).where(User.email == "linus@example.com")).all()
    assert len(users) == 1
    assert users[0].google_sub == "g-3"
    assert users[0].password_hash is not None, "the original password still works"


def test_google_account_cannot_be_entered_with_a_password(
    client, monkeypatch, google_enabled
) -> None:
    """A null password must never be treated as 'no password required'."""
    _stub_verify(monkeypatch, GoogleIdentity(subject="g-4", email="ken@example.com", name="Ken"))
    client.post("/api/auth/google", json={"credential": "token"})

    response = client.post(
        "/api/auth/login", json={"email": "ken@example.com", "password": ""}
    )
    assert response.status_code in (401, 422)

    response = client.post(
        "/api/auth/login", json={"email": "ken@example.com", "password": "anything-at-all"}
    )
    assert response.status_code == 401


def test_an_unverified_email_is_rejected(monkeypatch, google_enabled) -> None:
    """Google says the address is unconfirmed, so it cannot identify anyone.

    Without this check, anyone able to set an arbitrary unverified address on
    a Google account could use it to claim somebody else's FocusLens account.
    """
    import app.services.google_auth as mod

    claims = {
        "iss": "https://accounts.google.com",
        "sub": "g-5",
        "email": "someone-elses@example.com",
        "email_verified": False,
        "name": "Nobody",
    }
    monkeypatch.setattr(mod, "_verify_with_google", lambda credential: claims)

    with pytest.raises(HTTPException) as caught:
        mod.verify_id_token("token")
    assert caught.value.status_code == 401


def test_a_foreign_issuer_is_rejected(monkeypatch, google_enabled) -> None:
    """A token minted by anyone but Google is not a Google sign-in."""
    import app.services.google_auth as mod

    claims = {
        "iss": "https://evil.example.com",
        "sub": "g-6",
        "email": "ada@example.com",
        "email_verified": True,
    }
    monkeypatch.setattr(mod, "_verify_with_google", lambda credential: claims)

    with pytest.raises(HTTPException) as caught:
        mod.verify_id_token("token")
    assert caught.value.status_code == 401


def test_verified_claims_are_accepted(monkeypatch, google_enabled) -> None:
    import app.services.google_auth as mod

    claims = {
        "iss": "https://accounts.google.com",
        "sub": "g-7",
        "email": "Ada@Example.com",
        "email_verified": True,
        "name": "Ada Lovelace",
    }
    monkeypatch.setattr(mod, "_verify_with_google", lambda credential: claims)

    identity = mod.verify_id_token("token")
    assert identity.subject == "g-7"
    assert identity.email == "ada@example.com", "emails are normalised to lowercase"
    assert identity.name == "Ada Lovelace"


def test_a_malformed_token_is_rejected_without_stubbing(client, google_enabled) -> None:
    """Exercise the real verification path, libraries and all.

    Every other test here replaces `_verify_with_google`, so none of them
    executes its imports. google-auth needs `requests` for its HTTP transport
    and does not declare it, and the resulting ImportError surfaced as a 500 --
    meaning Google sign-in was broken for valid tokens too. This test fails if
    that dependency goes missing again.
    """
    response = client.post("/api/auth/google", json={"credential": "not-a-real-jwt"})
    assert response.status_code == 401, response.text
    assert "could not be verified" in response.json()["detail"]
