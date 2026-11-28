"""convert schedule_pairs notes to jsonb

Revision ID: 20261128_a1b2c3d4e5f7
Revises: 20261128_f2a3b4c5d6e7
Create Date: 2026-11-28 12:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20261128_a1b2c3d4e5f7"
down_revision: str | Sequence[str] | None = "20261128_f2a3b4c5d6e7"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
    op.execute(
        sa.text(
            """
            ALTER TABLE schedule_pairs
            ALTER COLUMN notes TYPE jsonb
            USING CASE
                WHEN notes IS NULL OR trim(notes) = '' THEN '[]'::jsonb
                ELSE to_jsonb(string_to_array(notes, ', '))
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


def downgrade() -> None:
    """Downgrade schema."""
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
