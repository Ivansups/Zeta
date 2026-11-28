"""add invite expiry

Revision ID: 20261128_a7b8c9d0e1f2
Revises: d4e5f6a7b8c9
Create Date: 2026-11-28 10:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "20261128_a7b8c9d0e1f2"
down_revision: str | Sequence[str] | None = "d4e5f6a7b8c9"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema: every invite link now has a hard expiry date."""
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


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index(op.f("ix_invite_tokens_expires_at"), table_name="invite_tokens")
    op.drop_column("invite_tokens", "expires_at")
