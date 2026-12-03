"""Schedule read endpoints fall back to the caller's own group when unscoped."""

import uuid

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth.models import Group, RoleEnum, User
from backend.auth.security import create_access_token
from backend.config import Settings
from backend.schedule.db_models import SchedulePair


def _pair(group_id: uuid.UUID, subject: str) -> SchedulePair:
    return SchedulePair(
        group_id=group_id,
        day_of_week="Понедельник",
        pair_number=1,
        start_time="08:00",
        end_time="09:35",
        week_parity="both",
        subject=subject,
        lesson_type="practice",
        notes=[],
    )


async def _group(db_session: AsyncSession, name: str) -> Group:
    group = Group(name=name, faculty="ФКН", university="ВГУ")
    db_session.add(group)
    await db_session.flush()
    return group


async def _headers(
    db_session: AsyncSession,
    settings: Settings,
    *,
    telegram_id: int,
    group_id: uuid.UUID | None,
) -> dict[str, str]:
    user = User(
        telegram_id=telegram_id,
        role=RoleEnum.STUDENT.value,
        token_version=1,
        group_id=group_id,
    )
    db_session.add(user)
    await db_session.flush()
    token = create_access_token(
        subject=str(user.id),
        role=user.role,
        token_version=user.token_version,
        secret_key=settings.jwt_secret_key,
        algorithm=settings.jwt_algorithm,
    )
    return {"Authorization": f"Bearer {token}"}


async def test_week_without_scope_uses_caller_group(
    client: AsyncClient,
    db_session: AsyncSession,
    test_settings: Settings,
) -> None:
    """A signed-in student gets their own week in one request, with no group_id."""
    own = await _group(db_session, "ИБ 21")
    other = await _group(db_session, "ИБ 22")
    db_session.add_all([_pair(own.id, "Своя пара"), _pair(other.id, "Чужая пара")])
    await db_session.flush()

    response = await client.get(
        "/schedule/week",
        headers=await _headers(
            db_session, test_settings, telegram_id=7001, group_id=own.id
        ),
    )

    assert response.status_code == 200, response.text
    assert [pair["subject"] for pair in response.json()] == ["Своя пара"]


async def test_day_without_scope_uses_caller_group(
    client: AsyncClient,
    db_session: AsyncSession,
    test_settings: Settings,
) -> None:
    """The single-day endpoint supports the same token-scoped fallback."""
    own = await _group(db_session, "ИБ 31")
    other = await _group(db_session, "ИБ 32")
    db_session.add_all([_pair(own.id, "Своя пара"), _pair(other.id, "Чужая пара")])
    await db_session.flush()

    response = await client.get(
        "/schedule/day",
        params={"day": "Понедельник"},
        headers=await _headers(
            db_session, test_settings, telegram_id=7002, group_id=own.id
        ),
    )

    assert response.status_code == 200, response.text
    assert [pair["subject"] for pair in response.json()] == ["Своя пара"]


async def test_anonymous_request_still_requires_scope(client: AsyncClient) -> None:
    """Bot and other anonymous callers keep the explicit group requirement."""
    response = await client.get("/schedule/week")

    assert response.status_code == 400


async def test_signed_in_user_without_group_gets_empty_week(
    client: AsyncClient,
    db_session: AsyncSession,
    test_settings: Settings,
) -> None:
    """Onboarding users have no group yet; the dashboard must not fail."""
    response = await client.get(
        "/schedule/week",
        headers=await _headers(
            db_session, test_settings, telegram_id=7003, group_id=None
        ),
    )

    assert response.status_code == 200, response.text
    assert response.json() == []


async def test_broken_token_is_rejected_instead_of_ignored(
    client: AsyncClient,
) -> None:
    """A stale token must trigger the client's refresh path, not an empty week."""
    response = await client.get(
        "/schedule/week",
        headers={"Authorization": "Bearer not-a-real-token"},
    )

    assert response.status_code == 401


async def test_explicit_group_wins_over_token(
    client: AsyncClient,
    db_session: AsyncSession,
    test_settings: Settings,
) -> None:
    """An explicit group_id keeps the endpoint public and group-addressed."""
    own = await _group(db_session, "ИБ 41")
    other = await _group(db_session, "ИБ 42")
    db_session.add_all([_pair(own.id, "Своя пара"), _pair(other.id, "Чужая пара")])
    await db_session.flush()

    response = await client.get(
        "/schedule/week",
        params={"group_id": str(other.id)},
        headers=await _headers(
            db_session, test_settings, telegram_id=7004, group_id=own.id
        ),
    )

    assert response.status_code == 200, response.text
    assert [pair["subject"] for pair in response.json()] == ["Чужая пара"]
