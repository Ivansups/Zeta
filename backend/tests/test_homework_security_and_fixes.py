"""Tests for homework security, data isolation, and crowdsourcing visibility."""

import uuid
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import HTTPException

from backend.auth.models import User
from backend.homework.models import Homework
from backend.homework.schemas import HomeworkUpdate
from backend.homework.service import HomeworkService


def _user(
    role: str = "student",
    group_id: uuid.UUID | None = None,
    user_id: uuid.UUID | None = None,
) -> User:
    return User(
        id=user_id or uuid.uuid4(),
        telegram_id=12345678,
        role=role,
        group_id=group_id,
        subgroup_number=1,
        token_version=1,
    )


@pytest.mark.asyncio
async def test_get_homework_by_id_isolates_personal_task_from_peers() -> None:
    """A student cannot access another student's personal homework by ID."""
    mock_session = AsyncMock()
    service = HomeworkService(session=mock_session)

    student_a = _user(role="student", group_id=uuid.uuid4())
    student_b = _user(role="student", group_id=student_a.group_id)

    personal_hw = Homework(
        id=uuid.uuid4(),
        title="Личный конспект",
        description="Не для всех",
        deadline=None,
        created_by_id=student_a.id,
        group_id=None,
        is_personal=True,
        status="approved",
    )

    mock_res = MagicMock()
    mock_res.scalar_one_or_none.return_value = personal_hw
    mock_session.execute.return_value = mock_res

    with pytest.raises(HTTPException) as exc_info:
        await service.get_homework_by_id(user=student_b, homework_id=personal_hw.id)

    assert exc_info.value.status_code in (403, 404)


@pytest.mark.asyncio
async def test_student_cannot_turn_personal_homework_to_group_via_patch() -> None:
    """Non-privileged author cannot flip is_personal to False via update_homework."""
    mock_session = AsyncMock()
    service = HomeworkService(session=mock_session)

    student = _user(role="student", group_id=uuid.uuid4())
    hw = Homework(
        id=uuid.uuid4(),
        title="Мое личное ДЗ",
        description="Описание",
        deadline=None,
        created_by_id=student.id,
        group_id=student.group_id,
        is_personal=True,
        status="approved",
    )

    mock_res = MagicMock()
    mock_res.scalar_one_or_none.return_value = hw
    mock_session.execute.return_value = mock_res

    # Mock _is_privileged_for_group to return False
    service._is_privileged_for_group = AsyncMock(return_value=False)  # type: ignore[method-assign]

    data = HomeworkUpdate(is_personal=False)
    with pytest.raises(HTTPException) as exc_info:
        await service.update_homework(user=student, homework_id=hw.id, data=data)

    assert exc_info.value.status_code == 403
    assert "Cannot change homework type" in exc_info.value.detail


@pytest.mark.asyncio
async def test_elder_turning_group_homework_personal_clears_schedule_pair_id() -> None:
    """Converting group homework to personal detaches its stale schedule_pair_id."""
    mock_session = AsyncMock()
    service = HomeworkService(session=mock_session)

    elder = _user(role="elder", group_id=uuid.uuid4())
    hw = Homework(
        id=uuid.uuid4(),
        title="Общая задача",
        description="Описание",
        deadline=None,
        created_by_id=elder.id,
        group_id=elder.group_id,
        schedule_pair_id=uuid.uuid4(),
        is_personal=False,
        status="approved",
    )

    mock_res = MagicMock()
    mock_res.scalar_one_or_none.return_value = hw
    mock_session.execute.return_value = mock_res
    service._is_privileged_for_group = AsyncMock(return_value=True)  # type: ignore[method-assign]
    service._refresh_related = AsyncMock()  # type: ignore[method-assign]

    updated = await service.update_homework(
        user=elder, homework_id=hw.id, data=HomeworkUpdate(is_personal=True)
    )

    assert updated.is_personal is True
    assert updated.schedule_pair_id is None


@pytest.mark.asyncio
async def test_toggle_completion_verifies_access_and_existence() -> None:
    """Toggling completion on a non-existent task raises 404."""
    mock_session = AsyncMock()
    service = HomeworkService(session=mock_session)

    student = _user(role="student", group_id=uuid.uuid4())
    mock_res = MagicMock()
    mock_res.scalar_one_or_none.return_value = None
    mock_session.execute.return_value = mock_res

    with pytest.raises(HTTPException) as exc_info:
        await service.toggle_completion(user=student, homework_id=uuid.uuid4())

    assert exc_info.value.status_code == 404


@pytest.mark.asyncio
async def test_suggest_already_published_task_rejected() -> None:
    """Cannot re-suggest an already approved group homework."""
    mock_session = AsyncMock()
    service = HomeworkService(session=mock_session)

    student = _user(role="student", group_id=uuid.uuid4())
    hw = Homework(
        id=uuid.uuid4(),
        title="Опубликованное задание",
        description="Уже в группе",
        created_by_id=student.id,
        group_id=student.group_id,
        is_personal=False,
        status="approved",
    )

    mock_res = MagicMock()
    mock_res.scalar_one_or_none.return_value = hw
    mock_session.execute.return_value = mock_res

    with pytest.raises(HTTPException) as exc_info:
        await service.suggest_homework(user=student, homework_id=hw.id)

    assert exc_info.value.status_code == 400


@pytest.mark.asyncio
async def test_moderate_requires_pending_approval_status() -> None:
    """Cannot moderate a homework that is not in pending_approval status."""
    mock_session = AsyncMock()
    service = HomeworkService(session=mock_session)

    elder = _user(role="elder", group_id=uuid.uuid4())
    hw = Homework(
        id=uuid.uuid4(),
        title="Задание",
        description="Описание",
        created_by_id=uuid.uuid4(),
        group_id=elder.group_id,
        is_personal=False,
        status="approved",
    )

    mock_res = MagicMock()
    mock_res.scalar_one_or_none.return_value = hw
    mock_session.execute.return_value = mock_res
    service._is_privileged_for_group = AsyncMock(return_value=True)  # type: ignore[method-assign]

    from backend.homework.schemas import HomeworkModerateRequest

    with pytest.raises(HTTPException) as exc_info:
        await service.moderate_homework(
            user=elder,
            homework_id=hw.id,
            data=HomeworkModerateRequest(action="approve"),
        )

    assert exc_info.value.status_code == 400
    assert "Только задания на рассмотрении" in exc_info.value.detail
