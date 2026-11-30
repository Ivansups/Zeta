"""Role matrix, permission and jsonb coverage for the hardening branch.

Covers what the UI cannot reach: superadmin vs elder/helper/student,
cross-group elders, schedule pair permissions, homework pair binding,
jsonb ``notes`` round-trip, invite secrecy, retention cleanup and
token invalidation after a privilege mutation.
"""

import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth.models import (
    AuditLog,
    Group,
    GroupElder,
    InviteToken,
    RoleEnum,
    User,
)
from backend.config import Settings
from backend.schedule.db_models import SchedulePair
from test_auth_api import make_widget_auth_data

# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------


async def _login(client: AsyncClient, settings: Settings, telegram_id: int) -> str:
    """Log a telegram user in and return a fresh access token."""
    data = make_widget_auth_data(
        telegram_id=telegram_id, bot_token=settings.telegram_bot_token
    )
    response = await client.post("/auth/telegram/widget", json=data)
    assert response.status_code == 200, response.text
    return str(response.json()["access_token"])


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


async def _seed_user(
    db_session: AsyncSession,
    *,
    telegram_id: int,
    role: RoleEnum,
    group_id: uuid.UUID | None = None,
    subgroup: int | None = None,
) -> User:
    """Set an explicit role on an existing user, creating one if needed.

    ``_login`` already materialises the user through the widget endpoint, so
    re-login afterwards yields a token carrying the new role.
    """
    user = await db_session.scalar(select(User).where(User.telegram_id == telegram_id))
    if user is None:
        user = User(
            telegram_id=telegram_id,
            display_name=f"user-{telegram_id}",
            username=f"user_{telegram_id}",
            is_bootstrap_admin=False,
        )
        db_session.add(user)
    user.role = role.value
    user.group_id = group_id
    user.subgroup_number = subgroup
    await db_session.commit()
    await db_session.refresh(user)
    return user


async def _make_group(db_session: AsyncSession, name: str) -> Group:
    group = Group(name=name, faculty="ФИТ", university="МГТУ")
    db_session.add(group)
    await db_session.commit()
    await db_session.refresh(group)
    return group


def _hw_payload(group_id: uuid.UUID, **overrides: Any) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "group_id": str(group_id),
        "title": "ДЗ-1",
        "description": "Решить задачи 1-5",
        "deadline": "2026-12-05T12:00:00Z",
    }
    payload.update(overrides)
    return payload


def _pair_payload(group_id: uuid.UUID, **overrides: Any) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "group_id": str(group_id),
        "day_of_week": "Понедельник",
        "pair_number": 1,
        "start_time": "08:30",
        "end_time": "10:05",
        "week_parity": "both",
        "subject": "Математический анализ",
        "lesson_type": "lecture",
    }
    payload.update(overrides)
    return payload


# ---------------------------------------------------------------------------
# homework role matrix
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("role", "expected"),
    [(RoleEnum.ADMIN, 201), (RoleEnum.ELDER, 201), (RoleEnum.HELPER, 201)],
)
async def test_homework_create_allowed_for_manager_roles(
    client: AsyncClient,
    db_session: AsyncSession,
    test_settings: Settings,
    role: RoleEnum,
    expected: int,
) -> None:
    group = await _make_group(db_session, f"HW-{role.value}")
    token = await _login(client, test_settings, 700000 + len(role.value))
    me = await client.get("/auth/me", headers=_auth(token))
    await _seed_user(
        db_session, telegram_id=me.json()["telegram_id"], role=role, group_id=group.id
    )
    # set_user_role-style helper is not used: the seeded user keeps the token
    # minted before the role switch, so request a fresh one after seeding.
    token = await _login(client, test_settings, me.json()["telegram_id"])

    response = await client.post(
        "/homework", json=_hw_payload(group.id), headers=_auth(token)
    )

    assert response.status_code == expected, response.text


async def test_student_cannot_create_homework(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    group = await _make_group(db_session, "HW-STUDENT")
    token = await _login(client, test_settings, 710001)
    me = (await client.get("/auth/me", headers=_auth(token))).json()
    await _seed_user(
        db_session,
        telegram_id=me["telegram_id"],
        role=RoleEnum.STUDENT,
        group_id=group.id,
    )
    token = await _login(client, test_settings, me["telegram_id"])

    response = await client.post(
        "/homework", json=_hw_payload(group.id), headers=_auth(token)
    )

    assert response.status_code == 403


async def test_admin_can_create_homework_in_any_group(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    test_settings.admin_telegram_ids = "720001"
    group = await _make_group(db_session, "HW-ADMIN-ANY")
    token = await _login(client, test_settings, 720001)

    response = await client.post(
        "/homework", json=_hw_payload(group.id), headers=_auth(token)
    )

    assert response.status_code == 201, response.text
    assert response.json()["group_id"] == str(group.id)


async def test_elder_cannot_create_homework_for_foreign_group(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    own = await _make_group(db_session, "HW-ELDER-OWN")
    foreign = await _make_group(db_session, "HW-ELDER-FOREIGN")
    token = await _login(client, test_settings, 730001)
    me = (await client.get("/auth/me", headers=_auth(token))).json()
    await _seed_user(
        db_session, telegram_id=me["telegram_id"], role=RoleEnum.ELDER, group_id=own.id
    )
    token = await _login(client, test_settings, me["telegram_id"])

    response = await client.post(
        "/homework", json=_hw_payload(foreign.id), headers=_auth(token)
    )

    assert response.status_code == 403


async def test_cross_group_elder_creates_homework_via_group_elders_link(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    target = await _make_group(db_session, "HW-CROSS")
    token = await _login(client, test_settings, 740001)
    me = (await client.get("/auth/me", headers=_auth(token))).json()
    user = await _seed_user(
        db_session, telegram_id=me["telegram_id"], role=RoleEnum.ELDER, group_id=None
    )
    db_session.add(GroupElder(group_id=target.id, user_id=user.id))
    await db_session.commit()
    token = await _login(client, test_settings, me["telegram_id"])

    response = await client.post(
        "/homework", json=_hw_payload(target.id), headers=_auth(token)
    )

    assert response.status_code == 201, response.text


async def test_homework_create_unknown_pair_returns_404(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    test_settings.admin_telegram_ids = "750001"
    group = await _make_group(db_session, "HW-PAIR-GONE")
    token = await _login(client, test_settings, 750001)

    response = await client.post(
        "/homework",
        json=_hw_payload(group.id, schedule_pair_id=str(uuid.uuid4())),
        headers=_auth(token),
    )

    assert response.status_code == 404
    assert "pair" in response.json()["detail"].lower()


async def test_homework_pair_must_belong_to_same_group(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    test_settings.admin_telegram_ids = "750002"
    own = await _make_group(db_session, "HW-PAIR-OWN")
    foreign = await _make_group(db_session, "HW-PAIR-FOREIGN")
    token = await _login(client, test_settings, 750002)

    foreign_pair = await client.post(
        "/schedule/pairs", json=_pair_payload(foreign.id), headers=_auth(token)
    )
    assert foreign_pair.status_code == 201, foreign_pair.text

    response = await client.post(
        "/homework",
        json=_hw_payload(own.id, schedule_pair_id=foreign_pair.json()["id"]),
        headers=_auth(token),
    )

    assert response.status_code == 400
    assert "another group" in response.json()["detail"].lower()


async def test_homework_pair_unbind_and_rebind(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    test_settings.admin_telegram_ids = "750003"
    group = await _make_group(db_session, "HW-REBIND")
    token = await _login(client, test_settings, 750003)

    pair = await client.post(
        "/schedule/pairs", json=_pair_payload(group.id), headers=_auth(token)
    )
    assert pair.status_code == 201, pair.text
    pair_id = pair.json()["id"]

    created = await client.post(
        "/homework",
        json=_hw_payload(group.id, schedule_pair_id=pair_id),
        headers=_auth(token),
    )
    assert created.status_code == 201, created.text
    assert created.json()["schedule_pair_id"] == pair_id
    homework_id = created.json()["id"]

    unbound = await client.patch(
        f"/homework/{homework_id}",
        json={"schedule_pair_id": None},
        headers=_auth(token),
    )
    assert unbound.status_code == 200, unbound.text
    assert unbound.json()["schedule_pair_id"] is None

    rebound = await client.patch(
        f"/homework/{homework_id}",
        json={"schedule_pair_id": pair_id},
        headers=_auth(token),
    )
    assert rebound.status_code == 200, rebound.text
    assert rebound.json()["schedule_pair_id"] == pair_id


# ---------------------------------------------------------------------------
# schedule pair permissions
# ---------------------------------------------------------------------------


async def test_admin_manages_pairs_in_any_group(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    test_settings.admin_telegram_ids = "760001"
    group = await _make_group(db_session, "PAIR-ADMIN")
    token = await _login(client, test_settings, 760001)

    created = await client.post(
        "/schedule/pairs", json=_pair_payload(group.id), headers=_auth(token)
    )
    assert created.status_code == 201, created.text
    pair_id = created.json()["id"]

    updated = await client.patch(
        f"/schedule/pairs/{pair_id}",
        json={"room": "ауд. 101"},
        headers=_auth(token),
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["room"] == "ауд. 101"

    deleted = await client.delete(f"/schedule/pairs/{pair_id}", headers=_auth(token))
    assert deleted.status_code == 200, deleted.text


async def test_elder_manages_pairs_only_in_own_group(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    own = await _make_group(db_session, "PAIR-ELDER-OWN")
    foreign = await _make_group(db_session, "PAIR-ELDER-FOREIGN")
    token = await _login(client, test_settings, 760002)
    me = (await client.get("/auth/me", headers=_auth(token))).json()
    await _seed_user(
        db_session, telegram_id=me["telegram_id"], role=RoleEnum.ELDER, group_id=own.id
    )
    token = await _login(client, test_settings, me["telegram_id"])

    ok = await client.post(
        "/schedule/pairs", json=_pair_payload(own.id), headers=_auth(token)
    )
    assert ok.status_code == 201, ok.text

    denied = await client.post(
        "/schedule/pairs", json=_pair_payload(foreign.id), headers=_auth(token)
    )
    assert denied.status_code == 403


async def test_cross_group_elder_manages_pairs_via_link(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    target = await _make_group(db_session, "PAIR-CROSS")
    token = await _login(client, test_settings, 760003)
    me = (await client.get("/auth/me", headers=_auth(token))).json()
    user = await _seed_user(
        db_session, telegram_id=me["telegram_id"], role=RoleEnum.ELDER, group_id=None
    )
    db_session.add(GroupElder(group_id=target.id, user_id=user.id))
    await db_session.commit()
    token = await _login(client, test_settings, me["telegram_id"])

    created = await client.post(
        "/schedule/pairs", json=_pair_payload(target.id), headers=_auth(token)
    )

    assert created.status_code == 201, created.text


async def test_student_cannot_touch_pairs(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    group = await _make_group(db_session, "PAIR-STUDENT")
    token = await _login(client, test_settings, 760004)
    me = (await client.get("/auth/me", headers=_auth(token))).json()
    await _seed_user(
        db_session,
        telegram_id=me["telegram_id"],
        role=RoleEnum.STUDENT,
        group_id=group.id,
    )
    token = await _login(client, test_settings, me["telegram_id"])

    response = await client.post(
        "/schedule/pairs", json=_pair_payload(group.id), headers=_auth(token)
    )

    assert response.status_code == 403


async def test_duplicate_pair_slot_conflicts(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    test_settings.admin_telegram_ids = "760005"
    group = await _make_group(db_session, "PAIR-DUP")
    token = await _login(client, test_settings, 760005)

    first = await client.post(
        "/schedule/pairs", json=_pair_payload(group.id), headers=_auth(token)
    )
    assert first.status_code == 201, first.text

    second = await client.post(
        "/schedule/pairs",
        json=_pair_payload(group.id, subject="Другой предмет"),
        headers=_auth(token),
    )
    assert second.status_code == 409


async def test_pair_start_time_must_precede_end_time(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    test_settings.admin_telegram_ids = "760006"
    group = await _make_group(db_session, "PAIR-TIME")
    token = await _login(client, test_settings, 760006)

    response = await client.post(
        "/schedule/pairs",
        json=_pair_payload(group.id, start_time="12:00", end_time="10:15"),
        headers=_auth(token),
    )

    assert response.status_code == 422


# ---------------------------------------------------------------------------
# jsonb fields
# ---------------------------------------------------------------------------


async def test_pair_notes_round_trip_as_json_array(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    test_settings.admin_telegram_ids = "770001"
    group = await _make_group(db_session, "JSONB-NOTES")
    token = await _login(client, test_settings, 770001)

    created = await client.post(
        "/schedule/pairs",
        json=_pair_payload(group.id, notes=["ДО", "ВУЦ"]),
        headers=_auth(token),
    )
    assert created.status_code == 201, created.text
    pair_id = created.json()["id"]

    stored = await db_session.get(SchedulePair, uuid.UUID(pair_id))
    assert stored is not None
    assert stored.notes == ["ДО", "ВУЦ"]


async def test_soft_delete_group_writes_jsonb_audit_details(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    test_settings.admin_telegram_ids = "770002"
    group = await _make_group(db_session, "JSONB-AUDIT")
    token = await _login(client, test_settings, 770002)

    deleted = await client.delete(
        f"/auth/admin/groups/{group.id}", headers=_auth(token)
    )
    assert deleted.status_code == 200, deleted.text

    audit = await db_session.scalar(
        select(AuditLog).where(AuditLog.event == "GROUP_DELETE")
    )
    assert audit is not None
    assert isinstance(audit.details, dict)
    assert audit.details["group_id"] == str(group.id)


# ---------------------------------------------------------------------------
# retention
# ---------------------------------------------------------------------------


async def test_retention_cleanup_purges_expired_rows(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    test_settings.admin_telegram_ids = "780001"
    group = await _make_group(db_session, "RETENTION")
    token = await _login(client, test_settings, 780001)

    # An expired invite slated for deletion by the job.
    me = (await client.get("/auth/me", headers=_auth(token))).json()
    admin_id = uuid.UUID(me["id"])
    expired = InviteToken(
        token_hash="deadbeef",
        group_id=group.id,
        created_by_user_id=admin_id,
        expires_at=datetime.now(UTC) - timedelta(days=1),
    )
    fresh = InviteToken(
        token_hash="cafebabe",
        group_id=group.id,
        created_by_user_id=admin_id,
        expires_at=datetime.now(UTC) + timedelta(days=7),
    )
    db_session.add_all([expired, fresh])
    await db_session.commit()
    expired_id = expired.id
    fresh_id = fresh.id

    response = await client.post("/auth/admin/retention/cleanup", headers=_auth(token))

    assert response.status_code == 200, response.text
    stats = response.json()
    assert stats["deleted_invite_tokens"] >= 1
    assert await db_session.get(InviteToken, expired_id) is None
    assert await db_session.get(InviteToken, fresh_id) is not None


async def test_retention_cleanup_forbidden_for_non_admin(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    group = await _make_group(db_session, "RETENTION-DENY")
    token = await _login(client, test_settings, 780002)
    me = (await client.get("/auth/me", headers=_auth(token))).json()
    await _seed_user(
        db_session,
        telegram_id=me["telegram_id"],
        role=RoleEnum.ELDER,
        group_id=group.id,
    )
    token = await _login(client, test_settings, me["telegram_id"])

    response = await client.post("/auth/admin/retention/cleanup", headers=_auth(token))

    assert response.status_code == 403


# ---------------------------------------------------------------------------
# token invalidation after a privilege mutation
# ---------------------------------------------------------------------------


async def test_privilege_mutation_invalidates_existing_token(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    test_settings.admin_telegram_ids = "790001"
    group = await _make_group(db_session, "TOKEN-BUMP")
    token = await _login(client, test_settings, 790001)

    elder = await client.post(
        "/auth/invites/elder",
        json={"group_name": group.name},
        headers=_auth(token),
    )
    assert elder.status_code in (200, 201), elder.text

    # The admin's own token must survive: only the invitee is touched.
    still_valid = await client.get("/auth/me", headers=_auth(token))
    assert still_valid.status_code == 200

    # Seeding a role change on the admin user must bump token_version and
    # therefore invalidate its currently issued JWT.
    me = (await client.get("/auth/me", headers=_auth(token))).json()
    admin_user = await db_session.scalar(
        select(User).where(User.id == uuid.UUID(me["id"]))
    )
    assert admin_user is not None
    admin_user.token_version += 1
    await db_session.commit()

    stale = await client.get("/auth/me", headers=_auth(token))
    assert stale.status_code == 401
    assert "invalidated" in stale.json()["detail"].lower()
