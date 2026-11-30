"""Test database indexes existence on critical foreign keys and query fields."""

from typing import Any

from sqlalchemy import inspect
from sqlalchemy.ext.asyncio import AsyncSession


async def test_critical_indexes_exist(db_session: AsyncSession) -> None:
    def _get_indexes(session_sync: Any) -> dict[str, list[str]]:
        inspector = inspect(session_sync.connection())
        return {
            "invite_tokens": [
                idx["name"] for idx in inspector.get_indexes("invite_tokens")
            ],
            "audit_log": [idx["name"] for idx in inspector.get_indexes("audit_log")],
            "refresh_tokens": [
                idx["name"] for idx in inspector.get_indexes("refresh_tokens")
            ],
            "homeworks": [idx["name"] for idx in inspector.get_indexes("homeworks")],
        }

    indexes = await db_session.run_sync(_get_indexes)

    assert "ix_invite_tokens_created_by_user_id" in indexes["invite_tokens"]
    assert "ix_audit_log_created_at" in indexes["audit_log"]
    assert "ix_refresh_tokens_expires_at" in indexes["refresh_tokens"]
    assert "ix_homeworks_created_by_id" in indexes["homeworks"]
