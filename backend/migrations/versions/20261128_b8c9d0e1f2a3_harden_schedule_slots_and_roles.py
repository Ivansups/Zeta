"""harden schedule slots and user roles

Normalizes existing rows to the canonical day/time form, tightens the slot
uniqueness key (a slot is unique regardless of the subject name) and adds
CHECK constraints so invalid values cannot reach the database at all.

Revision ID: 20261128_b8c9d0e1f2a3
Revises: 20261128_a7b8c9d0e1f2
Create Date: 2026-11-28 10:30:00.000000

"""

# ruff: noqa: RUF001, S608

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20261128_b8c9d0e1f2a3"
down_revision: str | Sequence[str] | None = "20261128_a7b8c9d0e1f2"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_DAY_MAP = {
    "понедельник": "Понедельник",
    "пн": "Понедельник",
    "пн.": "Понедельник",
    "monday": "Понедельник",
    "вторник": "Вторник",
    "вт": "Вторник",
    "вт.": "Вторник",
    "tuesday": "Вторник",
    "среда": "Среда",
    "ср": "Среда",
    "ср.": "Среда",
    "wednesday": "Среда",
    "четверг": "Четверг",
    "чт": "Четверг",
    "чт.": "Четверг",
    "thursday": "Четверг",
    "пятница": "Пятница",
    "пт": "Пятница",
    "пт.": "Пятница",
    "friday": "Пятница",
    "суббота": "Суббота",
    "сб": "Суббота",
    "сб.": "Суббота",
    "saturday": "Суббота",
    "воскресенье": "Воскресенье",
    "вс": "Воскресенье",
    "вс.": "Воскресенье",
    "sunday": "Воскресенье",
}


def _normalize_existing_rows() -> None:
    for raw, canonical in _DAY_MAP.items():
        op.execute(
            sa.text(
                "UPDATE schedule_pairs SET day_of_week = :canonical "
                "WHERE lower(trim(day_of_week)) = :raw"
            ).bindparams(canonical=canonical, raw=raw)
        )

    for column in ("start_time", "end_time"):
        op.execute(
            sa.text(
                f"""
                UPDATE schedule_pairs
                SET {column} =
                    lpad(split_part(replace({column}, '.', ':'), ':', 1), 2, '0')
                    || ':'
                    || substr(split_part(replace({column}, '.', ':'), ':', 2), 1, 2)
                """
            )
        )


def upgrade() -> None:
    """Upgrade schema."""
    _normalize_existing_rows()

    op.drop_constraint("uq_schedule_pair_slot", "schedule_pairs", type_="unique")
    op.create_unique_constraint(
        "uq_schedule_pair_slot",
        "schedule_pairs",
        ["group_id", "day_of_week", "pair_number", "week_parity", "subgroup"],
    )

    op.create_check_constraint(
        "role",
        "users",
        "role IN ('admin', 'elder', 'helper', 'curator', 'student')",
    )
    op.create_check_constraint(
        "subgroup_number",
        "users",
        "subgroup_number IS NULL OR subgroup_number IN (1, 2)",
    )
    op.create_index(op.f("ix_users_group_id"), "users", ["group_id"], unique=False)
    op.create_check_constraint(
        "day_of_week",
        "schedule_pairs",
        "day_of_week IN ('Понедельник', 'Вторник', 'Среда', 'Четверг', "
        "'Пятница', 'Суббота', 'Воскресенье')",
    )
    op.create_check_constraint(
        "start_time",
        "schedule_pairs",
        "start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'",
    )
    op.create_check_constraint(
        "end_time",
        "schedule_pairs",
        "end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'",
    )
    op.create_check_constraint(
        "week_parity",
        "schedule_pairs",
        "week_parity IN ('both', 'numerator', 'denominator')",
    )
    op.create_check_constraint(
        "lesson_type",
        "schedule_pairs",
        "lesson_type IN ('lecture', 'practice', 'lab', 'seminar', 'other')",
    )


def downgrade() -> None:
    """Downgrade schema."""
    for name in ("lesson_type", "week_parity", "end_time", "start_time", "day_of_week"):
        op.drop_constraint(name, "schedule_pairs", type_="check")
    op.drop_index(op.f("ix_users_group_id"), table_name="users")
    op.drop_constraint("subgroup_number", "users", type_="check")
    op.drop_constraint("role", "users", type_="check")

    op.drop_constraint("uq_schedule_pair_slot", "schedule_pairs", type_="unique")
    op.create_unique_constraint(
        "uq_schedule_pair_slot",
        "schedule_pairs",
        [
            "group_id",
            "day_of_week",
            "pair_number",
            "week_parity",
            "subgroup",
            "subject",
        ],
    )
