"""Tests for the ADMIN_TELEGRAM_IDS lifecycle and admin-only elder assignment."""

import uuid

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth.models import Group, RoleEnum, User
from backend.auth.service import AuthService
from backend.config import Settings
from test_auth_api import _create_elder_with_group, make_widget_auth_data


async def _login(
    client: AsyncClient, settings: Settings, telegram_id: int
) -> dict[str, object]:
    response = await client.post(
        "/auth/telegram/widget",
        json=make_widget_auth_data(
            telegram_id=telegram_id, bot_token=settings.telegram_bot_token
        ),
    )
    assert response.status_code == 200, response.text
    payload: dict[str, object] = response.json()
    return payload


async def test_removed_admin_id_is_demoted_on_next_login(
    client: AsyncClient, test_settings: Settings
) -> None:
    test_settings.admin_telegram_ids = "9320"
    first = await _login(client, test_settings, 9320)
    assert first["user"]["role"] == "admin"  # type: ignore[index]

    test_settings.admin_telegram_ids = None
    second = await _login(client, test_settings, 9320)
    assert second["user"]["role"] == "student"  # type: ignore[index]


async def test_demoted_admin_token_is_invalidated(
    client: AsyncClient, test_settings: Settings
) -> None:
    test_settings.admin_telegram_ids = "9321"
    first = await _login(client, test_settings, 9321)
    old_access = first["access_token"]

    test_settings.admin_telegram_ids = None
    await _login(client, test_settings, 9321)

    me = await client.get("/auth/me", headers={"Authorization": f"Bearer {old_access}"})
    assert me.status_code == 401


async def test_manually_assigned_admin_is_not_demoted(
    client: AsyncClient, test_settings: Settings, db_session: AsyncSession
) -> None:
    db_session.add(User(telegram_id=9322, role=RoleEnum.ADMIN.value))
    await db_session.commit()

    test_settings.admin_telegram_ids = None
    login = await _login(client, test_settings, 9322)

    assert login["user"]["role"] == "admin"  # type: ignore[index]


async def test_set_group_elder_rejects_admin_target(db_session: AsyncSession) -> None:
    service = AuthService(session=db_session, jwt_secret_key="mock_key")
    actor = User(telegram_id=9331, role=RoleEnum.ADMIN.value)
    target = User(telegram_id=9332, role=RoleEnum.ADMIN.value)
    group = Group(name=f"ADMGUARD-{uuid.uuid4().hex[:6]}")
    db_session.add_all([actor, target, group])
    await db_session.commit()

    with pytest.raises(PermissionError):
        await service.set_group_elder(actor=actor, group_id=group.id, user_id=target.id)

    await db_session.refresh(target)
    assert target.role == RoleEnum.ADMIN.value
    assert target.group_id is None


async def test_admin_can_assign_and_remove_cross_group_elder(
    client: AsyncClient, test_settings: Settings, db_session: AsyncSession
) -> None:
    test_settings.admin_telegram_ids = "9340"
    admin_login = await _login(client, test_settings, 9340)
    admin_headers = {
        "Authorization": f"Bearer {admin_login['access_token']}",
    }

    elder_access = await _create_elder_with_group(client, test_settings, 9341, "ELD-A")
    elder_headers = {"Authorization": f"Bearer {elder_access}"}
    me = await client.get("/auth/me", headers=elder_headers)
    elder_id = me.json()["id"]

    group_b = Group(name=f"ELD-B-{uuid.uuid4().hex[:6]}")
    db_session.add(group_b)
    await db_session.commit()

    added = await client.post(
        f"/auth/groups/{group_b.id}/elders",
        json={"user_id": elder_id},
        headers=admin_headers,
    )
    assert added.status_code == 200, added.text

    listed = await client.get(
        f"/auth/groups/{group_b.id}/elders", headers=admin_headers
    )
    assert listed.status_code == 200
    assert elder_id in [user["id"] for user in listed.json()]

    # The linked elder may now manage the foreign group's schedule.
    pair = await client.post(
        "/schedule/pairs",
        json={
            "group_id": str(group_b.id),
            "day_of_week": "Понедельник",
            "pair_number": 3,
            "start_time": "12:00",
            "end_time": "13:30",
            "subject": "Чужая группа",
        },
        headers=elder_headers,
    )
    assert pair.status_code == 201, pair.text

    removed = await client.delete(
        f"/auth/groups/{group_b.id}/elders/{elder_id}", headers=admin_headers
    )
    assert removed.status_code == 200

    listed_after = await client.get(
        f"/auth/groups/{group_b.id}/elders", headers=admin_headers
    )
    assert elder_id not in [user["id"] for user in listed_after.json()]
