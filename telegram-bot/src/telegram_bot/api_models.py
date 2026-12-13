"""Typed payloads exchanged with the Zeta backend API."""

from datetime import datetime

from pydantic import BaseModel, Field


class BotUser(BaseModel):
    """Telegram user profile resolved by the backend for bot requests."""

    telegram_id: int
    role: str
    group_id: str | None = None
    subgroup: int | None = None


class HomeworkDraft(BaseModel):
    """Structured homework draft parsed from free-form text."""

    draft_id: str
    subject: str
    description: str
    deadline: datetime | None = None
    pair_number: int | None = None
    subgroup: int | None = None
    status: str = "approved"


class ConfirmedHomework(BaseModel):
    """Homework persisted after the user confirmed the draft."""

    id: str
    subject: str
    description: str = ""
    deadline: datetime | None = None
    pair_number: int | None = None
    subgroup: int | None = None
    status: str = "approved"


class HomeworkItem(BaseModel):
    """Single homework entry returned by the question-answering endpoint."""

    subject: str
    description: str
    deadline: datetime | None = None
    subgroup: int | None = None


class AskResponse(BaseModel):
    """Answer to a student question with optional structured homework items."""

    answer: str
    items: list[HomeworkItem] = Field(default_factory=list)


class SchedulePair(BaseModel):
    """Mirror of the backend `SchedulePairRead` payload."""

    id: str
    group_id: str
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


class InvitePreview(BaseModel):
    """Invite details shown before the user confirms joining."""

    group_id: str | None = None
    group_name: str | None = None
    subgroup_number: int | None = None
    role: str
    expires_at: datetime
