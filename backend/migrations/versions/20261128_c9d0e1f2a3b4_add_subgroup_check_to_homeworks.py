"""add subgroup check to homeworks and drafts

Revision ID: 20261128_c9d0e1f2a3b4
Revises: 20261128_b8c9d0e1f2a3
Create Date: 2026-11-28 11:00:00.000000

"""

from collections.abc import Sequence

from alembic import op

revision: str = "20261128_c9d0e1f2a3b4"
down_revision: str | Sequence[str] | None = "20261128_b8c9d0e1f2a3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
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
