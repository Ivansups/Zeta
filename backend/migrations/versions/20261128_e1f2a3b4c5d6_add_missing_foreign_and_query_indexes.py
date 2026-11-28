"""add missing foreign key and query indexes

Revision ID: 20261128_e1f2a3b4c5d6
Revises: 20261128_d0e1f2a3b4c5
Create Date: 2026-11-28 11:30:00.000000

"""

from collections.abc import Sequence

from alembic import op

revision: str = "20261128_e1f2a3b4c5d6"
down_revision: str | Sequence[str] | None = "20261128_d0e1f2a3b4c5"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Upgrade schema."""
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
    op.create_index(
        op.f("ix_audit_log_created_at"),
        "audit_log",
        ["created_at"],
        unique=False,
    )
    op.create_index(
        op.f("ix_audit_log_user_id"),
        "audit_log",
        ["user_id"],
        unique=False,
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


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_index(op.f("ix_homeworks_created_by_id"), table_name="homeworks")
    op.drop_index(op.f("ix_refresh_tokens_expires_at"), table_name="refresh_tokens")
    op.drop_index(op.f("ix_audit_log_user_id"), table_name="audit_log")
    op.drop_index(op.f("ix_audit_log_created_at"), table_name="audit_log")
    op.drop_index(op.f("ix_invite_tokens_group_id"), table_name="invite_tokens")
    op.drop_index(
        op.f("ix_invite_tokens_created_by_user_id"), table_name="invite_tokens"
    )
