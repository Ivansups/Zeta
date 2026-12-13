"""Unit tests for LLM-backed homework analysis and fine-tuning."""

import uuid
from datetime import datetime
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from httpx import ASGITransport, AsyncClient

from backend.auth.dependencies import get_current_user, get_settings
from backend.auth.models import RoleEnum, User
from backend.config import Settings
from backend.db.session import get_session
from backend.homework.schemas import HomeworkLLMParsed
from backend.main import app


@pytest.mark.asyncio
async def test_homework_parse_uses_llm_for_any_authenticated_user() -> None:
    """Students (not only managers) can analyze and fine-tune homework via LLM."""
    student = User(
        id=uuid.uuid4(),
        telegram_id=123456,
        role=RoleEnum.STUDENT.value,
        group_id=uuid.uuid4(),
    )
    settings = Settings(
        database_url="postgresql+asyncpg://zeta:zeta@localhost:5432/zeta",
        llm_api_key="test-key",
    )
    mock_session = AsyncMock()
    mock_subjects_res = MagicMock()
    mock_subjects_res.scalars.return_value.all.return_value = ["Математический анализ"]
    mock_session.execute.return_value = mock_subjects_res

    fake_llm = MagicMock()
    fake_llm.complete_structured = AsyncMock(
        return_value=HomeworkLLMParsed(
            subject="Математический анализ",
            description="Решить задачи №12–18 из сборника Демидовича.",
            deadline_date="2026-12-17",
            subgroup=1,
        )
    )

    app.dependency_overrides[get_current_user] = lambda: student
    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_session] = lambda: mock_session
    try:
        with patch(
            "backend.homework.router.LangChainLLMClient.from_settings",
            return_value=fake_llm,
        ):
            transport = ASGITransport(app=app)
            async with AsyncClient(transport=transport, base_url="http://test") as c:
                resp = await c.post(
                    "/homework/parse",
                    json={"text": "по матану к четвергу 1 подгруппа 12-18 демидович"},
                )
        assert resp.status_code == 200
        data = resp.json()
        assert data["subject"] == "Математический анализ"
        assert data["description"] == "Решить задачи №12–18 из сборника Демидовича."
        assert data["subgroup"] == 1
        deadline = datetime.fromisoformat(data["deadline"])
        assert deadline.date().isoformat() == "2026-12-17"
    finally:
        app.dependency_overrides.pop(get_current_user, None)
        app.dependency_overrides.pop(get_settings, None)
        app.dependency_overrides.pop(get_session, None)


@pytest.mark.asyncio
async def test_homework_parse_falls_back_to_regex_when_llm_fails() -> None:
    """When LLM fails, /homework/parse falls back to regex preview instead of 500."""
    student = User(
        id=uuid.uuid4(),
        telegram_id=123456,
        role=RoleEnum.STUDENT.value,
        group_id=None,
    )
    settings = Settings(
        database_url="postgresql+asyncpg://zeta:zeta@localhost:5432/zeta",
        llm_api_key="test-key",
    )
    fake_llm = MagicMock()
    fake_llm.complete_structured = AsyncMock(side_effect=RuntimeError("LLM down"))

    app.dependency_overrides[get_current_user] = lambda: student
    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_session] = lambda: AsyncMock()
    try:
        with patch(
            "backend.homework.router.LangChainLLMClient.from_settings",
            return_value=fake_llm,
        ):
            transport = ASGITransport(app=app)
            async with AsyncClient(transport=transport, base_url="http://test") as c:
                resp = await c.post(
                    "/homework/parse",
                    json={"text": "по физике решить задачи 1-5"},
                )
        assert resp.status_code == 200
        data = resp.json()
        assert data["description"]
    finally:
        app.dependency_overrides.pop(get_current_user, None)
        app.dependency_overrides.pop(get_settings, None)
        app.dependency_overrides.pop(get_session, None)


def test_homework_parse_prompt_requests_supported_markdown() -> None:
    """Prompt asks LLM to format description using the supported Markdown subset."""
    from backend.llm.prompts import build_homework_parse_prompt

    prompt = build_homework_parse_prompt("сделать лабу 1 и 2", "2026-12-13")
    assert "Markdown" in prompt
    assert "**" in prompt
    assert "`- `" in prompt


def test_homework_parse_prompt_includes_schedule_teachers_and_days() -> None:
    """Prompt includes teacher names and days from schedule for shorthand resolution."""
    from backend.llm.prompts import build_homework_parse_prompt

    prompt = build_homework_parse_prompt(
        "дз сапронов переломы шины",
        "2026-12-13",
        schedule_lines=["Четверг 10:45 | Первая помощь | Сапронов А.В. | Вся группа"],
    )
    assert "Сапронов А.В." in prompt
    assert "Первая помощь" in prompt
    assert "Четверг" in prompt


@pytest.mark.asyncio
async def test_parse_text_to_draft_rejects_user_without_group_before_llm() -> None:
    """Users without group_id get 400 before any LLM call is made."""
    user_no_group = User(
        id=uuid.uuid4(),
        telegram_id=777999,
        role=RoleEnum.STUDENT.value,
        group_id=None,
    )
    settings = Settings(
        database_url="postgresql+asyncpg://zeta:zeta@localhost:5432/zeta",
        llm_api_key="test-key",
    )
    mock_session = AsyncMock()
    mock_user_res = MagicMock()
    mock_user_res.scalar_one_or_none.return_value = user_no_group
    mock_session.execute.return_value = mock_user_res

    fake_llm = MagicMock()
    fake_llm.complete_structured = AsyncMock()

    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_session] = lambda: mock_session
    try:
        with patch(
            "backend.homework.router.LangChainLLMClient.from_settings",
            return_value=fake_llm,
        ):
            transport = ASGITransport(app=app)
            async with AsyncClient(transport=transport, base_url="http://test") as c:
                resp = await c.post(
                    "/homework/parse-from-text",
                    json={"telegram_id": 777999, "text": "дз матан 1-5"},
                )
        assert resp.status_code == 400
        fake_llm.complete_structured.assert_not_awaited()
    finally:
        app.dependency_overrides.pop(get_settings, None)
        app.dependency_overrides.pop(get_session, None)


@pytest.mark.asyncio
async def test_parse_text_to_draft_allows_student_with_llm() -> None:
    """Students can create bot drafts via LLM and confirm them as pending."""
    from backend.homework.models import HomeworkDraft

    group_id = uuid.uuid4()
    student = User(
        id=uuid.uuid4(),
        telegram_id=777888,
        role=RoleEnum.STUDENT.value,
        group_id=group_id,
    )
    settings = Settings(
        database_url="postgresql+asyncpg://zeta:zeta@localhost:5432/zeta",
        llm_api_key="test-key",
    )

    mock_session = AsyncMock()
    mock_session.add = MagicMock()
    mock_user_res = MagicMock()
    mock_user_res.scalar_one_or_none.return_value = student
    mock_subj_res = MagicMock()
    mock_subj_res.scalars.return_value.all.return_value = ["Математический анализ"]
    mock_session.execute.side_effect = [mock_user_res, mock_subj_res]

    async def fake_refresh(obj: object) -> None:
        if isinstance(obj, HomeworkDraft) and obj.id is None:
            obj.id = uuid.uuid4()

    mock_session.refresh.side_effect = fake_refresh

    fake_llm = MagicMock()
    fake_llm.complete_structured = AsyncMock(
        return_value=HomeworkLLMParsed(
            subject="Математический анализ",
            description="- Решить номера **12–18**.",
            deadline_date="2026-12-17",
            subgroup=1,
        )
    )

    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_session] = lambda: mock_session
    try:
        with patch(
            "backend.homework.router.LangChainLLMClient.from_settings",
            return_value=fake_llm,
        ):
            transport = ASGITransport(app=app)
            async with AsyncClient(transport=transport, base_url="http://test") as c:
                resp = await c.post(
                    "/homework/parse-from-text",
                    json={
                        "telegram_id": 777888,
                        "text": "по матану 12-18 1 подгруппа к четвергу",
                    },
                )
        assert resp.status_code == 200
        data = resp.json()
        assert data["subject"] == "Математический анализ"
        assert data["description"] == "- Решить номера **12–18**."
        assert data["subgroup"] == 1
    finally:
        app.dependency_overrides.pop(get_settings, None)
        app.dependency_overrides.pop(get_session, None)
