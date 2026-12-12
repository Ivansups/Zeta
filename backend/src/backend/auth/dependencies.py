import hmac
import re
import uuid
from collections.abc import Callable
from typing import Annotated

from fastapi import Cookie, Depends, Header, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth.models import RoleEnum, User
from backend.auth.security import decode_access_token
from backend.auth.service import AuthService
from backend.config import Settings
from backend.db.session import get_session


def get_settings() -> Settings:
    return Settings()


def verify_internal_api_secret(
    settings: Annotated[Settings, Depends(get_settings)],
    x_internal_secret: Annotated[str | None, Header(alias="X-Internal-Secret")] = None,
) -> None:
    """Verify internal secret header for trusted bot-to-backend communication.

    Uses constant-time comparison (hmac.compare_digest) to prevent timing attacks.
    """
    if not settings.internal_api_secret:
        return
    if not x_internal_secret or not hmac.compare_digest(
        x_internal_secret, settings.internal_api_secret
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: invalid or missing X-Internal-Secret",
        )


def verify_telegram_user_allowed(
    telegram_id: int,
    username: str | None,
    settings: Settings,
) -> None:
    """Check if telegram user is in allowed list when closed beta is active."""
    if (
        not settings.allowed_telegram_users
        or not settings.allowed_telegram_users.strip()
    ):
        return

    allowed_tokens = {
        token.strip().lstrip("@").lower()
        for token in re.split(r"[\s,;]+", settings.allowed_telegram_users)
        if token.strip()
    }

    user_id_str = str(telegram_id)
    uname_str = (username or "").lstrip("@").lower()

    if user_id_str not in allowed_tokens and uname_str not in allowed_tokens:
        msg = (
            "Регистрация и вход временно доступны только "
            "участникам закрытого тестирования Zeta."
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=msg,
        )


def get_auth_service(
    session: Annotated[AsyncSession, Depends(get_session)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> AuthService:
    return AuthService(
        session=session,
        jwt_secret_key=settings.jwt_secret_key,
        jwt_algorithm=settings.jwt_algorithm,
        access_token_expire_minutes=settings.access_token_expire_minutes,
        refresh_token_expire_days=settings.refresh_token_expire_days,
        invite_ttl_days=settings.invite_ttl_days,
        admin_telegram_ids=settings.admin_telegram_ids,
    )


async def _resolve_user(
    *,
    session: AsyncSession,
    settings: Settings,
    authorization: str | None,
    access_token_cookie: str | None,
) -> User:
    """Resolve the caller from an access token, raising 401 on any failure."""
    token: str | None = None
    if authorization and authorization.startswith("Bearer "):
        token = authorization.removeprefix("Bearer ").strip()
    elif access_token_cookie:
        token = access_token_cookie

    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication token required",
            headers={"WWW-Authenticate": "Bearer"},
        )

    try:
        payload = decode_access_token(
            token=token,
            secret_key=settings.jwt_secret_key,
            algorithms=[settings.jwt_algorithm],
        )
    except ValueError as err:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=str(err),
            headers={"WWW-Authenticate": "Bearer"},
        ) from err

    user_id_str = payload.get("sub")
    token_version = payload.get("tv")

    if not user_id_str or token_version is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Malformed token claims",
        )

    try:
        user_uuid = uuid.UUID(user_id_str)
    except ValueError as err:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid user ID in token",
        ) from err

    stmt = select(User).where(User.id == user_uuid)
    result = await session.execute(stmt)
    user = result.scalar_one_or_none()

    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found",
        )

    if user.token_version != token_version:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Token session has been invalidated",
        )

    return user


async def get_current_user(
    session: Annotated[AsyncSession, Depends(get_session)],
    settings: Annotated[Settings, Depends(get_settings)],
    authorization: Annotated[str | None, Header()] = None,
    access_token_cookie: Annotated[str | None, Cookie(alias="access_token")] = None,
) -> User:
    return await _resolve_user(
        session=session,
        settings=settings,
        authorization=authorization,
        access_token_cookie=access_token_cookie,
    )


async def get_optional_user(
    session: Annotated[AsyncSession, Depends(get_session)],
    settings: Annotated[Settings, Depends(get_settings)],
    authorization: Annotated[str | None, Header()] = None,
    access_token_cookie: Annotated[str | None, Cookie(alias="access_token")] = None,
) -> User | None:
    """Return the caller when a token is valid, or None when none was sent.

    A token that is present but broken still raises 401: the client refreshes
    the session on 401, and silently treating it as anonymous would strand the
    dashboard on an empty page.
    """
    if not authorization and not access_token_cookie:
        return None
    return await _resolve_user(
        session=session,
        settings=settings,
        authorization=authorization,
        access_token_cookie=access_token_cookie,
    )


def require_roles(*allowed_roles: str) -> Callable[[User], User]:
    def role_checker(current_user: Annotated[User, Depends(get_current_user)]) -> User:
        if current_user.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Access forbidden: requires one of {allowed_roles}",
            )
        return current_user

    return role_checker


RequireAdmin = Annotated[User, Depends(require_roles(RoleEnum.ADMIN.value))]
RequireElder = Annotated[
    User, Depends(require_roles(RoleEnum.ADMIN.value, RoleEnum.ELDER.value))
]
RequireHelper = Annotated[
    User,
    Depends(
        require_roles(RoleEnum.ADMIN.value, RoleEnum.ELDER.value, RoleEnum.HELPER.value)
    ),
]
RequireCurator = Annotated[
    User,
    Depends(
        require_roles(
            RoleEnum.ADMIN.value,
            RoleEnum.ELDER.value,
            RoleEnum.HELPER.value,
            RoleEnum.CURATOR.value,
        )
    ),
]
