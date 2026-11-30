"""Tests for the demo dataset seeder (S-17 / Issue #98)."""

import uuid

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth.models import (
    AuditLog,
    Group,
    GroupElder,
    RefreshToken,
    User,
)
from backend.config import Settings
from backend.homework.models import Homework
from backend.schedule.db_models import SchedulePair
from backend.seed.cli import (
    DemoSeedConflictError,
    DemoSeedSafetyError,
    run_demo_seed,
)
from backend.seed.data import (
    DEMO_ACCOUNTS,
    DEMO_ADMIN_TELEGRAM_ID,
    DEMO_CURATOR_TELEGRAM_ID,
    DEMO_ELDER_TELEGRAM_ID,
    DEMO_GROUP_FACULTY,
    DEMO_GROUP_NAME,
    DEMO_GROUP_UNIVERSITY,
    DEMO_HELPER_TELEGRAM_ID,
    DEMO_HOMEWORKS,
    DEMO_PAIRS,
    DEMO_STUDENT_1_TELEGRAM_ID,
    DEMO_STUDENT_2_TELEGRAM_ID,
    DEMO_TELEGRAM_IDS,
)


async def _get_demo_group(db_session: AsyncSession) -> Group | None:
    """Fetch the demo group by its canonical name."""
    return await db_session.scalar(select(Group).where(Group.name == DEMO_GROUP_NAME))


async def _get_all_users(db_session: AsyncSession) -> list[User]:
    """Fetch all users recorded in the database."""
    result = await db_session.execute(select(User))
    return list(result.scalars().all())


async def _get_group_pairs(
    db_session: AsyncSession, group_id: uuid.UUID
) -> list[SchedulePair]:
    """Fetch all schedule pairs of one group."""
    result = await db_session.execute(
        select(SchedulePair).where(SchedulePair.group_id == group_id)
    )
    return list(result.scalars().all())


async def _get_group_homeworks(
    db_session: AsyncSession, group_id: uuid.UUID
) -> list[Homework]:
    """Fetch all homework assignments of one group."""
    result = await db_session.execute(
        select(Homework).where(Homework.group_id == group_id)
    )
    return list(result.scalars().all())


async def _get_demo_user_ids(db_session: AsyncSession) -> list[uuid.UUID]:
    """Fetch ids of all users created for the demo accounts."""
    users = await _get_all_users(db_session)
    return [user.id for user in users if user.telegram_id in DEMO_TELEGRAM_IDS]


@pytest.mark.asyncio
async def test_demo_seed_creates_full_demo_dataset(
    db_session: AsyncSession, test_settings: Settings
) -> None:
    """First seed run creates the demo group, accounts, pairs and homeworks."""
    result = await run_demo_seed(db_session, settings=test_settings)

    assert result.users_created == len(DEMO_ACCOUNTS)
    assert result.pairs_created == len(DEMO_PAIRS)
    assert result.homeworks_created == len(DEMO_HOMEWORKS)

    group = await _get_demo_group(db_session)
    assert group is not None
    assert group.name == DEMO_GROUP_NAME
    assert group.university == DEMO_GROUP_UNIVERSITY
    assert group.faculty == DEMO_GROUP_FACULTY

    users = await _get_all_users(db_session)
    assert len(users) == len(DEMO_ACCOUNTS)

    by_telegram_id = {user.telegram_id: user for user in users}
    assert by_telegram_id[DEMO_ADMIN_TELEGRAM_ID].role == "admin"
    elder = by_telegram_id[DEMO_ELDER_TELEGRAM_ID]
    assert elder.role == "elder"
    assert elder.group_id == group.id
    helper = by_telegram_id[DEMO_HELPER_TELEGRAM_ID]
    assert helper.role == "helper"
    student_1 = by_telegram_id[DEMO_STUDENT_1_TELEGRAM_ID]
    assert student_1.subgroup_number == 1
    student_2 = by_telegram_id[DEMO_STUDENT_2_TELEGRAM_ID]
    assert student_2.subgroup_number == 2
    assert DEMO_CURATOR_TELEGRAM_ID in by_telegram_id

    pairs = await _get_group_pairs(db_session, group.id)
    assert len(pairs) == len(DEMO_PAIRS)

    homeworks = await _get_group_homeworks(db_session, group.id)
    assert len(homeworks) == len(DEMO_HOMEWORKS)
    assert all(homework.description for homework in homeworks)
    assert all(homework.schedule_pair_id is not None for homework in homeworks)


@pytest.mark.asyncio
async def test_demo_seed_is_idempotent(
    db_session: AsyncSession, test_settings: Settings
) -> None:
    """Second seed run does not duplicate users, pairs or homeworks."""
    first = await run_demo_seed(db_session, settings=test_settings)
    group = await _get_demo_group(db_session)
    assert group is not None
    first_homeworks = await _get_group_homeworks(db_session, group.id)
    first_pair_ids = {homework.schedule_pair_id for homework in first_homeworks}

    second = await run_demo_seed(db_session, settings=test_settings)

    assert first.users_created == len(DEMO_ACCOUNTS)
    assert second.users_created == 0
    assert second.pairs_created == 0
    assert second.homeworks_created == 0

    pairs = await _get_group_pairs(db_session, group.id)
    assert len(pairs) == len(DEMO_PAIRS)
    homeworks = await _get_group_homeworks(db_session, group.id)
    assert len(homeworks) == len(DEMO_HOMEWORKS)
    assert {homework.schedule_pair_id for homework in homeworks} == first_pair_ids


@pytest.mark.asyncio
async def test_demo_seed_does_not_mint_tokens_or_login_audit(
    db_session: AsyncSession, test_settings: Settings
) -> None:
    """Seeder must not simulate logins: no tokens and no LOGIN audit events."""
    await run_demo_seed(db_session, settings=test_settings)

    tokens = (await db_session.execute(select(RefreshToken))).scalars().all()
    assert tokens == []

    login_events = (
        (await db_session.execute(select(AuditLog).where(AuditLog.event == "LOGIN")))
        .scalars()
        .all()
    )
    assert login_events == []


@pytest.mark.asyncio
async def test_demo_seed_refuses_production(
    db_session: AsyncSession, test_settings: Settings
) -> None:
    """Demo seeder must refuse to run against a production database."""
    test_settings.environment = "production"

    with pytest.raises(DemoSeedSafetyError):
        await run_demo_seed(db_session, settings=test_settings)


@pytest.mark.asyncio
async def test_demo_seed_does_not_touch_foreign_groups(
    db_session: AsyncSession, test_settings: Settings
) -> None:
    """Seed only touches its own demo group and never foreign users."""
    foreign_group = Group(name="Чужая группа", faculty="Не ФИТ", university=None)
    db_session.add(foreign_group)
    await db_session.commit()
    await db_session.refresh(foreign_group)
    foreign_group_id = foreign_group.id

    foreign_user = User(
        telegram_id=987654321, display_name="Чужой пользователь", role="student"
    )
    foreign_user.group_id = foreign_group.id
    db_session.add(foreign_user)
    await db_session.commit()

    result = await run_demo_seed(db_session, settings=test_settings)

    assert result.users_created == len(DEMO_ACCOUNTS)
    foreign_group_after = await _get_demo_group(db_session)
    assert foreign_group_after is not None
    users = await _get_all_users(db_session)
    foreign_user_after = next(
        (user for user in users if user.telegram_id == 987654321), None
    )
    assert foreign_user_after is not None
    assert foreign_user_after.group_id == foreign_group_id
    assert foreign_user_after.role == "student"


@pytest.mark.asyncio
async def test_demo_seed_rejects_existing_demo_user_with_wrong_profile(
    db_session: AsyncSession, test_settings: Settings
) -> None:
    """A reserved demo Telegram ID with a foreign profile causes a conflict."""
    existing = User(
        telegram_id=DEMO_ADMIN_TELEGRAM_ID,
        display_name="Стара демо-учётка",
        username="demo_admin",
        role="student",
    )
    db_session.add(existing)
    await db_session.commit()

    with pytest.raises(DemoSeedConflictError):
        await run_demo_seed(db_session, settings=test_settings)

    users = await _get_all_users(db_session)
    admin_user = next(
        (user for user in users if user.telegram_id == DEMO_ADMIN_TELEGRAM_ID),
        None,
    )

    assert admin_user is not None
    assert admin_user.role == "student"
    assert admin_user.display_name == "Стара демо-учётка"
    assert admin_user.group_id is None

    # The newly created group and any partial demo data must be rolled back.
    assert await _get_demo_group(db_session) is None
    assert set(await _get_demo_user_ids(db_session)) == {existing.id}



@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("username", "display_name"),
    [
        ("other_admin", "Демо-администратор"),
        ("demo_admin", "Другой администратор"),
    ],
)
async def test_demo_seed_rejects_existing_demo_user_with_wrong_identity(
    db_session: AsyncSession,
    test_settings: Settings,
    username: str,
    display_name: str,
) -> None:
    """A reserved demo ID with a different identity must not be reused."""
    existing = User(
        telegram_id=DEMO_ADMIN_TELEGRAM_ID,
        display_name=display_name,
        username=username,
        role="admin",
    )
    db_session.add(existing)
    await db_session.commit()

    with pytest.raises(DemoSeedConflictError):
        await run_demo_seed(db_session, settings=test_settings)

    await db_session.refresh(existing)
    assert existing.username == username
    assert existing.display_name == display_name
    assert await _get_demo_group(db_session) is None




@pytest.mark.asyncio
async def test_demo_seed_conflict_rolls_back_without_partial_data(
    db_session: AsyncSession, test_settings: Settings
) -> None:
    """Elder conflict aborts the seed inside a single transaction."""
    foreign_group = Group(
        name=DEMO_GROUP_NAME, faculty="Не ФИТ", university=DEMO_GROUP_UNIVERSITY
    )
    db_session.add(foreign_group)
    await db_session.commit()
    await db_session.refresh(foreign_group)
    foreign_group_id = foreign_group.id

    foreign_elder = User(
        telegram_id=987654322, display_name="Чужой староста", role="elder"
    )
    foreign_elder.group_id = foreign_group.id
    db_session.add(foreign_elder)
    await db_session.commit()
    db_session.add(GroupElder(group_id=foreign_group.id, user_id=foreign_elder.id))
    await db_session.commit()

    with pytest.raises(DemoSeedConflictError):
        await run_demo_seed(db_session, settings=test_settings)

    demo_user_ids = await _get_demo_user_ids(db_session)
    assert demo_user_ids == []
    pairs = await _get_group_pairs(db_session, foreign_group_id)
    assert pairs == []


@pytest.mark.asyncio
async def test_demo_seed_rejects_existing_group_without_demo_accounts(
    db_session: AsyncSession, test_settings: Settings
) -> None:
    """A matching group identity without demo accounts is treated as foreign."""
    foreign_group = Group(
        name=DEMO_GROUP_NAME,
        faculty=DEMO_GROUP_FACULTY,
        university=DEMO_GROUP_UNIVERSITY,
    )
    db_session.add(foreign_group)
    await db_session.commit()

    foreign_group_id = foreign_group.id

    with pytest.raises(DemoSeedConflictError):
        await run_demo_seed(db_session, settings=test_settings)

    group = await db_session.get(Group, foreign_group_id)
    assert group is not None
    assert group.faculty == DEMO_GROUP_FACULTY

    assert await _get_demo_user_ids(db_session) == []
    assert await _get_group_pairs(db_session, foreign_group_id) == []


@pytest.mark.asyncio
async def test_demo_seed_rejects_modified_schedule_slot(
    db_session: AsyncSession, test_settings: Settings
) -> None:
    """An occupied demo slot with different content causes a conflict."""
    await run_demo_seed(db_session, settings=test_settings)

    group = await _get_demo_group(db_session)
    assert group is not None

    demo_pair = DEMO_PAIRS[0]
    pair = await db_session.scalar(
        select(SchedulePair).where(
            SchedulePair.group_id == group.id,
            SchedulePair.day_of_week == demo_pair.day_of_week,
            SchedulePair.pair_number == demo_pair.pair_number,
        )
    )
    assert pair is not None

    pair.building = "Чужой корпус"
    await db_session.commit()

    with pytest.raises(DemoSeedConflictError):
        await run_demo_seed(db_session, settings=test_settings)

    await db_session.refresh(pair)
    assert pair.building == "Чужой корпус"


@pytest.mark.asyncio
async def test_demo_seed_rejects_elder_id_with_wrong_group(
    db_session: AsyncSession, test_settings: Settings
) -> None:
    """An existing elder demo ID assigned to another group causes a conflict."""
    foreign_group = Group(
        name="Другая группа",
        faculty="Другой факультет",
        university="Другой университет",
    )
    db_session.add(foreign_group)
    await db_session.flush()
    foreign_group_id = foreign_group.id

    foreign_elder = User(
        telegram_id=DEMO_ELDER_TELEGRAM_ID,
        display_name="Чужой староста",
        username="demo_elder",
        role="elder",
        group_id=foreign_group_id,
    )
    db_session.add(foreign_elder)
    await db_session.commit()

    with pytest.raises(DemoSeedConflictError):
        await run_demo_seed(db_session, settings=test_settings)

    await db_session.refresh(foreign_elder)
    assert foreign_elder.role == "elder"
    assert foreign_elder.group_id == foreign_group_id
    assert await _get_demo_group(db_session) is None
