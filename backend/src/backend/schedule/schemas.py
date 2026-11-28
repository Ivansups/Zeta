"""Pydantic schemas for schedule API responses."""

import uuid
from typing import Any, Self

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from backend.schedule.normalization import normalize_day_of_week, normalize_time


class SchedulePairCreate(BaseModel):
    """Payload to create a new timetable slot."""

    group_id: uuid.UUID | None = None
    day_of_week: str
    pair_number: int = Field(ge=1, le=10)
    start_time: str
    end_time: str
    week_parity: str = "both"
    subgroup: int | None = None
    subject: str
    subject_id: str | None = None
    teacher: str | None = None
    teacher_title: str | None = None
    room: str | None = None
    building: str | None = None
    is_online: bool = False
    lesson_type: str = "other"
    notes: list[str] = Field(default_factory=list)

    @field_validator("day_of_week")
    @classmethod
    def _normalize_day(cls, value: str) -> str:
        return normalize_day_of_week(value)

    @field_validator("start_time", "end_time")
    @classmethod
    def _normalize_time(cls, value: str) -> str:
        return normalize_time(value)

    @field_validator("week_parity")
    @classmethod
    def _normalize_parity(cls, value: str) -> str:
        allowed = {"both", "numerator", "denominator"}
        normalized = value.strip().lower()
        if normalized not in allowed:
            msg = f"Некорректная чётность недели: {value!r}"
            raise ValueError(msg)
        return normalized

    @model_validator(mode="after")
    def _validate_time_order(self) -> Self:
        if self.start_time and self.end_time and self.start_time >= self.end_time:
            msg = (
                f"Время начала ({self.start_time}) должно быть "
                f"раньше времени окончания ({self.end_time})"
            )
            raise ValueError(msg)
        return self


class SchedulePairUpdate(BaseModel):
    """Payload to partially update an existing timetable slot."""

    day_of_week: str | None = None
    pair_number: int | None = Field(default=None, ge=1, le=10)
    start_time: str | None = None
    end_time: str | None = None
    week_parity: str | None = None
    subgroup: int | None = None
    subject: str | None = None
    subject_id: str | None = None
    teacher: str | None = None
    teacher_title: str | None = None
    room: str | None = None
    building: str | None = None
    is_online: bool | None = None
    lesson_type: str | None = None
    notes: list[str] | None = None

    @field_validator("day_of_week")
    @classmethod
    def _normalize_day(cls, value: str | None) -> str | None:
        return normalize_day_of_week(value) if value is not None else None

    @field_validator("start_time", "end_time")
    @classmethod
    def _normalize_time(cls, value: str | None) -> str | None:
        return normalize_time(value) if value is not None else None

    @field_validator("week_parity")
    @classmethod
    def _normalize_parity(cls, value: str | None) -> str | None:
        if value is None:
            return None
        allowed = {"both", "numerator", "denominator"}
        normalized = value.strip().lower()
        if normalized not in allowed:
            msg = f"Некорректная чётность недели: {value!r}"
            raise ValueError(msg)
        return normalized

    @model_validator(mode="after")
    def _validate_time_order(self) -> Self:
        if self.start_time and self.end_time and self.start_time >= self.end_time:
            msg = (
                f"Время начала ({self.start_time}) должно быть "
                f"раньше времени окончания ({self.end_time})"
            )
            raise ValueError(msg)
        return self


class SchedulePairRead(BaseModel):
    """Schema representing a saved schedule pair returned by the API."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    group_id: uuid.UUID
    group_name: str | None = None
    subgroup: int | None = None
    day_of_week: str
    pair_number: int
    start_time: str
    end_time: str
    week_parity: str
    subject: str
    subject_id: str | None = None
    teacher: str | None = None
    teacher_title: str | None = None
    room: str | None = None
    is_online: bool = False
    lesson_type: str = "other"
    notes: list[str] = Field(default_factory=list)


class ScheduleImportResponse(BaseModel):
    """Response after parsing and importing schedule into database."""

    status: str = "ok"
    groups_processed: int
    pairs_saved: int
    parse_stats: dict[str, Any] = Field(default_factory=dict)
