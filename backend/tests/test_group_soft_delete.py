"""Test soft-delete functionality for groups."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth.models import Group, RoleEnum, User
from backend.auth.service import AuthService
from backend.homework.models import Homework
from backend.schedule.db_models import SchedulePair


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
    db_session.add_all([pair, hw])
    await db_session.commit()

    # Soft delete the group
    await service.soft_delete_group(actor=admin, group_id=group.id)

    # 1. Group is marked deleted
    await db_session.refresh(group)
    assert group.deleted_at is not None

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
    active_groups = await service.list_all_groups()
    assert group.id not in [g.id for g in active_groups]
