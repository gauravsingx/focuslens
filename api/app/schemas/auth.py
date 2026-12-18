"""Request and response bodies for authentication and settings."""
from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from app.models import SOUNDS


class SignupRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    name: str = Field(min_length=1, max_length=120)
    timezone: str = Field(default="UTC", max_length=64)

    @field_validator("name")
    @classmethod
    def strip_name(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Name cannot be blank.")
        return cleaned

    @field_validator("timezone")
    @classmethod
    def known_timezone(cls, value: str) -> str:
        from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError):
            raise ValueError(f"'{value}' is not a known timezone name.") from None
        return value


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1)


class GoogleSignInRequest(BaseModel):
    """The ID token the browser received from Google."""

    credential: str = Field(min_length=1, max_length=4096)
    timezone: str = Field(default="UTC", max_length=64)

    @field_validator("timezone")
    @classmethod
    def known_timezone(cls, value: str) -> str:
        return SignupRequest.known_timezone(value)


class AuthProvidersResponse(BaseModel):
    """Which sign-in methods this server offers, so the UI can adapt."""

    google: bool
    google_client_id: str | None = None


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: EmailStr
    name: str
    timezone: str
    default_focus_minutes: int
    default_break_minutes: int
    default_long_break_minutes: int
    default_sound: str
    is_demo: bool
    created_at: datetime


class UserUpdate(BaseModel):
    """Settings screen. Every field is optional; only what is sent is changed."""

    name: str | None = Field(default=None, min_length=1, max_length=120)
    timezone: str | None = Field(default=None, max_length=64)
    default_focus_minutes: int | None = Field(default=None, ge=1, le=180)
    default_break_minutes: int | None = Field(default=None, ge=1, le=60)
    default_long_break_minutes: int | None = Field(default=None, ge=1, le=120)
    default_sound: str | None = None

    @field_validator("timezone")
    @classmethod
    def known_timezone(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return SignupRequest.known_timezone(value)

    @field_validator("default_sound")
    @classmethod
    def known_sound(cls, value: str | None) -> str | None:
        if value is not None and value not in SOUNDS:
            raise ValueError(f"Sound must be one of: {', '.join(SOUNDS)}.")
        return value
