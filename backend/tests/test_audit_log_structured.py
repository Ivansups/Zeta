"""Test structured JSONB details in audit_log."""

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth.models import AuditLog


@pytest.mark.asyncio
async def test_audit_log_structured_jsonb_details_filtering(
    db_session: AsyncSession,
) -> None:
    log1 = AuditLog(
        user_id=None,
        event="LOGIN",
        details={"action": "login", "telegram_id": 998877, "ip": "127.0.0.1"},
    )
    log2 = AuditLog(
        user_id=None,
        event="LOGIN",
        details={"action": "login", "telegram_id": 112233, "ip": "10.0.0.1"},
    )
    db_session.add_all([log1, log2])
    await db_session.commit()

    # Filter using structured JSON key
    stmt = select(AuditLog).where(
        AuditLog.details["telegram_id"].as_integer() == 998877
    )
    res = await db_session.execute(stmt)
    found = res.scalars().all()

    assert len(found) == 1
    assert found[0].id == log1.id
    assert found[0].details == {
        "action": "login",
        "telegram_id": 998877,
        "ip": "127.0.0.1",
    }
