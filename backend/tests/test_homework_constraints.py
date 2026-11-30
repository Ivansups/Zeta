"""Database-level constraints tests for homeworks and homework drafts."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession


async def _insert_group_and_user(session: AsyncSession) -> tuple[uuid.UUID, uuid.UUID]:
    group_id = uuid.uuid4()
    user_id = uuid.uuid4()
    await session.execute(
        text("INSERT INTO groups (id, name, created_at) VALUES (:id, :name, now())"),
        {"id": group_id, "name": f"HW-GRP-{group_id.hex[:8]}"},
    )
    await session.execute(
        text(
            "INSERT INTO users "
            "(id, telegram_id, role, group_id, token_version, created_at) "
            "VALUES (:id, :tg_id, 'student', :group_id, 1, now())"
        ),
        {"id": user_id, "tg_id": int(str(uuid.uuid4().int)[:9]), "group_id": group_id},
    )
    await session.flush()
    return group_id, user_id


async def test_homeworks_rejects_invalid_subgroup(db_session: AsyncSession) -> None:
    group_id, user_id = await _insert_group_and_user(db_session)
    deadline = datetime.now(UTC) + timedelta(days=2)

    with pytest.raises(IntegrityError):
        await db_session.execute(
            text(
                """
                INSERT INTO homeworks (
                    id, group_id, subgroup, title, description, deadline,
                    created_by_id, created_at, updated_at
                ) VALUES (
                    :id, :group_id, 3, 'Title', 'Desc', :deadline,
                    :user_id, now(), now()
                )
                """
            ),
            {
                "id": uuid.uuid4(),
                "group_id": group_id,
                "deadline": deadline,
                "user_id": user_id,
            },
        )
        await db_session.flush()
    await db_session.rollback()


async def test_homework_drafts_rejects_invalid_subgroup(
    db_session: AsyncSession,
) -> None:
    group_id, user_id = await _insert_group_and_user(db_session)
    deadline = datetime.now(UTC) + timedelta(days=2)
    expires_at = datetime.now(UTC) + timedelta(hours=2)

    with pytest.raises(IntegrityError):
        await db_session.execute(
            text(
                """
                INSERT INTO homework_drafts (
                    id, group_id, created_by_id, subject, description, subgroup,
                    deadline, created_at, expires_at
                ) VALUES (
                    :id, :group_id, :user_id, 'Subject', 'Desc', 4,
                    :deadline, now(), :expires_at
                )
                """
            ),
            {
                "id": uuid.uuid4(),
                "group_id": group_id,
                "user_id": user_id,
                "deadline": deadline,
                "expires_at": expires_at,
            },
        )
        await db_session.flush()
    await db_session.rollback()
