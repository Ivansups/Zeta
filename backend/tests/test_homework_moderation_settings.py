"""Tests for group homework moderation settings and crowdsourcing auto-approval."""

import uuid
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import HTTPException
from httpx import AsyncClient

from backend.auth.models import Group, User
from backend.config import Settings
from backend.homework.models import Homework
from backend.homework.schemas import HomeworkCreate
from backend.homework.service import HomeworkService


def _user(
    role: str = "student",
    group_id: uuid.UUID | None = None,
    subgroup_number: int | None = 1,
) -> User:
    return User(
        id=uuid.uuid4(),
        telegram_id=12345678,
        role=role,
        group_id=group_id,
        subgroup_number=subgroup_number,
        token_version=1,
    )


def _group(require_homework_moderation: bool = True) -> Group:
    return Group(
        id=uuid.uuid4(),
        name="IU5-11B",
        require_homework_moderation=require_homework_moderation,
    )


@pytest.mark.asyncio
async def test_suggest_homework_auto_approves_when_moderation_disabled() -> None:
    """Suggested homework is auto-approved when moderation is disabled."""
    mock_session = AsyncMock()
    service = HomeworkService(session=mock_session)

    group = _group(require_homework_moderation=False)
    student = _user(role="student", group_id=group.id)

    hw = Homework(
        id=uuid.uuid4(),
        title="Презентация по БД",
        description="Подготовить 5 слайдов",
        deadline=None,
        created_by_id=student.id,
        group_id=None,
        is_personal=True,
        status="approved",
    )

    # get_homework_by_id query returns hw, group query returns group
    mock_res_hw = MagicMock()
    mock_res_hw.scalar_one_or_none.return_value = hw

    mock_res_grp = MagicMock()
    mock_res_grp.scalar_one_or_none.return_value = group

    mock_session.execute.side_effect = [mock_res_hw, mock_res_grp, MagicMock()]

    suggested = await service.suggest_homework(user=student, homework_id=hw.id)

    assert suggested.status == "approved"
    assert suggested.is_personal is False
    assert suggested.group_id == group.id
    assert suggested.approved_by_id == student.id
    assert suggested.submitted_to_group_at is not None
    mock_session.commit.assert_awaited_once()


@pytest.mark.asyncio
async def test_suggest_homework_pending_when_moderation_enabled() -> None:
    """Suggested homework goes to pending_approval when moderation is enabled."""
    mock_session = AsyncMock()
    service = HomeworkService(session=mock_session)

    group = _group(require_homework_moderation=True)
    student = _user(role="student", group_id=group.id)

    hw = Homework(
        id=uuid.uuid4(),
        title="Презентация по БД",
        description="Подготовить 5 слайдов",
        deadline=None,
        created_by_id=student.id,
        group_id=None,
        is_personal=True,
        status="approved",
    )

    mock_res_hw = MagicMock()
    mock_res_hw.scalar_one_or_none.return_value = hw

    mock_res_grp = MagicMock()
    mock_res_grp.scalar_one_or_none.return_value = group

    mock_session.execute.side_effect = [mock_res_hw, mock_res_grp, MagicMock()]

    suggested = await service.suggest_homework(user=student, homework_id=hw.id)

    assert suggested.status == "pending_approval"
    assert suggested.group_id == group.id
    assert suggested.approved_by_id is None
    mock_session.commit.assert_awaited_once()


@pytest.mark.asyncio
async def test_student_can_create_group_homework_when_moderation_disabled() -> None:
    """Student can directly create group homework when moderation is disabled."""
    mock_session = AsyncMock()
    mock_session.add = MagicMock()
    service = HomeworkService(session=mock_session)

    group = _group(require_homework_moderation=False)
    student = _user(role="student", group_id=group.id)

    data = HomeworkCreate(
        title="Домашнее задание по физике",
        description="Параграф 4",
        deadline=None,
        is_personal=False,
        group_id=group.id,
    )

    mock_res_elder = MagicMock()
    mock_res_elder.scalar_one_or_none.return_value = None

    mock_res_grp = MagicMock()
    mock_res_grp.scalar_one_or_none.return_value = group

    mock_session.execute.side_effect = [mock_res_elder, mock_res_grp, MagicMock()]

    hw = await service.create_homework(user=student, data=data)

    assert hw.is_personal is False
    assert hw.status == "approved"
    assert hw.group_id == group.id
    assert hw.created_by_id == student.id
    mock_session.add.assert_called_once()
    mock_session.commit.assert_awaited_once()


@pytest.mark.asyncio
async def test_student_cannot_create_group_homework_when_moderation_enabled() -> None:
    """Student gets 403 creating group homework when moderation is enabled."""
    mock_session = AsyncMock()
    mock_session.add = MagicMock()
    service = HomeworkService(session=mock_session)

    group = _group(require_homework_moderation=True)
    student = _user(role="student", group_id=group.id)

    data = HomeworkCreate(
        title="Домашнее задание по физике",
        description="Параграф 4",
        deadline=None,
        is_personal=False,
        group_id=group.id,
    )

    mock_res_elder = MagicMock()
    mock_res_elder.scalar_one_or_none.return_value = None

    mock_res_grp = MagicMock()
    mock_res_grp.scalar_one_or_none.return_value = group

    mock_session.execute.side_effect = [mock_res_elder, mock_res_grp]

    with pytest.raises(HTTPException) as exc_info:
        await service.create_homework(user=student, data=data)

    assert exc_info.value.status_code == 403
    assert "Only elder, helper or admin" in exc_info.value.detail


@pytest.mark.asyncio
async def test_cannot_create_homework_in_foreign_group() -> None:
    """A student cannot post group homework to a group they do not belong to.

    With moderation disabled the privileged-role check is skipped, so group
    membership is enforced separately.
    """
    mock_session = AsyncMock()
    mock_session.add = MagicMock()
    service = HomeworkService(session=mock_session)

    target_group = _group(require_homework_moderation=False)
    student = _user(role="student", group_id=uuid.uuid4())

    data = HomeworkCreate(
        title="Домашнее задание по физике",
        description="Параграф 4",
        deadline=None,
        is_personal=False,
        group_id=target_group.id,
    )

    mock_res_elder = MagicMock()
    mock_res_elder.scalar_one_or_none.return_value = None

    mock_res_grp = MagicMock()
    mock_res_grp.scalar_one_or_none.return_value = target_group

    mock_session.execute.side_effect = [mock_res_elder, mock_res_grp]

    with pytest.raises(HTTPException) as exc_info:
        await service.create_homework(user=student, data=data)

    assert exc_info.value.status_code == 403
    mock_session.add.assert_not_called()


@pytest.mark.asyncio
async def test_group_settings_api_flow(
    client: AsyncClient, test_settings: Settings
) -> None:
    from test_auth_api import make_widget_auth_data

    # Elder logs in and creates group
    elder_data = make_widget_auth_data(
        telegram_id=8811, bot_token=test_settings.telegram_bot_token
    )
    login_resp = await client.post("/auth/telegram/widget", json=elder_data)
    elder_token = login_resp.json()["access_token"]

    grp_resp = await client.post(
        "/auth/groups",
        json={"name": "IU5-SETTINGS-TEST"},
        headers={"Authorization": f"Bearer {elder_token}"},
    )
    assert grp_resp.status_code == 200
    group_id = grp_resp.json()["id"]
    assert grp_resp.json()["require_homework_moderation"] is True

    # Refresh elder token to obtain elder role
    client.cookies.set("refresh_token", login_resp.cookies["refresh_token"])
    ref_resp = await client.post("/auth/refresh")
    elder_token = ref_resp.json()["access_token"]

    # Student joins group
    invite_resp = await client.post(
        "/auth/invites/student",
        json={"subgroup_number": 1},
        headers={"Authorization": f"Bearer {elder_token}"},
    )
    invite_token = invite_resp.json()["token"]

    student_data = make_widget_auth_data(
        telegram_id=8822,
        bot_token=test_settings.telegram_bot_token,
        invite_token=invite_token,
    )
    s_login_resp = await client.post("/auth/telegram/widget", json=student_data)
    student_token = s_login_resp.json()["access_token"]

    # Student cannot update group settings (403)
    s_patch = await client.patch(
        f"/auth/groups/{group_id}/settings",
        json={"require_homework_moderation": False},
        headers={"Authorization": f"Bearer {student_token}"},
    )
    assert s_patch.status_code == 403

    # Elder updates group settings to False
    e_patch = await client.patch(
        f"/auth/groups/{group_id}/settings",
        json={"require_homework_moderation": False},
        headers={"Authorization": f"Bearer {elder_token}"},
    )
    assert e_patch.status_code == 200
    assert e_patch.json()["require_homework_moderation"] is False

    # Check GET /groups/{group_id}
    get_grp = await client.get(
        f"/auth/groups/{group_id}",
        headers={"Authorization": f"Bearer {elder_token}"},
    )
    assert get_grp.status_code == 200
    assert get_grp.json()["require_homework_moderation"] is False

    # Student GET /me returns group_require_homework_moderation == False
    s_me = await client.get(
        "/auth/me",
        headers={"Authorization": f"Bearer {student_token}"},
    )
    assert s_me.status_code == 200
    assert s_me.json()["group_require_homework_moderation"] is False
