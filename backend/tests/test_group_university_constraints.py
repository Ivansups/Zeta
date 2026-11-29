"""Test group uniqueness per university constraint."""

import uuid

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession


async def test_same_group_name_different_university_allowed(
    db_session: AsyncSession,
) -> None:
    # First university group
    await db_session.execute(
        text(
            """
            INSERT INTO groups (id, name, university, created_at)
            VALUES (:id, 'ИУ5-11Б', 'МГТУ им. Баумана', now())
            """
        ),
        {"id": uuid.uuid4()},
    )
    # Second university group with the same name
    await db_session.execute(
        text(
            """
            INSERT INTO groups (id, name, university, created_at)
            VALUES (:id, 'ИУ5-11Б', 'МИРЭА', now())
            """
        ),
        {"id": uuid.uuid4()},
    )
    await db_session.flush()

    # Duplicate in the same university must fail
    with pytest.raises(IntegrityError):
        await db_session.execute(
            text(
                """
                INSERT INTO groups (id, name, university, created_at)
                VALUES (:id, 'ИУ5-11Б', 'МГТУ им. Баумана', now())
                """
            ),
            {"id": uuid.uuid4()},
        )
        await db_session.flush()
    await db_session.rollback()
