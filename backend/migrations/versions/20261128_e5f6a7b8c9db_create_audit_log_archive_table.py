"""create audit_log_archive table

Revision ID: 20261128_e5f6a7b8c9db
Revises: 20261128_d4e5f6a7b8ca
Create Date: 2026-11-28 13:00:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "20261128_e5f6a7b8c9db"
down_revision: str | Sequence[str] | None = "20261128_d4e5f6a7b8ca"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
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


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index("ix_audit_log_archive_user_id", table_name="audit_log_archive")
    op.drop_index("ix_audit_log_archive_event", table_name="audit_log_archive")
    op.drop_index("ix_audit_log_archive_created_at", table_name="audit_log_archive")
    op.drop_table("audit_log_archive")
