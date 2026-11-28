"""add deleted_at to groups for soft delete

Revision ID: 20261128_c3d4e5f6a7b9
Revises: 20261128_b2c3d4e5f6a8
Create Date: 2026-11-28 12:30:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20261128_c3d4e5f6a7b9"
down_revision: str | Sequence[str] | None = "20261128_b2c3d4e5f6a8"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column(
        "groups",
        sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index(
        op.f("ix_groups_deleted_at"),
        "groups",
        ["deleted_at"],
        unique=False,
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index(op.f("ix_groups_deleted_at"), table_name="groups")
    op.drop_column("groups", "deleted_at")
