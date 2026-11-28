"""create group_elders table for multi-group elders

Revision ID: 20261128_d4e5f6a7b8ca
Revises: 20261128_c3d4e5f6a7b9
Create Date: 2026-11-28 12:45:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20261128_d4e5f6a7b8ca"
down_revision: str | Sequence[str] | None = "20261128_c3d4e5f6a7b9"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table(
        "group_elders",
        sa.Column("id", sa.UUID(), nullable=False),
        sa.Column("group_id", sa.UUID(), nullable=False),
        sa.Column("user_id", sa.UUID(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["group_id"],
            ["groups.id"],
            name=op.f("fk_group_elders_group_id_groups"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_group_elders_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_group_elders")),
        sa.UniqueConstraint(
            "group_id", "user_id", name="uq_group_elders_group_id_user_id"
        ),
    )
    op.create_index(
        op.f("ix_group_elders_group_id"),
        "group_elders",
        ["group_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_group_elders_user_id"),
        "group_elders",
        ["user_id"],
        unique=False,
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index(op.f("ix_group_elders_user_id"), table_name="group_elders")
    op.drop_index(op.f("ix_group_elders_group_id"), table_name="group_elders")
    op.drop_table("group_elders")
