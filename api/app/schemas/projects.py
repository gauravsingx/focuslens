"""Project request and response bodies."""
from __future__ import annotations

import re
import uuid

from pydantic import BaseModel, ConfigDict, Field, field_validator

HEX_COLOR = re.compile(r"^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$")


def _validate_color(value: str) -> str:
    if not HEX_COLOR.match(value):
        raise ValueError("Color must be a hex value such as #3355E8.")
    return value.upper()


class ProjectCreate(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    color: str = Field(default="#3355E8")

    @field_validator("name")
    @classmethod
    def strip_name(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Project name cannot be blank.")
        return cleaned

    @field_validator("color")
    @classmethod
    def check_color(cls, value: str) -> str:
        return _validate_color(value)


class ProjectUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    color: str | None = None
    archived: bool | None = None

    @field_validator("color")
    @classmethod
    def check_color(cls, value: str | None) -> str | None:
        return None if value is None else _validate_color(value)


class ProjectResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    color: str
    archived: bool
