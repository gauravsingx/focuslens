"""Sign up, log in, the current user, settings, and the demo login."""
from __future__ import annotations

from fastapi import APIRouter, HTTPException, Response, status
from sqlalchemy import select

from app.config import settings
from app.deps import CurrentUser, DbSession
from app.models import User
from app.schemas.auth import (
    AuthProvidersResponse,
    GoogleSignInRequest,
    LoginRequest,
    SignupRequest,
    TokenResponse,
    UserResponse,
    UserUpdate,
)
from app.security import create_access_token, hash_password, verify_password
from app.services import google_auth

router = APIRouter(prefix="/auth", tags=["auth"])

INVALID_LOGIN = HTTPException(
    status_code=status.HTTP_401_UNAUTHORIZED,
    detail="That email and password do not match an account.",
)


def _default_projects(user: User) -> list:
    """A new account starts with a couple of projects so Today is not empty."""
    from app.models import Project

    return [
        Project(user_id=user.id, name="Coding", color="#257DE0"),
        Project(user_id=user.id, name="Admin", color="#F47230"),
    ]


@router.post("/signup", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def signup(payload: SignupRequest, db: DbSession) -> TokenResponse:
    email = payload.email.lower()
    existing = db.scalar(select(User).where(User.email == email))
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with that email already exists.",
        )

    user = User(
        email=email,
        password_hash=hash_password(payload.password),
        name=payload.name,
        timezone=payload.timezone,
    )
    db.add(user)
    db.flush()  # assigns user.id before the projects reference it
    db.add_all(_default_projects(user))
    db.commit()

    return TokenResponse(access_token=create_access_token(str(user.id)))


@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest, db: DbSession) -> TokenResponse:
    user = db.scalar(select(User).where(User.email == payload.email.lower()))
    # The same error for "no such user" and "wrong password", so the endpoint
    # does not reveal which emails are registered.
    # A Google-only account has no password_hash, so there is nothing to match.
    if user is None or not user.password_hash:
        raise INVALID_LOGIN
    if not verify_password(payload.password, user.password_hash):
        raise INVALID_LOGIN
    return TokenResponse(access_token=create_access_token(str(user.id)))


@router.get("/providers", response_model=AuthProvidersResponse)
def list_providers() -> AuthProvidersResponse:
    """Tell the sign-in page whether to offer the Google button."""
    enabled = google_auth.is_enabled()
    return AuthProvidersResponse(
        google=enabled,
        google_client_id=settings.google_client_id if enabled else None,
    )


@router.post("/google", response_model=TokenResponse)
def sign_in_with_google(payload: GoogleSignInRequest, db: DbSession) -> TokenResponse:
    """Sign in or sign up with a verified Google ID token.

    One endpoint covers both: Google has already told us whether this person
    is new, so making them choose "sign in" or "sign up" would be noise.
    """
    identity = google_auth.verify_id_token(payload.credential)

    # Match on the Google subject first: it survives an email change.
    user = db.scalar(select(User).where(User.google_sub == identity.subject))

    if user is None:
        # Otherwise fall back to the verified email, which links a Google
        # sign-in to an account that was originally created with a password.
        user = db.scalar(select(User).where(User.email == identity.email))
        if user is not None:
            user.google_sub = identity.subject

    if user is None:
        user = User(
            email=identity.email,
            password_hash=None,  # they sign in through Google, not a password
            google_sub=identity.subject,
            name=identity.name,
            timezone=payload.timezone,
        )
        db.add(user)
        db.flush()  # assigns user.id before the projects reference it
        db.add_all(_default_projects(user))

    db.commit()
    return TokenResponse(access_token=create_access_token(str(user.id)))


@router.post("/demo", response_model=TokenResponse)
def login_as_demo(db: DbSession) -> TokenResponse:
    """One-click login to the seeded demo account."""
    user = db.scalar(select(User).where(User.email == settings.demo_email.lower()))
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="The demo account has not been seeded yet. Run: python -m app.seed",
        )
    return TokenResponse(access_token=create_access_token(str(user.id)))


@router.get("/me", response_model=UserResponse)
def read_me(current_user: CurrentUser) -> User:
    return current_user


@router.patch("/me", response_model=UserResponse)
def update_me(payload: UserUpdate, current_user: CurrentUser, db: DbSession) -> User:
    changes = payload.model_dump(exclude_unset=True, exclude_none=True)
    for field, value in changes.items():
        setattr(current_user, field, value)
    db.commit()
    db.refresh(current_user)
    return current_user


@router.delete("/me", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def delete_me(current_user: CurrentUser, db: DbSession) -> Response:
    """Delete the account and everything attached to it."""
    if current_user.is_demo:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="The shared demo account cannot be deleted.",
        )
    db.delete(current_user)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
