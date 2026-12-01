"""Permission checkers for schedule modification."""

import uuid

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth.models import GroupElder, GroupHelper, RoleEnum, User


async def can_manage_group_schedule(
    user: User, group_id: uuid.UUID, session: AsyncSession
) -> bool:
    """Tell whether the user may manage the timetable of the given group."""
    if user.role == RoleEnum.ADMIN.value:
        return True

    if user.role == RoleEnum.ELDER.value and user.group_id == group_id:
        return True

    elder_link = await session.execute(
        select(GroupElder).where(
            GroupElder.user_id == user.id,
            GroupElder.group_id == group_id,
        )
    )
    if elder_link.scalar_one_or_none() is not None:
        return True

    if user.role == RoleEnum.HELPER.value:
        if user.group_id == group_id:
            return True
        helper_link = await session.execute(
            select(GroupHelper).where(
                GroupHelper.user_id == user.id,
                GroupHelper.group_id == group_id,
            )
        )
        if helper_link.scalar_one_or_none() is not None:
            return True

    return False


async def assert_can_manage_group_schedule(
    user: User, group_id: uuid.UUID, session: AsyncSession
) -> None:
    """Check if the user is authorized to manage timetable for the given group."""
    if not await can_manage_group_schedule(user, group_id, session):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to manage schedule for this group",
        )
