"""Test multi-group elder (starosta) capabilities."""

import uuid

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth.models import Group, RoleEnum, User
from backend.auth.service import AuthService
from backend.homework.service import HomeworkService
from backend.schedule.permissions import assert_can_manage_group_schedule


@pytest.mark.asyncio
async def test_user_can_be_elder_of_multiple_groups(
    db_session: AsyncSession,
) -> None:
    auth_service = AuthService(session=db_session, jwt_secret_key="mock_key")
    hw_service = HomeworkService(session=db_session)

    admin = User(telegram_id=889901, role=RoleEnum.ADMIN.value)
    db_session.add(admin)
    await db_session.flush()

    group1 = Group(name=f"ELDER1-{uuid.uuid4().hex[:6]}")
    group2 = Group(name=f"ELDER2-{uuid.uuid4().hex[:6]}")
    db_session.add_all([group1, group2])
    await db_session.flush()

    # User is primary elder of group1
    elder_user = User(
        telegram_id=889902,
        role=RoleEnum.ELDER.value,
        group_id=group1.id,
    )
    db_session.add(elder_user)
    await db_session.commit()

    # Admin assigns elder_user as elder for group2 as well
    await auth_service.add_group_elder(admin, group2.id, elder_user.id)

    # Check that elder_user is elder for both groups
    assert await auth_service.is_elder_for_group(elder_user, group1.id) is True
    assert await auth_service.is_elder_for_group(elder_user, group2.id) is True

    # Check schedule permissions for group2
    await assert_can_manage_group_schedule(elder_user, group2.id, db_session)

    # Check homework privileged access for group2
    assert await hw_service._is_privileged_for_group(elder_user, group2.id) is True

    # Check listing elders
    group2_elders = await auth_service.list_group_elders(admin, group2.id)
    assert elder_user.id in [u.id for u in group2_elders]
