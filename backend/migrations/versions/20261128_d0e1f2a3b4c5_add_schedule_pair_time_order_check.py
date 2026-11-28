"""add schedule pair time order check constraint

Revision ID: 20261128_d0e1f2a3b4c5
Revises: 20261128_c9d0e1f2a3b4
Create Date: 2026-11-28 11:15:00.000000

"""

from collections.abc import Sequence

from alembic import op

revision: str = "20261128_d0e1f2a3b4c5"
down_revision: str | Sequence[str] | None = "20261128_c9d0e1f2a3b4"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_check_constraint(
        "schedule_pairs_time_order",
        "schedule_pairs",
        "start_time < end_time",
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_constraint("schedule_pairs_time_order", "schedule_pairs", type_="check")
