"""convert audit_log details to jsonb

Revision ID: 20261128_b2c3d4e5f6a8
Revises: 20261128_a1b2c3d4e5f7
Create Date: 2026-11-28 12:15:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20261128_b2c3d4e5f6a8"
down_revision: str | Sequence[str] | None = "20261128_a1b2c3d4e5f7"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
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


def downgrade() -> None:
    """Downgrade schema."""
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
