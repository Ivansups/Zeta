"""CLI runner for the synthetic demo dataset (S-17 / Issue #98)."""

import argparse
import asyncio
import sys
import uuid
from collections.abc import Sequence
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth.models import Group, GroupElder, GroupHelper, User
from backend.config import Settings
from backend.db.session import default_session_factory
from backend.homework.models import Homework
from backend.schedule.db_models import SchedulePair
from backend.seed.data import (
    DEMO_ACCOUNTS,
    DEMO_ELDER_TELEGRAM_ID,
    DEMO_GROUP_FACULTY,
    DEMO_GROUP_NAME,
    DEMO_GROUP_UNIVERSITY,
    DEMO_HELPER_TELEGRAM_ID,
    DEMO_HOMEWORKS,
    DEMO_PAIRS,
    DEMO_TELEGRAM_IDS,
    DemoAccount,
    DemoPair,
)


class DemoSeedSafetyError(RuntimeError):
    """Raised when the demo seeder is pointed at a production database."""


class DemoSeedConflictError(RuntimeError):
    """Raised when demo data collides with existing non-demo assignments."""


@dataclass
class DemoSeedResult:
    """Counts of created demo records."""

    users_created: int = 0
    pairs_created: int = 0
    homeworks_created: int = 0


async def _find_user_by_telegram_id(
    session: AsyncSession, telegram_id: int
) -> User | None:
    """Fetch a user by Telegram ID without side effects."""
    result = await session.execute(select(User).where(User.telegram_id == telegram_id))
    return result.scalar_one_or_none()


async def _find_group_by_name(
    session: AsyncSession, name: str, university: str | None
) -> Group | None:
    """Fetch a non-deleted group by name and university without side effects."""
    result = await session.execute(
        select(Group).where(
            Group.name == name,
            Group.university == university,
            Group.deleted_at.is_(None),
        )
    )
    return result.scalar_one_or_none()


def _expected_group_id(role: str, group_id: uuid.UUID) -> uuid.UUID | None:
    """Return the group a demo account must belong to (admins stay group-less)."""
    return None if role == "admin" else group_id


def _validate_existing_demo_user(
    user: User, account: DemoAccount, group_id: uuid.UUID
) -> None:
    """Ensure a pre-existing demo account matches the synthetic profile.

    The seeder never rewrites an existing user; a mismatch means the reserved
    demo Telegram ID belongs to a foreign profile, so seeding must abort.
    """
    expected_group_id = _expected_group_id(account.role, group_id)
    if (
        user.username != account.username
        or user.display_name != account.display_name
        or user.role != account.role
        or user.group_id != expected_group_id
        or user.subgroup_number != account.subgroup
    ):
        raise DemoSeedConflictError(
            f"Telegram ID {account.telegram_id} is already used by a profile "
            f"(username={user.username!r}, display_name={user.display_name!r}, "
            f"role={user.role!r}, group_id={user.group_id!r}, "
            f"subgroup_number={user.subgroup_number!r}) that does not match the "
            f"demo account (username={account.username!r}, "
            f"display_name={account.display_name!r}, role={account.role!r}, "
            f"group_id={expected_group_id!r}, "
            f"subgroup_number={account.subgroup!r}); refusing to reuse it"
        )


def _pair_matches_demo(pair: SchedulePair, demo_pair: DemoPair) -> bool:
    """Check whether an existing schedule pair carries the demo slot content."""
    return (
        pair.subject == demo_pair.subject
        and pair.subject_id == demo_pair.subject_id
        and pair.teacher == demo_pair.teacher
        and pair.teacher_title == demo_pair.teacher_title
        and pair.room == demo_pair.room
        and pair.building == demo_pair.building
        and pair.start_time == demo_pair.start_time
        and pair.end_time == demo_pair.end_time
        and pair.is_online == demo_pair.is_online
        and pair.lesson_type == demo_pair.lesson_type
        and list(pair.notes or []) == list(demo_pair.notes)
        and (pair.week_parity or "both") == demo_pair.week_parity
        and pair.subgroup == demo_pair.subgroup
    )


async def _ensure_group_elder(
    session: AsyncSession, group_id: uuid.UUID, elder_user: User
) -> None:
    """Attach the demo elder without displacing foreign assignments."""
    existing_links = (
        (
            await session.execute(
                select(GroupElder).where(GroupElder.group_id == group_id)
            )
        )
        .scalars()
        .all()
    )
    for link in existing_links:
        if link.user_id != elder_user.id:
            raise DemoSeedConflictError(
                f"Group {group_id} already has elder {link.user_id}; "
                "refusing to reassign the demo elder"
            )
    if not existing_links:
        session.add(GroupElder(group_id=group_id, user_id=elder_user.id))


async def _ensure_group_helper(
    session: AsyncSession, group_id: uuid.UUID, helper_user: User
) -> None:
    """Attach the demo helper without displacing foreign assignments."""
    existing_links = (
        (
            await session.execute(
                select(GroupHelper).where(GroupHelper.group_id == group_id)
            )
        )
        .scalars()
        .all()
    )
    for link in existing_links:
        if link.user_id != helper_user.id:
            raise DemoSeedConflictError(
                f"Group {group_id} already has helper {link.user_id}; "
                "refusing to reassign the demo helper"
            )
    if not existing_links:
        session.add(GroupHelper(group_id=group_id, user_id=helper_user.id))


async def run_demo_seed(
    session: AsyncSession,
    *,
    settings: Settings,
    allow_production: bool = False,
) -> DemoSeedResult:
    """Fill the demo stand with synthetic users, schedule pairs and homeworks.

    Transaction handling:

    - If the caller has no active transaction, this function opens one and
      commits it on success (rolling back on error).
    - If a transaction is already active, the work runs inside a SAVEPOINT
      (``session.begin_nested()``); committing or rolling back the outer
      transaction stays the caller's responsibility.
    """
    environment = (settings.environment or "development").strip().lower()
    if environment == "production" and not allow_production:
        raise DemoSeedSafetyError(
            "Demo seeder is not allowed against a production database"
        )

    result = DemoSeedResult()

    transaction_context = (
        session.begin_nested() if session.in_transaction() else session.begin()
    )

    async with transaction_context:
        group = await _find_group_by_name(
            session, DEMO_GROUP_NAME, DEMO_GROUP_UNIVERSITY
        )
        if group is None:
            group = Group(
                name=DEMO_GROUP_NAME,
                faculty=DEMO_GROUP_FACULTY,
                university=DEMO_GROUP_UNIVERSITY,
            )
            session.add(group)
            await session.flush()
        else:
            # A matching name is not enough to identify a demo group.
            # Reuse it only if the complete synthetic dataset already owns it.
            if group.faculty != DEMO_GROUP_FACULTY:
                raise DemoSeedConflictError(
                    f"Group {DEMO_GROUP_NAME!r} has an unexpected faculty; "
                    "refusing to reuse it as a demo group"
                )

            existing_demo_users = (
                (
                    await session.execute(
                        select(User).where(User.telegram_id.in_(DEMO_TELEGRAM_IDS))
                    )
                )
                .scalars()
                .all()
            )
            users_by_telegram_id = {
                user.telegram_id: user for user in existing_demo_users
            }

            for account in DEMO_ACCOUNTS:
                user = users_by_telegram_id.get(account.telegram_id)
                if user is None:
                    raise DemoSeedConflictError(
                        f"Existing group {group.id} is missing demo account "
                        f"{account.telegram_id}; refusing to reuse it"
                    )
                _validate_existing_demo_user(user, account, group.id)

        demo_users: dict[int, User] = {}
        for account in DEMO_ACCOUNTS:
            user = await _find_user_by_telegram_id(session, account.telegram_id)
            if user is not None:
                # Demo accounts own their synthetic Telegram IDs: an existing
                # profile is never rewritten here, but it must match the demo
                # profile or seeding aborts.
                _validate_existing_demo_user(user, account, group.id)
                demo_users[account.telegram_id] = user
                continue
            demo_user = User(
                telegram_id=account.telegram_id,
                display_name=account.display_name,
                username=account.username,
                role=account.role,
                group_id=None if account.role == "admin" else group.id,
                subgroup_number=account.subgroup,
            )
            session.add(demo_user)
            demo_users[account.telegram_id] = demo_user
            result.users_created += 1

        elder_user = demo_users[DEMO_ELDER_TELEGRAM_ID]
        await _ensure_group_elder(session, group.id, elder_user)

        helper_user = demo_users[DEMO_HELPER_TELEGRAM_ID]
        await _ensure_group_helper(session, group.id, helper_user)

        pairs = (
            (
                await session.execute(
                    select(SchedulePair).where(SchedulePair.group_id == group.id)
                )
            )
            .scalars()
            .all()
        )
        pairs_by_slot: dict[tuple[str, int, str, int | None], SchedulePair] = {
            (
                pair.day_of_week,
                pair.pair_number,
                pair.week_parity or "both",
                pair.subgroup,
            ): pair
            for pair in pairs
        }
        new_pairs: list[SchedulePair] = []
        for demo_pair in DEMO_PAIRS:
            slot = (
                demo_pair.day_of_week,
                demo_pair.pair_number,
                demo_pair.week_parity,
                demo_pair.subgroup,
            )
            if slot in pairs_by_slot:
                existing_pair = pairs_by_slot[slot]
                if not _pair_matches_demo(existing_pair, demo_pair):
                    raise DemoSeedConflictError(
                        f"Schedule slot {slot} is already taken by a different "
                        f"pair (subject={existing_pair.subject!r}); refusing to "
                        "overwrite it with the demo pair"
                    )
                continue
            new_pairs.append(
                SchedulePair(
                    group_id=group.id,
                    subgroup=demo_pair.subgroup,
                    day_of_week=demo_pair.day_of_week,
                    pair_number=demo_pair.pair_number,
                    start_time=demo_pair.start_time,
                    end_time=demo_pair.end_time,
                    week_parity=demo_pair.week_parity,
                    subject=demo_pair.subject,
                    subject_id=demo_pair.subject_id,
                    teacher=demo_pair.teacher,
                    teacher_title=demo_pair.teacher_title,
                    room=demo_pair.room,
                    building=demo_pair.building,
                    is_online=demo_pair.is_online,
                    lesson_type=demo_pair.lesson_type,
                    notes=list(demo_pair.notes),
                )
            )
            result.pairs_created += 1
        if new_pairs:
            session.add_all(new_pairs)
            await session.flush()
            for pair in new_pairs:
                slot = (
                    pair.day_of_week,
                    pair.pair_number,
                    pair.week_parity or "both",
                    pair.subgroup,
                )
                pairs_by_slot[slot] = pair
        created_pair_ids: dict[tuple[str, int, str, int | None], uuid.UUID] = {
            slot: pair.id for slot, pair in pairs_by_slot.items()
        }

        existing_homeworks = (
            (
                await session.execute(
                    select(Homework).where(Homework.group_id == group.id)
                )
            )
            .scalars()
            .all()
        )
        existing_homework_keys = {
            (homework.group_id, homework.title, homework.subgroup)
            for homework in existing_homeworks
        }
        new_homeworks: list[Homework] = []
        for demo_homework in DEMO_HOMEWORKS:
            schedule_pair_id = None
            if demo_homework.schedule_pair is not None:
                slot = (
                    demo_homework.schedule_pair.day_of_week,
                    demo_homework.schedule_pair.pair_number,
                    demo_homework.schedule_pair.week_parity,
                    demo_homework.schedule_pair.subgroup,
                )
                schedule_pair_id = created_pair_ids.get(slot)
            key = (group.id, demo_homework.title, demo_homework.subgroup)
            if key in existing_homework_keys:
                continue
            new_homeworks.append(
                Homework(
                    group_id=group.id,
                    schedule_pair_id=schedule_pair_id,
                    subgroup=demo_homework.subgroup,
                    title=demo_homework.title,
                    description=demo_homework.description,
                    subject=demo_homework.subject,
                    deadline=demo_homework.deadline,
                    created_by_id=elder_user.id,
                )
            )
            result.homeworks_created += 1
        if new_homeworks:
            session.add_all(new_homeworks)

    return result


def main(argv: Sequence[str] | None = None) -> int:
    """Run the demo data seeder CLI."""
    parser = argparse.ArgumentParser(
        prog="zeta-seed",
        description="Fill the Zeta demo stand with synthetic demo data.",
    )
    parser.add_argument(
        "--allow-production",
        action="store_true",
        help="Explicit opt-in to seed a production database (not recommended).",
    )
    args = parser.parse_args(argv)

    settings = Settings()
    environment_value = settings.environment.strip().lower()
    if environment_value == "production" and not args.allow_production:
        print(
            "ERROR: demo seeder refuses to run against a production database.",
            file=sys.stderr,
        )
        return 2

    session_factory = default_session_factory()

    async def _seed() -> DemoSeedResult:
        async with session_factory() as session:
            return await run_demo_seed(
                session,
                settings=settings,
                allow_production=args.allow_production,
            )

    result = asyncio.run(_seed())
    print(
        "Demo seed completed: "
        f"users_created={result.users_created}, "
        f"pairs_created={result.pairs_created}, "
        f"homeworks_created={result.homeworks_created}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
