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
