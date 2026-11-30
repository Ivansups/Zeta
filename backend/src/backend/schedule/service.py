"""Storage and retrieval service for schedule pairs."""

import uuid
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from backend.auth.models import Group, RoleEnum, User
from backend.schedule.db_models import SchedulePair
from backend.schedule.models import ParsedLesson, WeekParity
from backend.schedule.normalization import (
    normalize_day_of_week,
    normalize_group_name,
    normalize_time,
)
from backend.schedule.permissions import can_manage_group_schedule
from backend.schedule.schemas import SchedulePairCreate, SchedulePairUpdate


class ScheduleStorageService:
    """Handles database persistence and queries for timetable pairs."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def find_active_group(
        self, group_name: str, university: str | None = None
    ) -> Group | None:
        """Find a non-deleted group by name (and university when known)."""
        cleaned_name = group_name.strip()
        univ_cond = (
            Group.university == university
            if university is not None
            else Group.university.is_(None)
        )
        stmt = select(Group).where(
            Group.name == cleaned_name, univ_cond, Group.deleted_at.is_(None)
        )
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def get_or_create_group(
        self,
        group_name: str,
        faculty: str | None = None,
        university: str | None = None,
    ) -> Group:
        """Find an existing active group by name or create a new one."""
        cleaned_name = group_name.strip()
        group = await self.find_active_group(cleaned_name, university)
        if group is None:
            group = Group(
                name=cleaned_name,
                faculty=faculty,
                university=university,
            )
            self.session.add(group)
            await self.session.flush()
        return group

    async def _groups_by_name(self, group_name: str) -> list[Group]:
        """Find active groups by name, ignoring header whitespace differences."""
        stmt = select(Group).where(Group.deleted_at.is_(None))
        groups = (await self.session.execute(stmt)).scalars().all()
        wanted = normalize_group_name(group_name)
        return [group for group in groups if normalize_group_name(group.name) == wanted]

    async def _resolve_import_group(
        self, actor: User | None, group_name: str, faculty: str
    ) -> Group:
        """Map a parsed group to a database group the actor may manage."""
        candidates = await self._groups_by_name(group_name)
        if actor is not None and actor.role != RoleEnum.ADMIN.value:
            own_first = sorted(candidates, key=lambda g: g.id != actor.group_id)
            for group in own_first:
                if await can_manage_group_schedule(actor, group.id, self.session):
                    return group
            raise PermissionError("Можно загружать расписание только для своих групп")

        if candidates:
            return candidates[0]
        group = Group(name=normalize_group_name(group_name), faculty=faculty)
        self.session.add(group)
        await self.session.flush()
        return group

    async def save_parsed_schedule(
        self, parsed_lessons: list[ParsedLesson], actor: User | None = None
    ) -> dict[str, int]:
        """Save parsed lessons into database transactionally and idempotently.

        For each group present in the parsed lessons, existing schedule pairs are
        replaced with the newly parsed pairs. A non-admin ``actor`` may only
        replace timetables of groups they manage, and may not create new groups.
        """
        if not parsed_lessons:
            return {"groups_processed": 0, "pairs_saved": 0}

        grouped: dict[str, list[ParsedLesson]] = {}
        for lesson in parsed_lessons:
            g_name = lesson.group.strip()
            grouped.setdefault(g_name, []).append(lesson)

        # Authorize every group before deleting anything, so a rejected import
        # cannot leave a partially wiped timetable behind.
        targets: dict[str, Group] = {}
        for group_name, lessons in grouped.items():
            targets[group_name] = await self._resolve_import_group(
                actor, group_name, lessons[0].direction
            )

        total_pairs_saved = 0
        groups_processed = 0

        for group_name, lessons in grouped.items():
            group = targets[group_name]
            groups_processed += 1

            await self.session.execute(
                delete(SchedulePair).where(SchedulePair.group_id == group.id)
            )

            seen_slots: set[tuple[Any, ...]] = set()
            for item in lessons:
                parity_val = (
                    item.week_parity.value
                    if isinstance(item.week_parity, WeekParity)
                    else str(item.week_parity)
                )
                day_of_week = normalize_day_of_week(item.day_of_week)
                slot_key = (
                    group.id,
                    day_of_week,
                    item.pair_number,
                    parity_val,
                    item.subgroup,
                    item.subject.strip(),
                )
                if slot_key in seen_slots:
                    continue
                seen_slots.add(slot_key)

                lesson_type_val = (
                    item.lesson_type.value
                    if hasattr(item.lesson_type, "value")
                    else str(item.lesson_type)
                )
                pair = SchedulePair(
                    group_id=group.id,
                    subgroup=item.subgroup,
                    day_of_week=day_of_week,
                    pair_number=item.pair_number,
                    start_time=normalize_time(item.start_time),
                    end_time=normalize_time(item.end_time),
                    week_parity=parity_val,
                    subject=item.subject.strip(),
                    subject_id=item.subject_id,
                    teacher=item.teacher,
                    teacher_title=item.teacher_title,
                    room=item.room,
                    is_online=item.is_online,
                    lesson_type=lesson_type_val,
                    notes=item.notes or [],
                )
                self.session.add(pair)
                total_pairs_saved += 1

        await self.session.commit()
        return {
            "groups_processed": groups_processed,
            "pairs_saved": total_pairs_saved,
        }

    async def get_day_schedule(
        self,
        group_id: uuid.UUID | None = None,
        group_name: str | None = None,
        day_of_week: str | None = None,
        subgroup: int | None = None,
        week_parity: str | None = None,
    ) -> list[SchedulePair]:
        """Fetch schedule pairs for a given day with subgroup filtering."""
        stmt = select(SchedulePair).options(selectinload(SchedulePair.group))

        if group_id:
            stmt = stmt.where(SchedulePair.group_id == group_id)
        elif group_name:
            stmt = stmt.join(Group).where(Group.name == group_name.strip())

        if day_of_week:
            stmt = stmt.where(SchedulePair.day_of_week.ilike(day_of_week.strip()))

        if subgroup is not None:
            stmt = stmt.where(
                (SchedulePair.subgroup.is_(None)) | (SchedulePair.subgroup == subgroup)
            )

        if week_parity is not None:
            stmt = stmt.where(
                (SchedulePair.week_parity == "both")
                | (SchedulePair.week_parity == week_parity.lower())
            )

        stmt = stmt.order_by(
            SchedulePair.pair_number.asc(),
            SchedulePair.subgroup.nulls_first(),
        )
        result = await self.session.execute(stmt)
        return list(result.scalars().all())

    async def get_week_schedule(
        self,
        group_id: uuid.UUID | None = None,
        group_name: str | None = None,
        subgroup: int | None = None,
        week_parity: str | None = None,
    ) -> list[SchedulePair]:
        """Fetch all schedule pairs for a week with subgroup filtering."""
        return await self.get_day_schedule(
            group_id=group_id,
            group_name=group_name,
            day_of_week=None,
            subgroup=subgroup,
            week_parity=week_parity,
        )

    async def create_pair(
        self, group_id: uuid.UUID, data: SchedulePairCreate
    ) -> SchedulePair:
        """Create and save a single schedule pair."""
        pair = SchedulePair(
            group_id=group_id,
            subgroup=data.subgroup,
            day_of_week=normalize_day_of_week(data.day_of_week),
            pair_number=data.pair_number,
            start_time=normalize_time(data.start_time),
            end_time=normalize_time(data.end_time),
            week_parity=data.week_parity.lower(),
            subject=data.subject.strip(),
            subject_id=data.subject_id,
            teacher=data.teacher,
            teacher_title=data.teacher_title,
            room=data.room,
            building=data.building,
            is_online=data.is_online,
            lesson_type=data.lesson_type,
            notes=data.notes,
        )
        self.session.add(pair)
        await self.session.commit()
        return pair

    async def get_pair(self, pair_id: uuid.UUID) -> SchedulePair | None:
        """Fetch a single pair by primary key with its group relationship."""
        stmt = (
            select(SchedulePair)
            .options(selectinload(SchedulePair.group))
            .where(SchedulePair.id == pair_id)
        )
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def update_pair(
        self, pair: SchedulePair, data: SchedulePairUpdate
    ) -> SchedulePair:
        """Apply partial updates to an existing timetable pair."""
        if data.day_of_week is not None:
            pair.day_of_week = normalize_day_of_week(data.day_of_week)
        if data.pair_number is not None:
            pair.pair_number = data.pair_number
        if data.start_time is not None:
            pair.start_time = normalize_time(data.start_time)
        if data.end_time is not None:
            pair.end_time = normalize_time(data.end_time)
        if data.week_parity is not None:
            pair.week_parity = data.week_parity.lower()
        if data.subgroup is not None or "subgroup" in data.model_fields_set:
            pair.subgroup = data.subgroup
        if data.subject is not None:
            pair.subject = data.subject.strip()
        if data.subject_id is not None or "subject_id" in data.model_fields_set:
            pair.subject_id = data.subject_id
        if data.teacher is not None or "teacher" in data.model_fields_set:
            pair.teacher = data.teacher
        if data.teacher_title is not None or "teacher_title" in data.model_fields_set:
            pair.teacher_title = data.teacher_title
        if data.room is not None or "room" in data.model_fields_set:
            pair.room = data.room
        if data.building is not None or "building" in data.model_fields_set:
            pair.building = data.building
        if data.is_online is not None:
            pair.is_online = data.is_online
        if data.lesson_type is not None:
            pair.lesson_type = data.lesson_type
        if data.notes is not None:
            pair.notes = data.notes

        await self.session.commit()
        return pair

    async def delete_pair(self, pair: SchedulePair) -> None:
        """Delete a single schedule pair."""
        await self.session.delete(pair)
        await self.session.commit()
