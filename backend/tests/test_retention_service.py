"""Test data retention and cleanup service for expired records and audit archival."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth.models import AuditLog, Group, InviteToken, RefreshToken, User
from backend.config import Settings
from backend.homework.models import HomeworkDraft
from backend.retention.models import AuditLogArchive
from backend.retention.service import RetentionService
from test_auth_api import make_widget_auth_data


@pytest.mark.asyncio
async def test_retention_cleanup_purges_expired_data_and_archives_audit(
    db_session: AsyncSession,
) -> None:
    now = datetime.now(UTC)

    # Setup user and group
    user = User(telegram_id=770088)
    group = Group(name=f"RET-{uuid.uuid4().hex[:6]}")
    db_session.add_all([user, group])
    await db_session.flush()

    # 1. Refresh tokens: expired vs active
    expired_refresh = RefreshToken(
        user_id=user.id,
        token_hash=f"hash-exp-{uuid.uuid4().hex}",
        family_id=uuid.uuid4(),
        expires_at=now - timedelta(days=2),
    )
    active_refresh = RefreshToken(
        user_id=user.id,
        token_hash=f"hash-act-{uuid.uuid4().hex}",
        family_id=uuid.uuid4(),
        expires_at=now + timedelta(days=10),
    )

    # 2. Invite tokens: expired vs active
    expired_invite = InviteToken(
        token_hash=f"inv-exp-{uuid.uuid4().hex}",
        group_id=group.id,
        expires_at=now - timedelta(days=1),
    )
    active_invite = InviteToken(
        token_hash=f"inv-act-{uuid.uuid4().hex}",
        group_id=group.id,
        expires_at=now + timedelta(days=5),
    )

    # 3. Homework drafts: expired vs active
    expired_draft = HomeworkDraft(
        group_id=group.id,
        created_by_id=user.id,
        subject="История",
        description="Черновик 1",
        deadline=now + timedelta(days=1),
        expires_at=now - timedelta(hours=2),
    )
    active_draft = HomeworkDraft(
        group_id=group.id,
        created_by_id=user.id,
        subject="История",
        description="Черновик 2",
        deadline=now + timedelta(days=1),
        expires_at=now + timedelta(hours=2),
    )

    # 4. Audit log: old vs recent
    old_audit = AuditLog(
        user_id=user.id,
        event="LOGIN",
        details={"message": "Old login"},
        created_at=now - timedelta(days=200),
    )
    recent_audit = AuditLog(
        user_id=user.id,
        event="LOGIN",
        details={"message": "Recent login"},
        created_at=now - timedelta(days=5),
    )

    db_session.add_all(
        [
            expired_refresh,
            active_refresh,
            expired_invite,
            active_invite,
            expired_draft,
            active_draft,
            old_audit,
            recent_audit,
        ]
    )
    await db_session.commit()

    service = RetentionService(session=db_session)
    stats = await service.run_cleanup(audit_retention_days=180)

    assert stats["deleted_refresh_tokens"] >= 1
    assert stats["deleted_invite_tokens"] >= 1
    assert stats["deleted_homework_drafts"] >= 1
    assert stats["archived_audit_logs"] >= 1

    # Verify active records remained
    assert (await db_session.get(RefreshToken, active_refresh.id)) is not None
    assert (await db_session.get(RefreshToken, expired_refresh.id)) is None

    assert (await db_session.get(InviteToken, active_invite.id)) is not None
    assert (await db_session.get(InviteToken, expired_invite.id)) is None

    assert (await db_session.get(HomeworkDraft, active_draft.id)) is not None
    assert (await db_session.get(HomeworkDraft, expired_draft.id)) is None

    assert (await db_session.get(AuditLog, recent_audit.id)) is not None
    assert (await db_session.get(AuditLog, old_audit.id)) is None

    # Verify old audit log was moved to archive
    archived_stmt = select(AuditLogArchive).where(AuditLogArchive.id == old_audit.id)
    archived = (await db_session.execute(archived_stmt)).scalar_one_or_none()
    assert archived is not None
    assert archived.event == "LOGIN"


@pytest.mark.asyncio
async def test_admin_retention_cleanup_api(
    client: AsyncClient, test_settings: Settings
) -> None:
    test_settings.admin_telegram_ids = "889900"
    admin_login = await client.post(
        "/auth/telegram/widget",
        json=make_widget_auth_data(
            telegram_id=889900, bot_token=test_settings.telegram_bot_token
        ),
    )
    assert admin_login.status_code == 200
    token = admin_login.json()["access_token"]

    response = await client.post(
        "/auth/admin/retention/cleanup?audit_retention_days=90",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert response.status_code == 200
    stats = response.json()
    assert "deleted_refresh_tokens" in stats
    assert "deleted_invite_tokens" in stats
    assert "deleted_homework_drafts" in stats
    assert "archived_audit_logs" in stats
