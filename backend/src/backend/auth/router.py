import uuid
from typing import Annotated

from fastapi import (
    APIRouter,
    Cookie,
    Depends,
    Header,
    HTTPException,
    Request,
    Response,
    status,
)
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from backend.auth.dependencies import (
    RequireAdmin,
    RequireElder,
    get_auth_service,
    get_current_user,
    get_settings,
    verify_internal_api_secret,
    verify_telegram_user_allowed,
)
from backend.auth.models import InviteToken, RoleEnum, User
from backend.auth.schemas import (
    BotUserResponse,
    DevLoginRequest,
    ElderInviteCreateRequest,
    GroupAdminSummaryResponse,
    GroupCreateRequest,
    GroupElderResponse,
    GroupElderUpdateRequest,
    GroupHelperAddRequest,
    GroupHelperResponse,
    GroupResponse,
    GroupSettingsUpdateRequest,
    InvitePreviewRequest,
    InvitePreviewResponse,
    InviteResponse,
    JoinGroupRequest,
    RoleInviteCreateRequest,
    StudentInviteCreateRequest,
    TelegramBotAuthRequest,
    TelegramWebAppAuthRequest,
    TelegramWidgetAuthRequest,
    TokenResponse,
    UserResponse,
    UserRoleUpdateRequest,
)
from backend.auth.security import (
    validate_telegram_webapp_init_data,
    validate_telegram_widget_data,
)
from backend.auth.service import AuthService
from backend.config import Settings
from backend.db.session import get_session
from backend.retention.service import RetentionService

router = APIRouter(prefix="/auth", tags=["auth"])


def _is_cookie_secure(request: Request) -> bool:
    """Trust the actual request scheme instead of a stringly-typed env flag."""
    forwarded_proto = request.headers.get("x-forwarded-proto", "")
    scheme = forwarded_proto.split(",")[0].strip() or request.url.scheme
    return scheme == "https"


def _refresh_token_for_body(raw_refresh: str, x_client_type: str | None) -> str | None:
    """Expose the refresh token only to clients that cannot keep cookies."""
    if (x_client_type or "").strip().lower() == "mobile":
        return raw_refresh
    return None


def _resolve_invite_group_id(
    current_user: User, requested: uuid.UUID | None
) -> uuid.UUID:
    """Pick the invite target group and enforce ownership for elders."""
    if current_user.role == RoleEnum.ADMIN.value:
        target = requested or current_user.group_id
        if target is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Администратору нужно указать group_id для инвайта",
            )
        return target
    if requested is not None and requested != current_user.group_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Нельзя создать инвайт для чужой группы",
        )
    if current_user.group_id is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="У старосты нет привязанной группы",  # noqa: RUF001
        )
    return current_user.group_id


def _set_auth_cookies(
    response: Response,
    access_token: str,
    refresh_token: str,
    refresh_days: int = 30,
    secure: bool = False,
) -> None:
    response.set_cookie(
        key="access_token",
        value=access_token,
        httponly=True,
        secure=secure,
        samesite="lax",
        max_age=15 * 60,
        path="/",
    )
    response.set_cookie(
        key="refresh_token",
        value=refresh_token,
        httponly=True,
        secure=secure,
        samesite="lax",
        max_age=refresh_days * 86400,
        path="/",
    )


def _clear_auth_cookies(response: Response, secure: bool = False) -> None:
    response.delete_cookie(
        key="access_token", path="/", httponly=True, secure=secure, samesite="lax"
    )
    response.delete_cookie(
        key="refresh_token", path="/", httponly=True, secure=secure, samesite="lax"
    )


@router.post("/telegram/widget", response_model=TokenResponse)
async def login_telegram_widget(
    payload: TelegramWidgetAuthRequest,
    request: Request,
    response: Response,
    service: Annotated[AuthService, Depends(get_auth_service)],
    settings: Annotated[Settings, Depends(get_settings)],
    x_client_type: Annotated[str | None, Header(alias="X-Client-Type")] = None,
) -> TokenResponse:
    try:
        raw_dict = payload.model_dump()
        validated_data = validate_telegram_widget_data(
            raw_dict, bot_token=settings.telegram_bot_token
        )
    except ValueError as err:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Telegram validation failed: {err}",
        ) from err

    telegram_id = int(validated_data["id"])
    first_name = validated_data.get("first_name") or ""
    last_name = validated_data.get("last_name") or ""
    display_name = f"{first_name} {last_name}".strip() or None
    username = validated_data.get("username")
    photo_url = validated_data.get("photo_url")

    verify_telegram_user_allowed(
        telegram_id=telegram_id,
        username=username,
        settings=settings,
    )

    user_agent = request.headers.get("user-agent")
    ip_address = request.client.host if request.client else None

    try:
        user, access_token, raw_refresh = await service.get_or_create_user(
            telegram_id=telegram_id,
            display_name=display_name,
            username=username,
            photo_url=photo_url,
            invite_token=payload.invite_token,
            user_agent=user_agent,
            ip_address=ip_address,
        )
    except ValueError as err:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(err),
        ) from err

    _set_auth_cookies(
        response=response,
        access_token=access_token,
        refresh_token=raw_refresh,
        refresh_days=settings.refresh_token_expire_days,
        secure=_is_cookie_secure(request),
    )

    return TokenResponse(
        access_token=access_token,
        refresh_token=_refresh_token_for_body(raw_refresh, x_client_type),
        user=UserResponse.model_validate(user),
    )


@router.post("/telegram/webapp", response_model=TokenResponse)
async def login_telegram_webapp(
    payload: TelegramWebAppAuthRequest,
    request: Request,
    response: Response,
    service: Annotated[AuthService, Depends(get_auth_service)],
    settings: Annotated[Settings, Depends(get_settings)],
    x_client_type: Annotated[str | None, Header(alias="X-Client-Type")] = None,
) -> TokenResponse:
    try:
        user_data = validate_telegram_webapp_init_data(
            payload.init_data, bot_token=settings.telegram_bot_token
        )
    except ValueError as err:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Telegram Mini App validation failed: {err}",
        ) from err

    telegram_id = int(user_data["id"])
    first_name = user_data.get("first_name") or ""
    last_name = user_data.get("last_name") or ""
    display_name = f"{first_name} {last_name}".strip() or None
    username = user_data.get("username")
    photo_url = user_data.get("photo_url")

    verify_telegram_user_allowed(
        telegram_id=telegram_id,
        username=username,
        settings=settings,
    )

    user_agent = request.headers.get("user-agent")
    ip_address = request.client.host if request.client else None

    try:
        user, access_token, raw_refresh = await service.get_or_create_user(
            telegram_id=telegram_id,
            display_name=display_name,
            username=username,
            photo_url=photo_url,
            invite_token=payload.invite_token,
            user_agent=user_agent,
            ip_address=ip_address,
        )
    except ValueError as err:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(err),
        ) from err

    _set_auth_cookies(
        response=response,
        access_token=access_token,
        refresh_token=raw_refresh,
        refresh_days=settings.refresh_token_expire_days,
        secure=_is_cookie_secure(request),
    )

    return TokenResponse(
        access_token=access_token,
        refresh_token=_refresh_token_for_body(raw_refresh, x_client_type),
        user=UserResponse.model_validate(user),
    )


@router.post("/dev-login", response_model=TokenResponse)
async def login_dev(
    request: Request,
    response: Response,
    service: Annotated[AuthService, Depends(get_auth_service)],
    settings: Annotated[Settings, Depends(get_settings)],
    payload: DevLoginRequest | None = None,
    x_client_type: Annotated[str | None, Header(alias="X-Client-Type")] = None,
) -> TokenResponse:
    """Local development login that never requires Telegram credentials."""
    if not settings.dev_login_enabled or settings.environment.strip().lower() in (
        "production",
        "prod",
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Dev login is disabled",
        )

    invite_token = payload.invite_token if payload else None
    custom_telegram_id = payload.telegram_id if payload else None
    admin_ids = {
        int(x) for x in (settings.admin_telegram_ids or "").split() if x.isdigit()
    }
    if custom_telegram_id is not None and custom_telegram_id in admin_ids:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Dev login with bootstrap admin telegram_id is forbidden",
        )
    telegram_id = custom_telegram_id or settings.dev_login_telegram_id
    display_name = (
        f"Тестовый пользователь {telegram_id}"
        if custom_telegram_id is not None
        else "Тестовый пользователь"
    )
    user, access_token, raw_refresh = await service.get_or_create_user(
        telegram_id=telegram_id,
        display_name=display_name,
        username="dev_login",
        invite_token=invite_token,
        user_agent=request.headers.get("user-agent"),
        ip_address=request.client.host if request.client else None,
    )
    _set_auth_cookies(
        response=response,
        access_token=access_token,
        refresh_token=raw_refresh,
        refresh_days=settings.refresh_token_expire_days,
        secure=_is_cookie_secure(request),
    )
    return TokenResponse(
        access_token=access_token,
        refresh_token=_refresh_token_for_body(raw_refresh, x_client_type),
        user=UserResponse.model_validate(user),
    )


@router.post("/refresh", response_model=TokenResponse)
async def refresh_tokens(
    request: Request,
    response: Response,
    service: Annotated[AuthService, Depends(get_auth_service)],
    settings: Annotated[Settings, Depends(get_settings)],
    refresh_token_cookie: Annotated[str | None, Cookie(alias="refresh_token")] = None,
    x_refresh_token: Annotated[str | None, Header(alias="x-refresh-token")] = None,
    x_client_type: Annotated[str | None, Header(alias="X-Client-Type")] = None,
) -> TokenResponse:
    raw_refresh = refresh_token_cookie or x_refresh_token
    if not raw_refresh:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token required",
        )

    user_agent = request.headers.get("user-agent")
    ip_address = request.client.host if request.client else None

    try:
        user, new_access, new_refresh = await service.rotate_refresh_token(
            raw_refresh_token=raw_refresh,
            user_agent=user_agent,
            ip_address=ip_address,
        )
    except PermissionError as err:
        _clear_auth_cookies(response, secure=_is_cookie_secure(request))
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(err),
        ) from err

    _set_auth_cookies(
        response=response,
        access_token=new_access,
        refresh_token=new_refresh,
        refresh_days=settings.refresh_token_expire_days,
        secure=_is_cookie_secure(request),
    )

    return TokenResponse(
        access_token=new_access,
        refresh_token=_refresh_token_for_body(new_refresh, x_client_type),
        user=UserResponse.model_validate(user),
    )


@router.post("/logout")
async def logout(
    request: Request,
    response: Response,
    current_user: Annotated[User, Depends(get_current_user)],
    service: Annotated[AuthService, Depends(get_auth_service)],
    settings: Annotated[Settings, Depends(get_settings)],
    refresh_token_cookie: Annotated[str | None, Cookie(alias="refresh_token")] = None,
    x_refresh_token: Annotated[str | None, Header(alias="x-refresh-token")] = None,
) -> dict[str, str]:
    raw_refresh = refresh_token_cookie or x_refresh_token
    await service.logout_user(current_user, raw_refresh_token=raw_refresh)
    _clear_auth_cookies(response, secure=_is_cookie_secure(request))
    return {"status": "logged_out"}


@router.get("/me", response_model=UserResponse)
async def get_me(
    current_user: Annotated[User, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> UserResponse:
    stmt = (
        select(User).options(selectinload(User.group)).where(User.id == current_user.id)
    )
    user = (await session.execute(stmt)).scalar_one()
    response = UserResponse.model_validate(user)
    response.group_name = user.group.name if user.group else None
    response.group_require_homework_moderation = (
        user.group.require_homework_moderation if user.group else None
    )
    return response


@router.get("/users", response_model=list[UserResponse])
async def list_users(
    current_user: RequireElder,
    service: Annotated[AuthService, Depends(get_auth_service)],
) -> list[UserResponse]:
    """List group members for an elder, or every user for an admin."""
    users = await service.list_group_users(current_user)
    return [UserResponse.model_validate(user) for user in users]


@router.patch("/users/{user_id}/role", response_model=UserResponse)
async def update_user_role(
    user_id: uuid.UUID,
    payload: UserRoleUpdateRequest,
    current_user: RequireElder,
    service: Annotated[AuthService, Depends(get_auth_service)],
) -> UserResponse:
    """Assign the elder, helper or student role inside the actor's own group."""
    try:
        user = await service.set_user_role(current_user, user_id, payload.role)
    except LookupError as err:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=str(err)
        ) from err
    except PermissionError as err:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail=str(err)
        ) from err
    except ValueError as err:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=str(err)
        ) from err
    return UserResponse.model_validate(user)


@router.post("/admin/retention/cleanup")
async def run_retention_cleanup(
    current_user: RequireAdmin,
    session: Annotated[AsyncSession, Depends(get_session)],
    audit_retention_days: int = 180,
) -> dict[str, int]:
    """Run retention cleanup job to purge expired data and archive old logs."""
    service = RetentionService(session=session)
    return await service.run_cleanup(audit_retention_days=audit_retention_days)


@router.post("/groups", response_model=GroupResponse)
async def create_group_self_service(
    payload: GroupCreateRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    service: Annotated[AuthService, Depends(get_auth_service)],
) -> GroupResponse:
    try:
        group = await service.create_group_self_service(
            creator=current_user,
            name=payload.name,
            faculty=payload.faculty,
            university=payload.university,
        )
    except ValueError as err:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(err),
        ) from err

    return GroupResponse.model_validate(group)


@router.get("/groups/{group_id}", response_model=GroupResponse)
async def get_group_details(
    group_id: uuid.UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    service: Annotated[AuthService, Depends(get_auth_service)],
) -> GroupResponse:
    """Get group information and settings."""
    try:
        group = await service.get_group(actor=current_user, group_id=group_id)
    except PermissionError as err:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail=str(err)
        ) from err
    except LookupError as err:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=str(err)
        ) from err
    return GroupResponse.model_validate(group)


@router.patch("/groups/{group_id}/settings", response_model=GroupResponse)
async def update_group_settings(
    group_id: uuid.UUID,
    payload: GroupSettingsUpdateRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    service: Annotated[AuthService, Depends(get_auth_service)],
) -> GroupResponse:
    """Update group settings (moderation requirements, etc.)."""
    try:
        group = await service.update_group_settings(
            actor=current_user,
            group_id=group_id,
            require_homework_moderation=payload.require_homework_moderation,
        )
    except PermissionError as err:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail=str(err)
        ) from err
    except LookupError as err:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=str(err)
        ) from err
    return GroupResponse.model_validate(group)


@router.post("/groups/leave", response_model=UserResponse)
async def leave_group(
    current_user: Annotated[User, Depends(get_current_user)],
    service: Annotated[AuthService, Depends(get_auth_service)],
) -> UserResponse:
    """Leave current group.

    If elder, requires transferring role first or being sole member.
    """
    try:
        user = await service.leave_group(current_user)
    except ValueError as err:
        raise HTTPException(status_code=400, detail=str(err)) from err
    resp = UserResponse.model_validate(user)
    resp.group_name = None
    return resp


@router.get("/admin/groups", response_model=list[GroupAdminSummaryResponse])
async def list_admin_groups(
    current_user: RequireAdmin,
    service: Annotated[AuthService, Depends(get_auth_service)],
) -> list[GroupAdminSummaryResponse]:
    """List all groups with summary for superadmin."""
    return await service.list_all_groups_summary(actor=current_user)


@router.patch("/admin/groups/{group_id}/elder", response_model=UserResponse)
async def set_group_elder(
    group_id: uuid.UUID,
    payload: GroupElderUpdateRequest,
    current_user: RequireAdmin,
    service: Annotated[AuthService, Depends(get_auth_service)],
) -> UserResponse:
    """Directly assign or replace the elder of a group (admin only)."""
    try:
        user = await service.set_group_elder(
            actor=current_user, group_id=group_id, user_id=payload.user_id
        )
    except LookupError as err:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=str(err)
        ) from err
    return UserResponse.model_validate(user)


@router.delete("/admin/groups/{group_id}")
async def soft_delete_group(
    group_id: uuid.UUID,
    current_user: RequireAdmin,
    service: Annotated[AuthService, Depends(get_auth_service)],
) -> dict[str, str]:
    """Soft delete a group while keeping its historical records."""
    try:
        await service.soft_delete_group(actor=current_user, group_id=group_id)
    except LookupError as err:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=str(err)
        ) from err
    return {"status": "deleted"}


@router.get("/groups/{group_id}/elders", response_model=list[UserResponse])
async def list_group_elders(
    group_id: uuid.UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    service: Annotated[AuthService, Depends(get_auth_service)],
) -> list[UserResponse]:
    """List the elders of a group (members and admins only)."""
    try:
        users = await service.list_group_elders(actor=current_user, group_id=group_id)
    except PermissionError as err:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail=str(err)
        ) from err
    except LookupError as err:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=str(err)
        ) from err
    return [UserResponse.model_validate(u) for u in users]


@router.post("/groups/{group_id}/elders", response_model=GroupElderResponse)
async def add_group_elder(
    group_id: uuid.UUID,
    payload: GroupElderUpdateRequest,
    current_user: RequireAdmin,
    service: Annotated[AuthService, Depends(get_auth_service)],
) -> GroupElderResponse:
    """Link an existing user as an elder of another group (admin only)."""
    try:
        link = await service.add_group_elder(
            actor=current_user, group_id=group_id, user_id=payload.user_id
        )
    except LookupError as err:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=str(err)
        ) from err
    return GroupElderResponse.model_validate(link)


@router.delete("/groups/{group_id}/elders/{user_id}")
async def remove_group_elder(
    group_id: uuid.UUID,
    user_id: uuid.UUID,
    current_user: RequireAdmin,
    service: Annotated[AuthService, Depends(get_auth_service)],
) -> dict[str, str]:
    """Remove a cross-group elder link (admin only)."""
    await service.remove_group_elder(
        actor=current_user, group_id=group_id, user_id=user_id
    )
    return {"status": "removed"}


@router.get("/groups/{group_id}/helpers", response_model=list[UserResponse])
async def list_group_helpers(
    group_id: uuid.UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    service: Annotated[AuthService, Depends(get_auth_service)],
) -> list[UserResponse]:
    """List helpers for a group (members, the group elder and admins only)."""
    try:
        users = await service.list_group_helpers(actor=current_user, group_id=group_id)
    except PermissionError as err:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail=str(err)
        ) from err
    return [UserResponse.model_validate(u) for u in users]


@router.post("/groups/{group_id}/helpers", response_model=GroupHelperResponse)
async def add_group_helper(
    group_id: uuid.UUID,
    payload: GroupHelperAddRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    service: Annotated[AuthService, Depends(get_auth_service)],
) -> GroupHelperResponse:
    """Add a helper to a group (group elder or admin only)."""
    try:
        link = await service.add_group_helper(
            actor=current_user, group_id=group_id, user_id=payload.user_id
        )
    except PermissionError as err:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail=str(err)
        ) from err
    except LookupError as err:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=str(err)
        ) from err
    except ValueError as err:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=str(err)
        ) from err
    return GroupHelperResponse.model_validate(link)


@router.delete("/groups/{group_id}/helpers/{user_id}")
async def remove_group_helper(
    group_id: uuid.UUID,
    user_id: uuid.UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    service: Annotated[AuthService, Depends(get_auth_service)],
) -> dict[str, str]:
    """Remove a helper from a group (group elder or admin only)."""
    try:
        await service.remove_group_helper(
            actor=current_user, group_id=group_id, user_id=user_id
        )
    except PermissionError as err:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail=str(err)
        ) from err
    return {"status": "removed"}


@router.get("/users/me/helper-groups", response_model=list[GroupResponse])
async def list_my_helper_groups(
    current_user: Annotated[User, Depends(get_current_user)],
    service: Annotated[AuthService, Depends(get_auth_service)],
) -> list[GroupResponse]:
    """List groups where current user is connected as helper."""
    groups = await service.list_user_helper_groups(user=current_user)
    return [GroupResponse.model_validate(g) for g in groups]


@router.post("/invites/elder", response_model=InviteResponse)
async def create_elder_invite(
    payload: ElderInviteCreateRequest,
    current_user: RequireAdmin,
    service: Annotated[AuthService, Depends(get_auth_service)],
) -> InviteResponse:
    invite, raw_token = await service.create_invite(
        creator=current_user,
        role=RoleEnum.ELDER.value,
        group_name=payload.group_name,
        is_single_use=True,
    )
    invite_url = f"/invite/{raw_token}"
    resp = InviteResponse.model_validate(invite)
    resp.invite_url = invite_url
    resp.token = raw_token
    return resp


@router.post("/invites/student", response_model=InviteResponse)
async def create_student_invite(
    payload: StudentInviteCreateRequest,
    current_user: RequireElder,
    service: Annotated[AuthService, Depends(get_auth_service)],
) -> InviteResponse:
    group_id = _resolve_invite_group_id(current_user, payload.group_id)

    invite, raw_token = await service.create_invite(
        creator=current_user,
        role=RoleEnum.STUDENT.value,
        group_id=group_id,
        subgroup_number=payload.subgroup_number,
        is_single_use=False,
    )
    invite_url = f"/invite/{raw_token}"
    resp = InviteResponse.model_validate(invite)
    resp.invite_url = invite_url
    resp.token = raw_token
    return resp


@router.post("/invites/role", response_model=InviteResponse)
async def create_role_invite(
    payload: RoleInviteCreateRequest,
    current_user: RequireElder,
    service: Annotated[AuthService, Depends(get_auth_service)],
) -> InviteResponse:
    group_id = _resolve_invite_group_id(current_user, payload.group_id)

    invite, raw_token = await service.create_invite(
        creator=current_user,
        role=payload.role,
        group_id=group_id,
        is_single_use=False,
    )
    invite_url = f"/invite/{raw_token}"
    resp = InviteResponse.model_validate(invite)
    resp.invite_url = invite_url
    resp.token = raw_token
    return resp


@router.post("/invites/preview", response_model=InvitePreviewResponse)
async def preview_invite(
    payload: InvitePreviewRequest,
    service: Annotated[AuthService, Depends(get_auth_service)],
) -> InvitePreviewResponse:
    """Describe an invite before joining; never consumes it."""
    try:
        invite, group_name, elder_name = await service.preview_invite(payload.token)
    except ValueError as err:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(err),
        ) from err
    return InvitePreviewResponse(
        group_id=invite.group_id,
        group_name=group_name,
        subgroup_number=invite.subgroup_number,
        role=invite.role,
        expires_at=invite.expires_at,
        elder_name=elder_name,
    )


@router.post("/invites/join", response_model=UserResponse)
async def join_group_by_invite(
    payload: JoinGroupRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    service: Annotated[AuthService, Depends(get_auth_service)],
) -> UserResponse:
    """Join a group using an invite token for an authenticated user."""
    try:
        user = await service.apply_invite_to_user(current_user, payload.token)
    except ValueError as err:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(err),
        ) from err

    stmt = select(User).options(selectinload(User.group)).where(User.id == user.id)
    user_with_group = (await service.session.execute(stmt)).scalar_one()
    resp = UserResponse.model_validate(user_with_group)
    resp.group_name = user_with_group.group.name if user_with_group.group else None
    return resp


@router.get("/invites", response_model=list[InviteResponse])
async def list_invites(
    current_user: RequireElder,
    service: Annotated[AuthService, Depends(get_auth_service)],
) -> list[InviteResponse]:
    stmt = select(InviteToken)
    if current_user.role != RoleEnum.ADMIN.value:
        stmt = stmt.where(InviteToken.group_id == current_user.group_id)

    stmt = stmt.order_by(InviteToken.created_at.desc())
    result = await service.session.execute(stmt)
    invites = result.scalars().all()

    # The raw token is shown only once, right after creation: the database keeps
    # a hash, so listing invites must never hand out anything that can be joined.
    return [InviteResponse.model_validate(inv) for inv in invites]


@router.delete("/invites/{invite_id}")
async def revoke_invite(
    invite_id: uuid.UUID,
    current_user: RequireElder,
    service: Annotated[AuthService, Depends(get_auth_service)],
) -> dict[str, str]:
    try:
        await service.revoke_invite(user=current_user, invite_id=invite_id)
    except ValueError as err:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(err),
        ) from err
    except PermissionError as err:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=str(err),
        ) from err

    return {"status": "revoked"}


@router.post("/telegram/bot", response_model=BotUserResponse)
async def get_telegram_bot_user(
    payload: TelegramBotAuthRequest,
    session: Annotated[AsyncSession, Depends(get_session)],
    _: Annotated[None, Depends(verify_internal_api_secret)],
) -> BotUserResponse:
    """Resolve user role and group affiliation for Telegram Bot requests."""
    stmt = select(User).where(User.telegram_id == payload.telegram_id)
    result = await session.execute(stmt)
    user = result.scalar_one_or_none()

    if user is None:
        return BotUserResponse(
            telegram_id=payload.telegram_id,
            role="guest",
            group_id=None,
            subgroup=None,
        )

    return BotUserResponse(
        telegram_id=user.telegram_id,
        role=user.role,
        group_id=str(user.group_id) if user.group_id else None,
        subgroup=user.subgroup_number,
    )
