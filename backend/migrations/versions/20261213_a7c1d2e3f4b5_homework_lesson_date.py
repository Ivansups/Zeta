"""add homework lesson date

Revision ID: a7c1d2e3f4b5
Revises: f6a7b8c9d0e1
Create Date: 2026-12-13 12:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "a7c1d2e3f4b5"
down_revision: str | Sequence[str] | None = "f6a7b8c9d0e1"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema: remember which lesson a homework was given at."""
    op.add_column("homeworks", sa.Column("lesson_date", sa.Date(), nullable=True))


def downgrade() -> None:
    """Downgrade schema: drop the homework lesson date."""
    op.drop_column("homeworks", "lesson_date")
