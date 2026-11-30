import hashlib
import hmac
import time
from typing import Any

from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth.models import RefreshToken, User
from backend.config import Settings
from backend.db.session import create_session_factory


def make_widget_auth_data(
    telegram_id: int,
    bot_token: str,
    first_name: str = "Ivan",
    last_name: str = "Klimov",
    username: str = "ivansups",
    invite_token: str | None = None,
) -> dict[str, Any]:
    secret_key = hashlib.sha256(bot_token.encode("utf-8")).digest()
    auth_date = int(time.time())

    data: dict[str, Any] = {
        "id": telegram_id,
        "first_name": first_name,
        "last_name": last_name,
        "username": username,
        "auth_date": auth_date,
    }

    lines = [f"{k}={v}" for k, v in sorted(data.items())]
    data_check_string = "\n".join(lines)
    expected_hash = hmac.new(
        secret_key, data_check_string.encode("utf-8"), hashlib.sha256
    ).hexdigest()

    data["hash"] = expected_hash
    if invite_token:
        data["invite_token"] = invite_token
    return data


def make_webapp_init_data(
    telegram_id: int,
    bot_token: str,
    username: str = "alex_b",
) -> str:
    secret_key = hmac.new(
        b"WebAppData", bot_token.encode("utf-8"), hashlib.sha256
    ).digest()
    auth_date = int(time.time())
    user_json = f'{{"id":{telegram_id},"first_name":"Alex","username":"{username}"}}'

    params = {
        "auth_date": str(auth_date),
        "query_id": "AAHdF6IQAAAAAN0XohDhrOrc",
        "user": user_json,
    }
    lines = [f"{k}={v}" for k, v in sorted(params.items())]
    data_check_string = "\n".join(lines)
    expected_hash = hmac.new(
        secret_key, data_check_string.encode("utf-8"), hashlib.sha256
    ).hexdigest()

    return (
        f"auth_date={auth_date}"
        f"&hash={expected_hash}"
        "&query_id=AAHdF6IQAAAAAN0XohDhrOrc"
        f"&user={user_json}"
    )


async def test_telegram_widget_login_success(
    client: AsyncClient, test_settings: Settings
) -> None:
    data = make_widget_auth_data(
        telegram_id=1001, bot_token=test_settings.telegram_bot_token
    )
    resp = await client.post("/auth/telegram/widget", json=data)

    assert resp.status_code == 200
    res_json = resp.json()
    assert "access_token" in res_json
    assert res_json["user"]["telegram_id"] == 1001
    assert res_json["user"]["role"] == "student"

    # Проверяем установку cookies
    assert "access_token" in resp.cookies
    assert "refresh_token" in resp.cookies


async def test_telegram_widget_login_invalid_hash(
    client: AsyncClient, test_settings: Settings
) -> None:
    data = make_widget_auth_data(
        telegram_id=1002, bot_token=test_settings.telegram_bot_token
    )
    data["hash"] = "fake-invalid-hash"
    resp = await client.post("/auth/telegram/widget", json=data)

    assert resp.status_code == 400
    assert "Telegram validation failed" in resp.json()["detail"]


async def test_telegram_webapp_login_success(
    client: AsyncClient, test_settings: Settings
) -> None:
    init_data = make_webapp_init_data(
        telegram_id=2002, bot_token=test_settings.telegram_bot_token
    )
    resp = await client.post("/auth/telegram/webapp", json={"init_data": init_data})

    assert resp.status_code == 200
    res_json = resp.json()
    assert res_json["user"]["telegram_id"] == 2002
    assert res_json["user"]["username"] == "alex_b"


async def test_get_me_authenticated(
    client: AsyncClient, test_settings: Settings
) -> None:
    data = make_widget_auth_data(
        telegram_id=3003, bot_token=test_settings.telegram_bot_token
    )
    login_resp = await client.post("/auth/telegram/widget", json=data)
    access_token = login_resp.json()["access_token"]

    # Доступ через заголовок Bearer
    me_resp = await client.get(
        "/auth/me", headers={"Authorization": f"Bearer {access_token}"}
    )
    assert me_resp.status_code == 200
    assert me_resp.json()["telegram_id"] == 3003

    # Неавторизованный запрос
    client.cookies.clear()
    anon_resp = await client.get("/auth/me")
    assert anon_resp.status_code == 401


async def test_refresh_token_rotation_and_reuse_detection(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    # 1. Логинимся
    data = make_widget_auth_data(
        telegram_id=4004, bot_token=test_settings.telegram_bot_token
    )
    login_resp = await client.post("/auth/telegram/widget", json=data)
    first_refresh = login_resp.cookies["refresh_token"]

    # 2. Ротация токена: передаем refresh_token
    client.cookies.set("refresh_token", first_refresh)
    refresh_resp = await client.post("/auth/refresh")
    assert refresh_resp.status_code == 200
    second_refresh = refresh_resp.cookies["refresh_token"]
    second_access = refresh_resp.json()["access_token"]
    assert second_refresh != first_refresh

    # 3. REUSE DETECTION: атакующий пытается использовать первый токен повторно!
    client.cookies.set("refresh_token", first_refresh)
    compromised_resp = await client.post("/auth/refresh")
    assert compromised_resp.status_code == 401
    assert "Compromised token reuse detected" in compromised_resp.json()["detail"]

    # 4. Проверяем, что ВСЯ семья токенов отозвана в БД
    stmt = select(RefreshToken)
    tokens = (await db_session.execute(stmt)).scalars().all()
    assert len(tokens) >= 2
    for t in tokens:
        assert t.is_revoked is True

    # 5. Token_version инкрементирован, старый токен не работает
    client.cookies.clear()
    me_resp = await client.get(
        "/auth/me", headers={"Authorization": f"Bearer {second_access}"}
    )
    assert me_resp.status_code == 401
    assert "Token session has been invalidated" in me_resp.json()["detail"]


async def test_logout_invalidates_session(
    client: AsyncClient, test_settings: Settings
) -> None:
    data = make_widget_auth_data(
        telegram_id=5005, bot_token=test_settings.telegram_bot_token
    )
    login_resp = await client.post("/auth/telegram/widget", json=data)
    access_token = login_resp.json()["access_token"]
    refresh_token = login_resp.cookies["refresh_token"]

    # Logout
    client.cookies.set("refresh_token", refresh_token)
    logout_resp = await client.post(
        "/auth/logout",
        headers={"Authorization": f"Bearer {access_token}"},
    )
    assert logout_resp.status_code == 200

    # Проверяем, что старый токен больше не валиден
    client.cookies.clear()
    me_resp = await client.get(
        "/auth/me", headers={"Authorization": f"Bearer {access_token}"}
    )
    assert me_resp.status_code == 401


async def test_self_service_group_creation(
    client: AsyncClient, test_settings: Settings
) -> None:
    data = make_widget_auth_data(
        telegram_id=6006, bot_token=test_settings.telegram_bot_token
    )
    login_resp = await client.post("/auth/telegram/widget", json=data)
    access_token = login_resp.json()["access_token"]

    # Создание группы пользователем
    group_resp = await client.post(
        "/auth/groups",
        json={"name": "IU5-11B", "faculty": "FKN", "university": "BMSTU"},
        headers={"Authorization": f"Bearer {access_token}"},
    )
    assert group_resp.status_code == 200
    group_data = group_resp.json()
    assert group_data["name"] == "IU5-11B"

    # Рефрешим сессию, чтобы получить обновленный access_token с ролью elder
    refresh_token = login_resp.cookies["refresh_token"]
    client.cookies.set("refresh_token", refresh_token)
    ref_resp = await client.post("/auth/refresh")
    assert ref_resp.json()["user"]["role"] == "elder"
    assert ref_resp.json()["user"]["group_id"] == group_data["id"]


async def test_invites_flow_student_helper_curator(
    client: AsyncClient, test_settings: Settings
) -> None:
    # 1. Создаем старосту и группу
    elder_data = make_widget_auth_data(
        telegram_id=7001, bot_token=test_settings.telegram_bot_token
    )
    elder_login = await client.post("/auth/telegram/widget", json=elder_data)
    elder_access = elder_login.json()["access_token"]

    await client.post(
        "/auth/groups",
        json={"name": "IU5-21B"},
        headers={"Authorization": f"Bearer {elder_access}"},
    )

    # Рефрешим старосту
    client.cookies.set("refresh_token", elder_login.cookies["refresh_token"])
    elder_ref = await client.post("/auth/refresh")
    elder_access = elder_ref.json()["access_token"]

    # 2. Староста создает инвайт для подгруппы 1
    stu_inv_resp = await client.post(
        "/auth/invites/student",
        json={"subgroup_number": 1},
        headers={"Authorization": f"Bearer {elder_access}"},
    )
    assert stu_inv_resp.status_code == 200
    student_token = stu_inv_resp.json()["token"]

    # 3. Студент регистрируется по инвайту подгруппы 1
    student_data = make_widget_auth_data(
        telegram_id=7002,
        bot_token=test_settings.telegram_bot_token,
        invite_token=student_token,
    )
    stu_login = await client.post("/auth/telegram/widget", json=student_data)
    assert stu_login.status_code == 200
    stu_user = stu_login.json()["user"]
    assert stu_user["role"] == "student"
    assert stu_user["subgroup_number"] == 1
    assert stu_user["group_id"] == elder_ref.json()["user"]["group_id"]

    # 4. Староста создает инвайт для куратора
    cur_inv_resp = await client.post(
        "/auth/invites/role",
        json={"role": "curator"},
        headers={"Authorization": f"Bearer {elder_access}"},
    )
    assert cur_inv_resp.status_code == 200
    curator_token = cur_inv_resp.json()["token"]

    # 5. Куратор входит по инвайту
    curator_data = make_widget_auth_data(
        telegram_id=7003,
        bot_token=test_settings.telegram_bot_token,
        invite_token=curator_token,
    )
    cur_login = await client.post("/auth/telegram/widget", json=curator_data)
    assert cur_login.status_code == 200
    cur_user = cur_login.json()["user"]
    assert cur_user["role"] == "curator"
    assert cur_user["group_id"] == elder_ref.json()["user"]["group_id"]

    # 6. Староста создает инвайт для помощника (helper)
    hlp_inv_resp = await client.post(
        "/auth/invites/role",
        json={"role": "helper"},
        headers={"Authorization": f"Bearer {elder_access}"},
    )
    helper_token = hlp_inv_resp.json()["token"]
    invite_id = hlp_inv_resp.json()["id"]

    # 7. Староста отзывает инвайт помощника
    del_resp = await client.delete(
        f"/auth/invites/{invite_id}",
        headers={"Authorization": f"Bearer {elder_access}"},
    )
    assert del_resp.status_code == 200

    # 8. Попытка войти по отозванному инвайту дает 400
    helper_data = make_widget_auth_data(
        telegram_id=7004,
        bot_token=test_settings.telegram_bot_token,
        invite_token=helper_token,
    )
    failed_login = await client.post("/auth/telegram/widget", json=helper_data)
    assert failed_login.status_code == 400
    assert "отозвана" in failed_login.json()["detail"]


async def test_transaction_commits_persisted_to_independent_session(
    client: AsyncClient, test_database_url: str, test_settings: Settings
) -> None:
    """Verify that changes made during requests are truly committed to the DB."""
    data = make_widget_auth_data(
        telegram_id=8888, bot_token=test_settings.telegram_bot_token
    )
    resp = await client.post("/auth/telegram/widget", json=data)
    assert resp.status_code == 200

    # Open a completely distinct, independent session
    factory = create_session_factory(test_database_url)
    async with factory() as independent_session:
        user_res = await independent_session.execute(
            select(User).where(User.telegram_id == 8888)
        )
        persisted_user = user_res.scalar_one_or_none()
        assert persisted_user is not None
        assert persisted_user.telegram_id == 8888


async def _create_elder_with_group(
    client: AsyncClient, test_settings: Settings, telegram_id: int, group_name: str
) -> str:
    data = make_widget_auth_data(
        telegram_id=telegram_id, bot_token=test_settings.telegram_bot_token
    )
    login = await client.post("/auth/telegram/widget", json=data)
    access = login.json()["access_token"]
    await client.post(
        "/auth/groups",
        json={"name": group_name},
        headers={"Authorization": f"Bearer {access}"},
    )
    client.cookies.set("refresh_token", login.cookies["refresh_token"])
    refreshed = await client.post("/auth/refresh")
    token: str = refreshed.json()["access_token"]
    return token


async def test_list_users_returns_group_members(
    client: AsyncClient, test_settings: Settings
) -> None:
    elder_access = await _create_elder_with_group(client, test_settings, 8001, "ZK-01")
    invite = await client.post(
        "/auth/invites/student",
        json={"subgroup_number": 2},
        headers={"Authorization": f"Bearer {elder_access}"},
    )
    student_data = make_widget_auth_data(
        telegram_id=8002,
        bot_token=test_settings.telegram_bot_token,
        invite_token=invite.json()["token"],
    )
    await client.post("/auth/telegram/widget", json=student_data)

    resp = await client.get(
        "/auth/users", headers={"Authorization": f"Bearer {elder_access}"}
    )

    assert resp.status_code == 200
    users = {user["telegram_id"]: user for user in resp.json()}
    assert set(users) == {8001, 8002}
    assert users[8001]["role"] == "elder"
    assert users[8002]["role"] == "student"
    assert users[8002]["subgroup_number"] == 2


async def test_list_users_forbidden_for_student(
    client: AsyncClient, test_settings: Settings
) -> None:
    elder_access = await _create_elder_with_group(client, test_settings, 8101, "ZK-02")
    invite = await client.post(
        "/auth/invites/student",
        json={"subgroup_number": 1},
        headers={"Authorization": f"Bearer {elder_access}"},
    )
    student_data = make_widget_auth_data(
        telegram_id=8102,
        bot_token=test_settings.telegram_bot_token,
        invite_token=invite.json()["token"],
    )
    student_login = await client.post("/auth/telegram/widget", json=student_data)
    student_access = student_login.json()["access_token"]

    resp = await client.get(
        "/auth/users", headers={"Authorization": f"Bearer {student_access}"}
    )

    assert resp.status_code == 403


async def test_list_users_requires_authentication(client: AsyncClient) -> None:
    resp = await client.get("/auth/users")

    assert resp.status_code == 401


async def test_elder_transfers_role_to_group_member(
    client: AsyncClient, test_settings: Settings
) -> None:
    elder_access = await _create_elder_with_group(client, test_settings, 8201, "ZK-03")
    invite = await client.post(
        "/auth/invites/student",
        json={"subgroup_number": 1},
        headers={"Authorization": f"Bearer {elder_access}"},
    )
    student_data = make_widget_auth_data(
        telegram_id=8202,
        bot_token=test_settings.telegram_bot_token,
        invite_token=invite.json()["token"],
    )
    student_login = await client.post("/auth/telegram/widget", json=student_data)
    student_id = student_login.json()["user"]["id"]

    resp = await client.patch(
        f"/auth/users/{student_id}/role",
        json={"role": "elder"},
        headers={"Authorization": f"Bearer {elder_access}"},
    )

    assert resp.status_code == 200
    assert resp.json()["role"] == "elder"

    denied = await client.get(
        "/auth/users", headers={"Authorization": f"Bearer {elder_access}"}
    )
    assert denied.status_code == 403

    promoted_login = await client.post(
        "/auth/telegram/widget",
        json=make_widget_auth_data(
            telegram_id=8202, bot_token=test_settings.telegram_bot_token
        ),
    )
    promoted_access = promoted_login.json()["access_token"]
    users = await client.get(
        "/auth/users", headers={"Authorization": f"Bearer {promoted_access}"}
    )
    assert users.status_code == 200, users.text
    roles = {user["telegram_id"]: user["role"] for user in users.json()}
    assert roles[8202] == "elder"
    assert roles[8201] == "student"


async def test_student_cannot_change_roles(
    client: AsyncClient, test_settings: Settings
) -> None:
    elder_access = await _create_elder_with_group(client, test_settings, 8301, "ZK-04")
    invite = await client.post(
        "/auth/invites/student",
        json={"subgroup_number": 1},
        headers={"Authorization": f"Bearer {elder_access}"},
    )
    student_data = make_widget_auth_data(
        telegram_id=8302,
        bot_token=test_settings.telegram_bot_token,
        invite_token=invite.json()["token"],
    )
    student_login = await client.post("/auth/telegram/widget", json=student_data)
    student_access = student_login.json()["access_token"]
    elder_id = student_login.json()["user"]["group_id"]

    resp = await client.patch(
        "/auth/users/00000000-0000-0000-0000-000000000000/role",
        json={"role": "elder"},
        headers={"Authorization": f"Bearer {student_access}"},
    )

    assert resp.status_code == 403
    assert elder_id is not None


async def test_get_me_returns_group_name(
    client: AsyncClient, test_settings: Settings
) -> None:
    access = await _create_elder_with_group(client, test_settings, 8401, "ZK-05")

    resp = await client.get("/auth/me", headers={"Authorization": f"Bearer {access}"})

    assert resp.status_code == 200
    assert resp.json()["group_name"] == "ZK-05"


async def test_dev_login_is_disabled_by_default(
    client: AsyncClient, test_settings: Settings
) -> None:
    test_settings.dev_login_enabled = False

    resp = await client.post("/auth/dev-login")

    assert resp.status_code == 403


async def test_dev_login_issues_token_when_enabled(
    client: AsyncClient, test_settings: Settings
) -> None:
    test_settings.dev_login_enabled = True
    test_settings.dev_login_telegram_id = 8402

    resp = await client.post("/auth/dev-login")

    assert resp.status_code == 200
    data = resp.json()
    assert data["user"]["telegram_id"] == 8402
    assert data["user"]["role"] == "student"


async def test_dev_login_rejected_in_production(
    client: AsyncClient, test_settings: Settings
) -> None:
    test_settings.dev_login_enabled = True
    test_settings.environment = "production"

    resp = await client.post("/auth/dev-login")

    assert resp.status_code == 403


async def test_dev_login_accepts_custom_telegram_id_for_test_users(
    client: AsyncClient, test_settings: Settings
) -> None:
    """E2E needs a second identity to accept an invite from another account."""
    test_settings.dev_login_enabled = True
    test_settings.dev_login_telegram_id = 8402

    resp = await client.post("/auth/dev-login", json={"telegram_id": 8500})

    assert resp.status_code == 200
    user = resp.json()["user"]
    assert user["telegram_id"] == 8500
    assert user["display_name"] == "Тестовый пользователь 8500"


async def test_dev_login_custom_telegram_id_disabled_with_dev_login(
    client: AsyncClient, test_settings: Settings
) -> None:
    test_settings.dev_login_enabled = False

    resp = await client.post("/auth/dev-login", json={"telegram_id": 8501})

    assert resp.status_code == 403


async def test_dev_login_rejects_admin_telegram_id(
    client: AsyncClient, test_settings: Settings
) -> None:
    test_settings.dev_login_enabled = True
    test_settings.admin_telegram_ids = "8999"

    resp = await client.post("/auth/dev-login", json={"telegram_id": 8999})

    assert resp.status_code == 403
    assert "admin" in resp.json()["detail"].lower()


async def test_dev_login_rejects_out_of_range_telegram_id(
    client: AsyncClient, test_settings: Settings
) -> None:
    test_settings.dev_login_enabled = True

    resp = await client.post("/auth/dev-login", json={"telegram_id": 2**63})

    assert resp.status_code == 422


async def test_login_sets_refresh_cookie_for_the_api_proxy(
    client: AsyncClient, test_settings: Settings
) -> None:
    """The web client refreshes via /api/auth/refresh, so the cookie needs Path=/."""
    data = make_widget_auth_data(
        telegram_id=8403, bot_token=test_settings.telegram_bot_token
    )

    resp = await client.post("/auth/telegram/widget", json=data)

    assert resp.status_code == 200
    refresh_cookie = next(
        cookie
        for cookie in resp.headers.get_list("set-cookie")
        if cookie.startswith("refresh_token=")
    )
    assert "Path=/;" in refresh_cookie or refresh_cookie.endswith("Path=/")


async def test_join_group_by_invite_and_uuid_token(
    client: AsyncClient, test_settings: Settings
) -> None:
    # 1. Elder creates group and invites
    elder_data = make_widget_auth_data(
        telegram_id=9001, bot_token=test_settings.telegram_bot_token
    )
    elder_login = await client.post("/auth/telegram/widget", json=elder_data)
    elder_access = elder_login.json()["access_token"]
    await client.post(
        "/auth/groups",
        json={"name": "SE-101"},
        headers={"Authorization": f"Bearer {elder_access}"},
    )

    client.cookies.set("refresh_token", elder_login.cookies["refresh_token"])
    elder_ref = await client.post("/auth/refresh")
    elder_access = elder_ref.json()["access_token"]

    stu_inv = await client.post(
        "/auth/invites/student",
        json={"subgroup_number": 2},
        headers={"Authorization": f"Bearer {elder_access}"},
    )
    raw_token = stu_inv.json()["token"]
    invite_id = stu_inv.json()["id"]

    # 2. Existing user logs in with no group
    stu_data = make_widget_auth_data(
        telegram_id=9002, bot_token=test_settings.telegram_bot_token
    )
    stu_login = await client.post("/auth/telegram/widget", json=stu_data)
    stu_access = stu_login.json()["access_token"]
    assert stu_login.json()["user"]["group_id"] is None

    # 3. User joins group using POST /auth/invites/join with raw token
    join_resp = await client.post(
        "/auth/invites/join",
        json={"token": raw_token},
        headers={"Authorization": f"Bearer {stu_access}"},
    )
    assert join_resp.status_code == 200
    user_data = join_resp.json()
    assert user_data["group_name"] == "SE-101"
    assert user_data["subgroup_number"] == 2
    student_id = user_data["id"]

    # 4. Elder promotes student to helper
    role_resp = await client.patch(
        f"/auth/users/{student_id}/role",
        json={"role": "helper"},
        headers={"Authorization": f"Bearer {elder_access}"},
    )
    assert role_resp.status_code == 200
    assert role_resp.json()["role"] == "helper"

    # 5. The invite UUID is a database identifier, never a usable token
    user3_data = make_widget_auth_data(
        telegram_id=9003, bot_token=test_settings.telegram_bot_token
    )
    user3_login = await client.post("/auth/telegram/widget", json=user3_data)
    user3_access = user3_login.json()["access_token"]

    join_uuid_resp = await client.post(
        "/auth/invites/join",
        json={"token": invite_id},
        headers={"Authorization": f"Bearer {user3_access}"},
    )
    assert join_uuid_resp.status_code == 400


async def test_invite_preview_shows_group_details(
    client: AsyncClient, test_settings: Settings
) -> None:
    elder_access = await _create_elder_with_group(
        client, test_settings, 9101, "PREVIEW-01"
    )
    invite = await client.post(
        "/auth/invites/student",
        json={"subgroup_number": 2},
        headers={"Authorization": f"Bearer {elder_access}"},
    )
    raw_token = invite.json()["token"]

    preview = await client.post("/auth/invites/preview", json={"token": raw_token})

    assert preview.status_code == 200
    data = preview.json()
    assert data["group_name"] == "PREVIEW-01"
    assert data["subgroup_number"] == 2
    assert data["role"] == "student"
    assert data["elder_name"] == "Ivan Klimov"


async def test_invite_preview_rejects_revoked_link(
    client: AsyncClient, test_settings: Settings
) -> None:
    elder_access = await _create_elder_with_group(
        client, test_settings, 9102, "PREVIEW-02"
    )
    invite = await client.post(
        "/auth/invites/student",
        json={"subgroup_number": 1},
        headers={"Authorization": f"Bearer {elder_access}"},
    )
    raw_token = invite.json()["token"]
    await client.delete(
        f"/auth/invites/{invite.json()['id']}",
        headers={"Authorization": f"Bearer {elder_access}"},
    )

    preview = await client.post("/auth/invites/preview", json={"token": raw_token})

    assert preview.status_code == 400
    assert "отозвана" in preview.json()["detail"]


async def test_join_group_rejects_moving_to_another_group(
    client: AsyncClient, test_settings: Settings
) -> None:
    first_access = await _create_elder_with_group(
        client, test_settings, 9103, "HOP-FIRST"
    )
    first_invite = await client.post(
        "/auth/invites/student",
        json={"subgroup_number": 1},
        headers={"Authorization": f"Bearer {first_access}"},
    )
    second_access = await _create_elder_with_group(
        client, test_settings, 9104, "HOP-SECOND"
    )
    second_invite = await client.post(
        "/auth/invites/student",
        json={"subgroup_number": 2},
        headers={"Authorization": f"Bearer {second_access}"},
    )

    student_data = make_widget_auth_data(
        telegram_id=9105, bot_token=test_settings.telegram_bot_token
    )
    student_login = await client.post("/auth/telegram/widget", json=student_data)
    student_access = student_login.json()["access_token"]

    joined = await client.post(
        "/auth/invites/join",
        json={"token": first_invite.json()["token"]},
        headers={"Authorization": f"Bearer {student_access}"},
    )
    assert joined.status_code == 200

    # The access token from the previous session is stale after the join.
    relogin = await client.post("/auth/telegram/widget", json=student_data)
    fresh_access = relogin.json()["access_token"]

    hopped = await client.post(
        "/auth/invites/join",
        json={"token": second_invite.json()["token"]},
        headers={"Authorization": f"Bearer {fresh_access}"},
    )

    assert hopped.status_code == 400
    assert "другой группе" in hopped.json()["detail"]

    me = await client.get(
        "/auth/me", headers={"Authorization": f"Bearer {fresh_access}"}
    )
    assert me.json()["group_name"] == "HOP-FIRST"


async def test_join_same_group_again_is_idempotent(
    client: AsyncClient, test_settings: Settings
) -> None:
    elder_access = await _create_elder_with_group(
        client, test_settings, 9106, "IDEMPOTENT-01"
    )
    student_invite = await client.post(
        "/auth/invites/student",
        json={"subgroup_number": 1},
        headers={"Authorization": f"Bearer {elder_access}"},
    )
    helper_invite = await client.post(
        "/auth/invites/role",
        json={"role": "helper"},
        headers={"Authorization": f"Bearer {elder_access}"},
    )

    student_data = make_widget_auth_data(
        telegram_id=9107, bot_token=test_settings.telegram_bot_token
    )
    student_login = await client.post("/auth/telegram/widget", json=student_data)
    student_access = student_login.json()["access_token"]
    joined = await client.post(
        "/auth/invites/join",
        json={"token": student_invite.json()["token"]},
        headers={"Authorization": f"Bearer {student_access}"},
    )
    assert joined.status_code == 200

    relogin = await client.post("/auth/telegram/widget", json=student_data)
    fresh_access = relogin.json()["access_token"]
    again = await client.post(
        "/auth/invites/join",
        json={"token": helper_invite.json()["token"]},
        headers={"Authorization": f"Bearer {fresh_access}"},
    )

    assert again.status_code == 200
    assert again.json()["group_name"] == "IDEMPOTENT-01"
    assert again.json()["role"] == "student"


async def test_dev_login_with_invite_token(
    client: AsyncClient, test_settings: Settings
) -> None:
    test_settings.dev_login_enabled = True
    test_settings.dev_login_telegram_id = 9005

    # Elder creates group & invite
    elder_data = make_widget_auth_data(
        telegram_id=9004, bot_token=test_settings.telegram_bot_token
    )
    elder_login = await client.post("/auth/telegram/widget", json=elder_data)
    elder_access = elder_login.json()["access_token"]
    await client.post(
        "/auth/groups",
        json={"name": "DEV-202"},
        headers={"Authorization": f"Bearer {elder_access}"},
    )

    client.cookies.set("refresh_token", elder_login.cookies["refresh_token"])
    elder_ref = await client.post("/auth/refresh")
    elder_access = elder_ref.json()["access_token"]

    stu_inv = await client.post(
        "/auth/invites/student",
        json={"subgroup_number": 1},
        headers={"Authorization": f"Bearer {elder_access}"},
    )
    raw_token = stu_inv.json()["token"]

    # Dev login with invite_token
    resp = await client.post("/auth/dev-login", json={"invite_token": raw_token})
    assert resp.status_code == 200
    assert resp.json()["user"]["group_id"] is not None
    assert resp.json()["user"]["subgroup_number"] == 1


async def test_create_group_already_in_group_fails(
    client: AsyncClient, test_settings: Settings
) -> None:
    access = await _create_elder_with_group(client, test_settings, 8501, "FIRST-GRP")

    resp = await client.post(
        "/auth/groups",
        json={"name": "SECOND-GRP"},
        headers={"Authorization": f"Bearer {access}"},
    )

    assert resp.status_code == 400
    assert "Пользователь уже состоит в группе" in resp.json()["detail"]


async def test_leave_group_success_as_student(
    client: AsyncClient, test_settings: Settings
) -> None:
    elder_access = await _create_elder_with_group(
        client, test_settings, 8510, "STUDENT-LEAVE-GRP"
    )
    invite = await client.post(
        "/auth/invites/student",
        json={"subgroup_number": 1},
        headers={"Authorization": f"Bearer {elder_access}"},
    )
    student_data = make_widget_auth_data(
        telegram_id=8511,
        bot_token=test_settings.telegram_bot_token,
        invite_token=invite.json()["token"],
    )
    student_login = await client.post("/auth/telegram/widget", json=student_data)
    student_access = student_login.json()["access_token"]
    assert student_login.json()["user"]["group_id"] is not None

    leave_resp = await client.post(
        "/auth/groups/leave",
        headers={"Authorization": f"Bearer {student_access}"},
    )

    assert leave_resp.status_code == 200
    data = leave_resp.json()
    assert data["group_id"] is None
    assert data["group_name"] is None
    assert data["role"] == "student"


async def test_leave_group_fails_for_elder_when_members_exist(
    client: AsyncClient, test_settings: Settings
) -> None:
    elder_access = await _create_elder_with_group(
        client, test_settings, 8520, "ELDER-FAIL-GRP"
    )
    invite = await client.post(
        "/auth/invites/student",
        json={"subgroup_number": 1},
        headers={"Authorization": f"Bearer {elder_access}"},
    )
    student_data = make_widget_auth_data(
        telegram_id=8521,
        bot_token=test_settings.telegram_bot_token,
        invite_token=invite.json()["token"],
    )
    await client.post("/auth/telegram/widget", json=student_data)

    resp = await client.post(
        "/auth/groups/leave",
        headers={"Authorization": f"Bearer {elder_access}"},
    )

    assert resp.status_code == 400
    assert "Вы староста группы" in resp.json()["detail"]


async def test_leave_group_success_for_sole_elder(
    client: AsyncClient, test_settings: Settings
) -> None:
    elder_access = await _create_elder_with_group(
        client, test_settings, 8530, "SOLE-ELDER-GRP"
    )

    resp = await client.post(
        "/auth/groups/leave",
        headers={"Authorization": f"Bearer {elder_access}"},
    )

    assert resp.status_code == 200
    data = resp.json()
    assert data["group_id"] is None
    assert data["group_name"] is None
    assert data["role"] == "student"


async def test_leave_group_not_in_group_fails(
    client: AsyncClient, test_settings: Settings
) -> None:
    user_data = make_widget_auth_data(
        telegram_id=8540,
        bot_token=test_settings.telegram_bot_token,
    )
    user_login = await client.post("/auth/telegram/widget", json=user_data)
    user_access = user_login.json()["access_token"]
    assert user_login.json()["user"]["group_id"] is None

    resp = await client.post(
        "/auth/groups/leave",
        headers={"Authorization": f"Bearer {user_access}"},
    )

    assert resp.status_code == 400
    assert "Вы не состоите ни в одной группе" in resp.json()["detail"]
