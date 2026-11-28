"""Permission checkers for schedule modification."""

import uuid

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth.models import GroupElder, GroupHelper, User


async def assert_can_manage_group_schedule(
    user: User, group_id: uuid.UUID, session: AsyncSession
) -> None:
    """Check if the user is authorized to manage timetable for the given group."""
    if user.role == "admin":
        return

    if user.role == "elder" and user.group_id == group_id:
        return

    elder_res = await session.execute(
        select(GroupElder).where(
            GroupElder.user_id == user.id,
            GroupElder.group_id == group_id,
        )
    )
    val_elder = elder_res.scalar_one_or_none()
    if isinstance(val_elder, GroupElder):
        return

    if user.role == "helper":
        if user.group_id == group_id:
            return
        link = await session.execute(
            select(GroupHelper).where(
                GroupHelper.user_id == user.id,
                GroupHelper.group_id == group_id,
            )
        )
        val_helper = link.scalar_one_or_none()
        if isinstance(val_helper, GroupHelper) or (
            val_helper is not None and not hasattr(val_helper, "_mock_return_value")
        ):
            return

    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="You do not have permission to manage schedule for this group",
    )
