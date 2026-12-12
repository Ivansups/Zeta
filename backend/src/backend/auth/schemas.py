import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator


class UserRoleUpdateRequest(BaseModel):
    role: str = Field(..., pattern="^(elder|helper|student)$")


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    telegram_id: int
    role: str
    group_id: uuid.UUID | None = None
    group_name: str | None = None
    subgroup_number: int | None = None
    display_name: str | None = None
    username: str | None = None
    photo_url: str | None = None
    group_require_homework_moderation: bool | None = None
    created_at: datetime


class GroupSettingsUpdateRequest(BaseModel):
    require_homework_moderation: bool


class GroupResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    faculty: str | None = None
    university: str | None = None
    require_homework_moderation: bool = True
    created_at: datetime


class GroupCreateRequest(BaseModel):
    name: str = Field(
        ...,
        min_length=2,
        max_length=64,
        description="Название группы, например IU5-11B",
    )
    faculty: str | None = Field(None, max_length=128)
    university: str | None = Field(None, max_length=128)


class TelegramWidgetAuthRequest(BaseModel):
    id: int
    first_name: str | None = None
    last_name: str | None = None
    username: str | None = None
    photo_url: str | None = None
    auth_date: int
    hash: str
    invite_token: str | None = None


class TelegramWebAppAuthRequest(BaseModel):
    init_data: str
    invite_token: str | None = None


class DevLoginRequest(BaseModel):
    invite_token: str | None = None
    # Honoured only while dev login is enabled; lets E2E act as a second user.
    telegram_id: int | None = Field(default=None, gt=0, le=9_223_372_036_854_775_807)


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"  # noqa: S105
    # Only filled for non-cookie clients (mobile apps); web keeps the httpOnly cookie
    refresh_token: str | None = None
    user: UserResponse


class ElderInviteCreateRequest(BaseModel):
    group_name: str = Field(..., min_length=2, max_length=64)


class StudentInviteCreateRequest(BaseModel):
    subgroup_number: int = Field(..., ge=1, le=2)
    # Admins may target any group; elders always use their own group
    group_id: uuid.UUID | None = None


class RoleInviteCreateRequest(BaseModel):
    role: str = Field(..., pattern="^(helper|curator)$")
    group_id: uuid.UUID | None = None


class JoinGroupRequest(BaseModel):
    token: str = Field(..., min_length=1, max_length=128)

    @field_validator("token")
    @classmethod
    def _strip_token(cls, v: str) -> str:
        return v.strip()


class InvitePreviewRequest(BaseModel):
    token: str = Field(..., min_length=1, max_length=128)

    @field_validator("token")
    @classmethod
    def _strip_token(cls, v: str) -> str:
        return v.strip()


class InvitePreviewResponse(BaseModel):
    """Read-only description of an invite, safe to show before joining."""

    group_id: uuid.UUID | None = None
    group_name: str | None = None
    subgroup_number: int | None = None
    role: str
    expires_at: datetime
    elder_name: str | None = None


class InviteResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    invite_url: str = ""
    token: str | None = None
    role: str
    group_id: uuid.UUID | None = None
    group_name: str | None = None
    subgroup_number: int | None = None
    is_single_use: bool
    is_revoked: bool
    activations_count: int
    expires_at: datetime
    created_at: datetime


class TelegramBotAuthRequest(BaseModel):
    telegram_id: int


class BotUserResponse(BaseModel):
    telegram_id: int
    role: str
    group_id: str | None = None
    subgroup: int | None = None


class GroupAdminSummaryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    faculty: str | None = None
    university: str | None = None
    created_at: datetime
    elder: UserResponse | None = None
    helpers: list[UserResponse] = Field(default_factory=list)
    students_count: int = 0


class GroupElderUpdateRequest(BaseModel):
    user_id: uuid.UUID


class GroupHelperAddRequest(BaseModel):
    user_id: uuid.UUID


class GroupHelperResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    group_id: uuid.UUID
    user_id: uuid.UUID
    created_at: datetime
    user: UserResponse | None = None


class GroupElderResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    group_id: uuid.UUID
    user_id: uuid.UUID
    created_at: datetime
