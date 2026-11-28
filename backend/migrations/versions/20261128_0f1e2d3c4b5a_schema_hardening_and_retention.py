"""consolidate schema hardening, retention and admin bootstrap

This revision squashes every migration authored in the integration branch into
one step on top of ``c3d4e5f6a7b8``. It keeps the data conversions that are
required when upgrading an existing database (notes/details to JSONB, invite
expiry backfill, legacy day/time normalization) but drops the intermediate
create-and-replace churn.

Revision ID: 20261128_0f1e2d3c4b5a
Revises: c3d4e5f6a7b8
Create Date: 2026-11-28 18:00:00.000000

"""

# ruff: noqa: RUF001, S608

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "20261128_0f1e2d3c4b5a"
down_revision: str | Sequence[str] | None = "c3d4e5f6a7b8"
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
    # Cross-group helpers and elders.
    for table in ("group_helpers", "group_elders"):
        op.create_table(
            table,
            sa.Column("id", sa.UUID(), nullable=False),
            sa.Column("group_id", sa.UUID(), nullable=False),
            sa.Column("user_id", sa.UUID(), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.ForeignKeyConstraint(
                ["group_id"],
                ["groups.id"],
                name=op.f(f"fk_{table}_group_id_groups"),
                ondelete="CASCADE",
            ),
            sa.ForeignKeyConstraint(
                ["user_id"],
                ["users.id"],
                name=op.f(f"fk_{table}_user_id_users"),
                ondelete="CASCADE",
            ),
            sa.PrimaryKeyConstraint("id", name=op.f(f"pk_{table}")),
            sa.UniqueConstraint(
                "group_id",
                "user_id",
                name=op.f(f"uq_{table}_group_id_user_id"),
            ),
        )
        op.create_index(op.f(f"ix_{table}_group_id"), table, ["group_id"], unique=False)
        op.create_index(op.f(f"ix_{table}_user_id"), table, ["user_id"], unique=False)

    # Group soft delete and per-active-group name uniqueness.
    op.add_column(
        "groups",
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index(
        op.f("ix_groups_deleted_at"), "groups", ["deleted_at"], unique=False
    )
    op.drop_index("ix_groups_name", table_name="groups")
    op.create_index(op.f("ix_groups_name"), "groups", ["name"], unique=False)
    op.create_index(
        "uq_groups_university_name",
        "groups",
        [sa.text("COALESCE(university, '')"), "name"],
        unique=True,
        postgresql_where=sa.text("deleted_at IS NULL"),
    )

    # Bootstrap admins can be revoked when their Telegram ID is delisted.
    op.add_column(
        "users",
        sa.Column(
            "is_bootstrap_admin",
            sa.Boolean(),
            server_default=sa.false(),
            nullable=False,
        ),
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

    # Invite expiry.
    op.add_column(
        "invite_tokens",
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.execute("UPDATE invite_tokens SET expires_at = created_at + interval '7 days'")
    op.alter_column("invite_tokens", "expires_at", nullable=False)
    op.create_index(
        op.f("ix_invite_tokens_expires_at"),
        "invite_tokens",
        ["expires_at"],
        unique=False,
    )
    op.create_index(
        op.f("ix_invite_tokens_created_by_user_id"),
        "invite_tokens",
        ["created_by_user_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_invite_tokens_group_id"),
        "invite_tokens",
        ["group_id"],
        unique=False,
    )

    # Audit archive.
    op.create_table(
        "audit_log_archive",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("user_id", sa.UUID(), nullable=True),
        sa.Column("event", sa.String(length=64), nullable=False),
        sa.Column(
            "details",
            sa.JSON().with_variant(
                postgresql.JSONB(astext_type=sa.Text()), "postgresql"
            ),
            nullable=True,
        ),
        sa.Column("ip_address", sa.String(length=64), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_audit_log_archive_created_at",
        "audit_log_archive",
        ["created_at"],
        unique=False,
    )
    op.create_index(
        "ix_audit_log_archive_event",
        "audit_log_archive",
        ["event"],
        unique=False,
    )
    op.create_index(
        "ix_audit_log_archive_user_id",
        "audit_log_archive",
        ["user_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_audit_log_created_at"), "audit_log", ["created_at"], unique=False
    )
    op.create_index(
        op.f("ix_audit_log_user_id"), "audit_log", ["user_id"], unique=False
    )
    op.create_index(
        op.f("ix_refresh_tokens_expires_at"),
        "refresh_tokens",
        ["expires_at"],
        unique=False,
    )
    op.create_index(
        op.f("ix_homeworks_created_by_id"),
        "homeworks",
        ["created_by_id"],
        unique=False,
    )

    # Structured notes and audit details.
    op.execute(
        sa.text(
            """
            ALTER TABLE schedule_pairs
            ALTER COLUMN notes TYPE jsonb
            USING CASE
                WHEN notes IS NULL OR trim(notes) = '' THEN '[]'::jsonb
                ELSE to_jsonb(
                    array_remove(regexp_split_to_array(notes, '\\s*,\\s*'), '')
                )
            END
            """
        )
    )
    op.alter_column(
        "schedule_pairs",
        "notes",
        server_default="[]",
        nullable=False,
    )
    op.execute(
        sa.text(
            """
            ALTER TABLE audit_log
            ALTER COLUMN details TYPE jsonb
            USING CASE
                WHEN details IS NULL THEN NULL
                WHEN details ~ '^\\s*(\\{|\\[)' THEN details::jsonb
                ELSE jsonb_build_object('message', details)
            END
            """
        )
    )

    # Schedule canonical values and slot uniqueness (NULL subgroup included).
    _normalize_existing_rows()
    op.drop_constraint("uq_schedule_pair_slot", "schedule_pairs", type_="unique")
    op.create_unique_constraint(
        "uq_schedule_pair_slot",
        "schedule_pairs",
        ["group_id", "day_of_week", "pair_number", "week_parity", "subgroup"],
        postgresql_nulls_not_distinct=True,
    )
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
    op.create_check_constraint(
        "subgroup",
        "schedule_pairs",
        "subgroup IS NULL OR subgroup IN (1, 2)",
    )
    op.create_check_constraint(
        "schedule_pairs_time_order",
        "schedule_pairs",
        "start_time < end_time",
    )

    # Homework subgroup validation.
    op.create_check_constraint(
        "subgroup",
        "homeworks",
        "subgroup IS NULL OR subgroup IN (1, 2)",
    )
    op.create_check_constraint(
        "subgroup",
        "homework_drafts",
        "subgroup IS NULL OR subgroup IN (1, 2)",
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_constraint("subgroup", "homework_drafts", type_="check")
    op.drop_constraint("subgroup", "homeworks", type_="check")

    for name in (
        "schedule_pairs_time_order",
        "subgroup",
        "lesson_type",
        "week_parity",
        "end_time",
        "start_time",
        "day_of_week",
    ):
        op.drop_constraint(name, "schedule_pairs", type_="check")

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

    op.execute(
        sa.text(
            """
            ALTER TABLE audit_log
            ALTER COLUMN details TYPE text
            USING CASE
                WHEN details IS NULL THEN NULL
                WHEN jsonb_typeof(details) = 'object' AND details ? 'message'
                    THEN details->>'message'
                ELSE details::text
            END
            """
        )
    )
    op.execute(sa.text("ALTER TABLE schedule_pairs ADD COLUMN notes_text text"))
    op.execute(
        sa.text(
            """
            UPDATE schedule_pairs
            SET notes_text = (
                SELECT string_agg(elem, ', ')
                FROM jsonb_array_elements_text(notes) AS elem
            )
            WHERE notes IS NOT NULL AND jsonb_array_length(notes) > 0
            """
        )
    )
    op.execute(sa.text("ALTER TABLE schedule_pairs DROP COLUMN notes"))
    op.execute(sa.text("ALTER TABLE schedule_pairs RENAME COLUMN notes_text TO notes"))

    op.drop_index(op.f("ix_homeworks_created_by_id"), table_name="homeworks")
    op.drop_index(op.f("ix_refresh_tokens_expires_at"), table_name="refresh_tokens")
    op.drop_index(op.f("ix_audit_log_user_id"), table_name="audit_log")
    op.drop_index(op.f("ix_audit_log_created_at"), table_name="audit_log")
    op.drop_table("audit_log_archive")
    op.drop_index(op.f("ix_invite_tokens_group_id"), table_name="invite_tokens")
    op.drop_index(
        op.f("ix_invite_tokens_created_by_user_id"), table_name="invite_tokens"
    )
    op.drop_index(op.f("ix_invite_tokens_expires_at"), table_name="invite_tokens")
    op.drop_column("invite_tokens", "expires_at")

    op.drop_index(op.f("ix_users_group_id"), table_name="users")
    op.drop_constraint("subgroup_number", "users", type_="check")
    op.drop_constraint("role", "users", type_="check")
    op.drop_column("users", "is_bootstrap_admin")

    op.drop_index("uq_groups_university_name", table_name="groups")
    op.drop_index(op.f("ix_groups_name"), table_name="groups")
    op.create_index("ix_groups_name", "groups", ["name"], unique=True)
    op.drop_index(op.f("ix_groups_deleted_at"), table_name="groups")
    op.drop_column("groups", "deleted_at")

    op.drop_index(op.f("ix_group_elders_user_id"), table_name="group_elders")
    op.drop_index(op.f("ix_group_elders_group_id"), table_name="group_elders")
    op.drop_table("group_elders")
    op.drop_index(op.f("ix_group_helpers_user_id"), table_name="group_helpers")
    op.drop_index(op.f("ix_group_helpers_group_id"), table_name="group_helpers")
    op.drop_table("group_helpers")
