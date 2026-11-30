"""API tests for invite lifetime, invite secrecy and admin bootstrap."""

from datetime import UTC, datetime, timedelta

from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth.models import Group, InviteToken, User
from backend.config import Settings
from test_auth_api import make_widget_auth_data


async def _create_elder(
    client: AsyncClient, settings: Settings, telegram_id: int, group_name: str
) -> tuple[str, str]:
    """Create an elder with a group and return (access_token, group_id)."""
    data = make_widget_auth_data(
        telegram_id=telegram_id, bot_token=settings.telegram_bot_token
    )
    login = await client.post("/auth/telegram/widget", json=data)
    access = login.json()["access_token"]
    group = await client.post(
        "/auth/groups",
        json={"name": group_name},
        headers={"Authorization": f"Bearer {access}"},
    )
    client.cookies.set("refresh_token", login.cookies["refresh_token"])
    refreshed = await client.post("/auth/refresh")
    return refreshed.json()["access_token"], group.json()["id"]


async def test_created_invite_expires_in_seven_days(
    client: AsyncClient, test_settings: Settings
) -> None:
    elder_access, _ = await _create_elder(client, test_settings, 9201, "TTL-01")

    created = await client.post(
        "/auth/invites/student",
        json={"subgroup_number": 1},
        headers={"Authorization": f"Bearer {elder_access}"},
    )

    assert created.status_code == 200
    body = created.json()
    assert body["token"]
    expires_at = datetime.fromisoformat(body["expires_at"])
    remaining = expires_at - datetime.now(UTC)
    assert timedelta(days=6, hours=23) < remaining <= timedelta(days=7, minutes=1)


async def test_expired_invite_is_rejected_before_account_creation(
    client: AsyncClient, test_settings: Settings, db_session: AsyncSession
) -> None:
    elder_access, _ = await _create_elder(client, test_settings, 9202, "TTL-02")
    created = await client.post(
        "/auth/invites/student",
        json={"subgroup_number": 2},
        headers={"Authorization": f"Bearer {elder_access}"},
    )
    invite = await db_session.get(InviteToken, created.json()["id"])
    assert invite is not None
    invite.expires_at = datetime.now(UTC) - timedelta(minutes=1)
    await db_session.commit()

    student_data = make_widget_auth_data(
        telegram_id=9203,
        bot_token=test_settings.telegram_bot_token,
        invite_token=created.json()["token"],
    )
    response = await client.post("/auth/telegram/widget", json=student_data)

    assert response.status_code == 400
    assert "истёк" in response.json()["detail"].lower()

    members = await db_session.scalar(
        select(func.count(User.id)).where(User.telegram_id == 9203)
    )
    assert members == 0


async def test_list_invites_does_not_expose_a_usable_token(
    client: AsyncClient, test_settings: Settings
) -> None:
    elder_access, _ = await _create_elder(client, test_settings, 9204, "TTL-03")
    created = await client.post(
        "/auth/invites/student",
        json={"subgroup_number": 1},
        headers={"Authorization": f"Bearer {elder_access}"},
    )

    listed = await client.get(
        "/auth/invites", headers={"Authorization": f"Bearer {elder_access}"}
    )

    assert listed.status_code == 200
    item = next(i for i in listed.json() if i["id"] == created.json()["id"])
    assert item["token"] is None
    assert item["invite_url"] == ""
    assert item["expires_at"] is not None


async def test_invite_id_is_not_accepted_as_a_token(
    client: AsyncClient, test_settings: Settings
) -> None:
    elder_access, _ = await _create_elder(client, test_settings, 9205, "TTL-04")
    created = await client.post(
        "/auth/invites/student",
        json={"subgroup_number": 1},
        headers={"Authorization": f"Bearer {elder_access}"},
    )

    student_data = make_widget_auth_data(
        telegram_id=9206, bot_token=test_settings.telegram_bot_token
    )
    student_login = await client.post("/auth/telegram/widget", json=student_data)
    student_access = student_login.json()["access_token"]

    joined = await client.post(
        "/auth/invites/join",
        json={"token": created.json()["id"]},
        headers={"Authorization": f"Bearer {student_access}"},
    )

    assert joined.status_code == 400


async def test_admin_telegram_id_bootstraps_admin_role(
    client: AsyncClient, test_settings: Settings
) -> None:
    test_settings.admin_telegram_ids = "9301"

    login = await client.post(
        "/auth/telegram/widget",
        json=make_widget_auth_data(
            telegram_id=9301, bot_token=test_settings.telegram_bot_token
        ),
    )

    assert login.status_code == 200
    assert login.json()["user"]["role"] == "admin"

    groups = await client.get(
        "/auth/admin/groups",
        headers={"Authorization": f"Bearer {login.json()['access_token']}"},
    )
    assert groups.status_code == 200


async def test_admin_can_create_invite_for_any_group(
    client: AsyncClient, test_settings: Settings
) -> None:
    test_settings.admin_telegram_ids = "9302"
    _, group_id = await _create_elder(client, test_settings, 9303, "ADM-01")

    admin_login = await client.post(
        "/auth/telegram/widget",
        json=make_widget_auth_data(
            telegram_id=9302, bot_token=test_settings.telegram_bot_token
        ),
    )
    created = await client.post(
        "/auth/invites/student",
        json={"subgroup_number": 2, "group_id": group_id},
        headers={"Authorization": f"Bearer {admin_login.json()['access_token']}"},
    )

    assert created.status_code == 200
    assert created.json()["group_id"] == group_id
    assert created.json()["role"] == "student"


async def test_mobile_login_returns_refresh_token_in_body(
    client: AsyncClient, test_settings: Settings
) -> None:
    mobile = await client.post(
        "/auth/telegram/widget",
        json=make_widget_auth_data(
            telegram_id=9401, bot_token=test_settings.telegram_bot_token
        ),
        headers={"X-Client-Type": "mobile"},
    )
    web = await client.post(
        "/auth/telegram/widget",
        json=make_widget_auth_data(
            telegram_id=9402, bot_token=test_settings.telegram_bot_token
        ),
    )

    assert mobile.status_code == 200
    assert mobile.json()["refresh_token"]
    assert web.status_code == 200
    assert web.json()["refresh_token"] is None


async def test_admin_keeps_admin_role_after_joining_a_group(
    client: AsyncClient, test_settings: Settings
) -> None:
    test_settings.admin_telegram_ids = "9310"
    elder_access, _ = await _create_elder(client, test_settings, 9311, "ADM-02")
    invite = await client.post(
        "/auth/invites/student",
        json={"subgroup_number": 1},
        headers={"Authorization": f"Bearer {elder_access}"},
    )

    admin_login = await client.post(
        "/auth/telegram/widget",
        json=make_widget_auth_data(
            telegram_id=9310, bot_token=test_settings.telegram_bot_token
        ),
    )
    joined = await client.post(
        "/auth/invites/join",
        json={"token": invite.json()["token"]},
        headers={"Authorization": f"Bearer {admin_login.json()['access_token']}"},
    )

    assert joined.status_code == 200
    assert joined.json()["role"] == "admin"
    assert joined.json()["group_name"] == "ADM-02"


async def test_elder_cannot_demote_themselves_with_own_group_invite(
    client: AsyncClient, test_settings: Settings, db_session: AsyncSession
) -> None:
    """An elder following their own student link stays the elder of the group."""
    elder_access, _ = await _create_elder(client, test_settings, 9320, "SELF-ELDER")
    invite = await client.post(
        "/auth/invites/student",
        json={"subgroup_number": 1},
        headers={"Authorization": f"Bearer {elder_access}"},
    )

    joined = await client.post(
        "/auth/invites/join",
        json={"token": invite.json()["token"]},
        headers={"Authorization": f"Bearer {elder_access}"},
    )

    assert joined.status_code == 400
    assert "старост" in joined.json()["detail"].lower()

    elder = (
        await db_session.execute(select(User).where(User.telegram_id == 9320))
    ).scalar_one()
    await db_session.refresh(elder)
    assert elder.role == "elder"


async def test_elder_login_with_own_invite_keeps_elder_role(
    client: AsyncClient, test_settings: Settings, db_session: AsyncSession
) -> None:
    """The Mini App login with an own invite must not break the elder account."""
    elder_access, _ = await _create_elder(client, test_settings, 9321, "SELF-LOGIN")
    invite = await client.post(
        "/auth/invites/student",
        json={"subgroup_number": 1},
        headers={"Authorization": f"Bearer {elder_access}"},
    )

    login = await client.post(
        "/auth/telegram/widget",
        json=make_widget_auth_data(
            telegram_id=9321,
            bot_token=test_settings.telegram_bot_token,
            invite_token=invite.json()["token"],
        ),
    )

    assert login.status_code == 200
    assert login.json()["user"]["role"] == "elder"

    elder = (
        await db_session.execute(select(User).where(User.telegram_id == 9321))
    ).scalar_one()
    await db_session.refresh(elder)
    assert elder.role == "elder"


async def test_invite_preview_shows_target_without_consuming_it(
    client: AsyncClient, test_settings: Settings, db_session: AsyncSession
) -> None:
    elder_access, _ = await _create_elder(client, test_settings, 9501, "PREV-01")
    created = await client.post(
        "/auth/invites/student",
        json={"subgroup_number": 2},
        headers={"Authorization": f"Bearer {elder_access}"},
    )

    preview = await client.post(
        "/auth/invites/preview", json={"token": created.json()["token"]}
    )

    assert preview.status_code == 200
    body = preview.json()
    assert body["group_name"] == "PREV-01"
    assert body["group_id"] == created.json()["group_id"]
    assert body["subgroup_number"] == 2
    assert body["role"] == "student"
    assert body["expires_at"]

    invite = await db_session.get(InviteToken, created.json()["id"])
    assert invite is not None
    await db_session.refresh(invite)
    assert invite.activations_count == 0


async def test_invite_preview_rejects_expired_link(
    client: AsyncClient, test_settings: Settings, db_session: AsyncSession
) -> None:
    elder_access, _ = await _create_elder(client, test_settings, 9502, "PREV-02")
    created = await client.post(
        "/auth/invites/student",
        json={"subgroup_number": 1},
        headers={"Authorization": f"Bearer {elder_access}"},
    )
    invite = await db_session.get(InviteToken, created.json()["id"])
    assert invite is not None
    invite.expires_at = datetime.now(UTC) - timedelta(minutes=1)
    await db_session.commit()

    preview = await client.post(
        "/auth/invites/preview", json={"token": created.json()["token"]}
    )

    assert preview.status_code == 400
    assert "истёк" in preview.json()["detail"].lower()


async def test_invite_preview_rejects_revoked_link(
    client: AsyncClient, test_settings: Settings, db_session: AsyncSession
) -> None:
    elder_access, _ = await _create_elder(client, test_settings, 9503, "PREV-03")
    created = await client.post(
        "/auth/invites/student",
        json={"subgroup_number": 1},
        headers={"Authorization": f"Bearer {elder_access}"},
    )
    invite = await db_session.get(InviteToken, created.json()["id"])
    assert invite is not None
    invite.is_revoked = True
    await db_session.commit()

    preview = await client.post(
        "/auth/invites/preview", json={"token": created.json()["token"]}
    )

    assert preview.status_code == 400


async def test_invite_preview_rejects_soft_deleted_group(
    client: AsyncClient, test_settings: Settings, db_session: AsyncSession
) -> None:
    elder_access, _ = await _create_elder(client, test_settings, 9504, "PREV-DEL")
    created = await client.post(
        "/auth/invites/student",
        json={"subgroup_number": 1},
        headers={"Authorization": f"Bearer {elder_access}"},
    )
    group = (
        await db_session.execute(select(Group).where(Group.name == "PREV-DEL"))
    ).scalar_one()
    group.deleted_at = datetime.now(UTC)
    await db_session.commit()

    preview = await client.post(
        "/auth/invites/preview", json={"token": created.json()["token"]}
    )

    assert preview.status_code == 400
    assert "больше не существует" in preview.json()["detail"]


async def test_invite_join_rejects_soft_deleted_group(
    client: AsyncClient, test_settings: Settings, db_session: AsyncSession
) -> None:
    elder_access, _ = await _create_elder(client, test_settings, 9505, "JOIN-DEL")
    created = await client.post(
        "/auth/invites/student",
        json={"subgroup_number": 1},
        headers={"Authorization": f"Bearer {elder_access}"},
    )
    group = (
        await db_session.execute(select(Group).where(Group.name == "JOIN-DEL"))
    ).scalar_one()
    group.deleted_at = datetime.now(UTC)
    await db_session.commit()

    student_login = await client.post(
        "/auth/telegram/widget",
        json=make_widget_auth_data(
            telegram_id=9506, bot_token=test_settings.telegram_bot_token
        ),
    )
    joined = await client.post(
        "/auth/invites/join",
        json={"token": created.json()["token"]},
        headers={"Authorization": f"Bearer {student_login.json()['access_token']}"},
    )

    assert joined.status_code == 400
    assert "больше не существует" in joined.json()["detail"]


async def test_helper_invite_allows_user_from_different_group(
    client: AsyncClient, test_settings: Settings
) -> None:
    elder1_access, _ = await _create_elder(client, test_settings, 9507, "GRP-A")
    elder2_access, _ = await _create_elder(client, test_settings, 9508, "GRP-B")

    student_invite = await client.post(
        "/auth/invites/student",
        json={"subgroup_number": 1},
        headers={"Authorization": f"Bearer {elder1_access}"},
    )
    student_login = await client.post(
        "/auth/telegram/widget",
        json=make_widget_auth_data(
            telegram_id=9509,
            bot_token=test_settings.telegram_bot_token,
            invite_token=student_invite.json()["token"],
        ),
    )
    student_token = student_login.json()["access_token"]

    helper_invite = await client.post(
        "/auth/invites/role",
        json={"role": "helper"},
        headers={"Authorization": f"Bearer {elder2_access}"},
    )

    joined = await client.post(
        "/auth/invites/join",
        json={"token": helper_invite.json()["token"]},
        headers={"Authorization": f"Bearer {student_token}"},
    )

    assert joined.status_code == 200
