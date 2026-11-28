"""Permission checkers for schedule modification."""

import uuid

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth.models import GroupHelper, User


async def assert_can_manage_group_schedule(
    user: User, group_id: uuid.UUID, session: AsyncSession
) -> None:
    """Check if the user is authorized to manage timetable for the given group."""
    if user.role == "admin":
        return

    if user.role == "elder" and user.group_id == group_id:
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
        if link.scalar_one_or_none() is not None:
            return

    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="You do not have permission to manage schedule for this group",
    )
