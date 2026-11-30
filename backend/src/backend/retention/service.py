"""Data retention service for purging expired tokens, drafts, and audit logs."""

from datetime import timedelta
from typing import Any, cast

from sqlalchemy import delete, select
from sqlalchemy.engine import CursorResult
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth.models import AuditLog, InviteToken, RefreshToken, utc_now
from backend.homework.models import HomeworkDraft
from backend.retention.models import AuditLogArchive


class RetentionService:
    """Service handling expired token/draft cleanups and audit log archival."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def run_cleanup(self, audit_retention_days: int = 180) -> dict[str, int]:
        """Purge expired tokens and drafts, and archive old audit logs."""
        now = utc_now()
        stats: dict[str, int] = {
            "deleted_refresh_tokens": 0,
            "deleted_invite_tokens": 0,
            "deleted_homework_drafts": 0,
            "archived_audit_logs": 0,
        }

        # 1. Delete expired refresh tokens
        del_refresh = cast(
            CursorResult[Any],
            await self.session.execute(
                delete(RefreshToken).where(RefreshToken.expires_at <= now)
            ),
        )
        stats["deleted_refresh_tokens"] = del_refresh.rowcount or 0

        # 2. Delete expired invite tokens
        del_invite = cast(
            CursorResult[Any],
            await self.session.execute(
                delete(InviteToken).where(InviteToken.expires_at <= now)
            ),
        )
        stats["deleted_invite_tokens"] = del_invite.rowcount or 0

        # 3. Delete expired homework drafts
        del_drafts = cast(
            CursorResult[Any],
            await self.session.execute(
                delete(HomeworkDraft).where(HomeworkDraft.expires_at <= now)
            ),
        )
        stats["deleted_homework_drafts"] = del_drafts.rowcount or 0

        # 4. Archive old audit logs
        cutoff = now - timedelta(days=audit_retention_days)
        old_logs_stmt = select(AuditLog).where(AuditLog.created_at < cutoff)
        old_logs_result = await self.session.execute(old_logs_stmt)
        old_logs = old_logs_result.scalars().all()

        if old_logs:
            archive_entries = [
                AuditLogArchive(
                    id=log.id,
                    user_id=log.user_id,
                    event=log.event,
                    details=log.details,
                    ip_address=log.ip_address,
                    created_at=log.created_at,
                    archived_at=now,
                )
                for log in old_logs
            ]
            self.session.add_all(archive_entries)
            await self.session.flush()

            del_audit = cast(
                CursorResult[Any],
                await self.session.execute(
                    delete(AuditLog).where(AuditLog.created_at < cutoff)
                ),
            )
            stats["archived_audit_logs"] = del_audit.rowcount or len(old_logs)

        await self.session.commit()
        return stats
