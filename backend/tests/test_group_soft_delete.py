"""Test soft-delete functionality for groups."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth.models import Group, RoleEnum, User
from backend.auth.service import AuthService
from backend.config import Settings
from backend.homework.models import Homework
from backend.schedule.db_models import SchedulePair
from backend.schedule.service import ScheduleStorageService
from test_auth_api import make_widget_auth_data


@pytest.mark.asyncio
async def test_group_soft_delete_preserves_records_and_hides_group(
    db_session: AsyncSession,
) -> None:
    service = AuthService(session=db_session, jwt_secret_key="mock_key")

    # Create admin
    admin = User(
        telegram_id=990011,
        role=RoleEnum.ADMIN.value,
    )
    db_session.add(admin)
    await db_session.flush()

    # Create group
    group = Group(
        name=f"SOFT-{uuid.uuid4().hex[:6]}",
        university="МГТУ",
    )
    db_session.add(group)
    await db_session.flush()

    # Add schedule pair and homework
    pair = SchedulePair(
        group_id=group.id,
        day_of_week="Понедельник",
        pair_number=1,
        start_time="09:30",
        end_time="11:00",
        subject="Базы данных",
    )
    hw = Homework(
        group_id=group.id,
        title="ДЗ",
        description="Сдать отчет",
        deadline=datetime.now(UTC) + timedelta(days=2),
    )
    student = User(
        telegram_id=990012,
        role=RoleEnum.STUDENT.value,
        group_id=group.id,
        subgroup_number=1,
    )
    db_session.add_all([pair, hw, student])
    await db_session.commit()

    # Soft delete the group
    await service.soft_delete_group(actor=admin, group_id=group.id)

    # 1. Group is marked deleted
    await db_session.refresh(group)
    assert group.deleted_at is not None

    # 1a. Members are detached and can join another group afterwards
    await db_session.refresh(student)
    assert student.group_id is None
    assert student.subgroup_number is None
    assert student.role == RoleEnum.STUDENT.value

    # 2. Schedule and homework are NOT cascade deleted
    pair_check = (
        await db_session.execute(select(SchedulePair).where(SchedulePair.id == pair.id))
    ).scalar_one_or_none()
    assert pair_check is not None

    hw_check = (
        await db_session.execute(select(Homework).where(Homework.id == hw.id))
    ).scalar_one_or_none()
    assert hw_check is not None

    # 3. Active groups list does not contain the soft-deleted group
    active = (
        await db_session.execute(select(Group).where(Group.deleted_at.is_(None)))
    ).scalars()
    assert group.id not in [g.id for g in active]


async def _admin_login(
    client: AsyncClient, settings: Settings, telegram_id: int
) -> dict[str, str]:
    settings.admin_telegram_ids = str(telegram_id)
    login = await client.post(
        "/auth/telegram/widget",
        json=make_widget_auth_data(
            telegram_id=telegram_id, bot_token=settings.telegram_bot_token
        ),
    )
    assert login.status_code == 200, login.text
    return {"Authorization": f"Bearer {login.json()['access_token']}"}


async def test_admin_soft_delete_group_via_api(
    client: AsyncClient, test_settings: Settings, db_session: AsyncSession
) -> None:
    admin_headers = await _admin_login(client, test_settings, 995001)
    group = Group(name=f"API-DEL-{uuid.uuid4().hex[:6]}", university="МГТУ")
    db_session.add(group)
    await db_session.commit()

    response = await client.delete(
        f"/auth/admin/groups/{group.id}", headers=admin_headers
    )

    assert response.status_code == 200
    listed = await client.get("/auth/admin/groups", headers=admin_headers)
    assert str(group.id) not in [item["id"] for item in listed.json()]


async def test_soft_deleted_group_name_can_be_reused(
    client: AsyncClient, test_settings: Settings, db_session: AsyncSession
) -> None:
    admin_headers = await _admin_login(client, test_settings, 995002)
    name = f"REUSE-{uuid.uuid4().hex[:6]}"
    group = Group(name=name)
    db_session.add(group)
    await db_session.commit()

    await client.delete(f"/auth/admin/groups/{group.id}", headers=admin_headers)

    login = await client.post(
        "/auth/telegram/widget",
        json=make_widget_auth_data(
            telegram_id=995003, bot_token=test_settings.telegram_bot_token
        ),
    )
    created = await client.post(
        "/auth/groups",
        json={"name": name},
        headers={"Authorization": f"Bearer {login.json()['access_token']}"},
    )

    assert created.status_code == 200, created.text
    assert created.json()["id"] != str(group.id)


async def test_import_rejects_soft_deleted_group_as_target(
    db_session: AsyncSession,
) -> None:
    """A soft-deleted group cannot receive an imported timetable."""
    service = AuthService(session=db_session, jwt_secret_key="mock_key")
    admin = User(telegram_id=995004, role=RoleEnum.ADMIN.value)
    group = Group(name=f"IMP-DEL-{uuid.uuid4().hex[:6]}")
    db_session.add_all([admin, group])
    await db_session.commit()

    await service.soft_delete_group(actor=admin, group_id=group.id)

    storage = ScheduleStorageService(session=db_session)
    with pytest.raises(LookupError):
        await storage.resolve_import_target(group.id, admin)
