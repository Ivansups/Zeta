"""Database-level tests for schedule slot and role constraints."""

import uuid

import pytest
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.config import Settings
from test_auth_api import _create_elder_with_group


async def _insert_group(session: AsyncSession) -> uuid.UUID:
    group_id = uuid.uuid4()
    await session.execute(
        text("INSERT INTO groups (id, name, created_at) VALUES (:id, :name, now())"),
        {"id": group_id, "name": f"CK-{group_id.hex[:8]}"},
    )
    await session.flush()
    return group_id


async def _insert_pair(
    session: AsyncSession,
    group_id: uuid.UUID,
    *,
    subject: str = "Матан",
    day_of_week: str = "Понедельник",
    start_time: str = "09:30",
    end_time: str = "11:00",
    subgroup: int | None = 1,
) -> None:
    await session.execute(
        text(
            """
            INSERT INTO schedule_pairs (
                id, group_id, subgroup, day_of_week, pair_number,
                start_time, end_time, week_parity, subject, is_online,
                lesson_type, created_at, updated_at
            ) VALUES (
                :id, :group_id, :subgroup, :day, 1,
                :start_time, :end_time, 'both', :subject, false,
                'other', now(), now()
            )
            """
        ),
        {
            "id": uuid.uuid4(),
            "group_id": group_id,
            "subgroup": subgroup,
            "day": day_of_week,
            "start_time": start_time,
            "end_time": end_time,
            "subject": subject,
        },
    )
    await session.flush()


async def test_users_role_check_rejects_unknown_role(db_session: AsyncSession) -> None:
    with pytest.raises(IntegrityError):
        await db_session.execute(
            text(
                "INSERT INTO users (id, telegram_id, role, token_version, created_at) "
                "VALUES (:id, 777001, 'Elder', 1, now())"
            ),
            {"id": uuid.uuid4()},
        )
        await db_session.flush()
    await db_session.rollback()


async def test_schedule_pair_rejects_english_day(db_session: AsyncSession) -> None:
    group_id = await _insert_group(db_session)

    with pytest.raises(IntegrityError):
        await _insert_pair(db_session, group_id, day_of_week="monday")
    await db_session.rollback()


async def test_schedule_pair_rejects_unpadded_time(db_session: AsyncSession) -> None:
    group_id = await _insert_group(db_session)

    with pytest.raises(IntegrityError):
        await _insert_pair(db_session, group_id, start_time="9:30")
    await db_session.rollback()


async def test_schedule_pair_rejects_inverted_time_range(
    db_session: AsyncSession,
) -> None:
    group_id = await _insert_group(db_session)

    with pytest.raises(IntegrityError):
        await _insert_pair(db_session, group_id, start_time="11:00", end_time="09:30")
    await db_session.rollback()


async def test_schedule_pair_slot_is_unique_regardless_of_subject(
    db_session: AsyncSession,
) -> None:
    group_id = await _insert_group(db_session)
    await _insert_pair(db_session, group_id, subject="Матан")

    with pytest.raises(IntegrityError):
        await _insert_pair(db_session, group_id, subject="Физика")
    await db_session.rollback()


async def test_whole_group_slot_is_unique(db_session: AsyncSession) -> None:
    group_id = await _insert_group(db_session)
    await _insert_pair(db_session, group_id, subgroup=None, subject="Матан")

    with pytest.raises(IntegrityError):
        await _insert_pair(db_session, group_id, subgroup=None, subject="Физика")
    await db_session.rollback()


async def test_schedule_pair_rejects_unknown_subgroup(
    db_session: AsyncSession,
) -> None:
    group_id = await _insert_group(db_session)

    with pytest.raises(IntegrityError):
        await _insert_pair(db_session, group_id, subgroup=3)
    await db_session.rollback()


async def test_duplicate_slot_via_api_returns_conflict(
    client: AsyncClient, test_settings: Settings
) -> None:
    elder_access = await _create_elder_with_group(
        client, test_settings, 9501, "SLOT-API"
    )
    payload = {
        "day_of_week": "monday",
        "pair_number": 1,
        "start_time": "9:30",
        "end_time": "11:00",
        "subgroup": 1,
        "subject": "Матан",
    }
    headers = {"Authorization": f"Bearer {elder_access}"}

    first = await client.post("/schedule/pairs", json=payload, headers=headers)
    second = await client.post(
        "/schedule/pairs",
        json={**payload, "subject": "Физика"},
        headers=headers,
    )

    assert first.status_code == 201
    assert first.json()["day_of_week"] == "Понедельник"
    assert first.json()["start_time"] == "09:30"
    assert second.status_code == 409


async def test_users_subgroup_check_rejects_unknown_subgroup(
    db_session: AsyncSession,
) -> None:
    with pytest.raises(IntegrityError):
        await db_session.execute(
            text(
                "INSERT INTO users "
                "(id, telegram_id, role, subgroup_number, token_version, created_at) "
                "VALUES (:id, 777002, 'student', 3, 1, now())"
            ),
            {"id": uuid.uuid4()},
        )
        await db_session.flush()
    await db_session.rollback()
