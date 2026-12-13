"""FastAPI router for LLM endpoints."""

import logging
import time
from collections import deque
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth.dependencies import (
    get_settings,
    verify_internal_api_secret,
    verify_telegram_user_allowed,
)
from backend.auth.models import User
from backend.config import Settings
from backend.db.session import get_session
from backend.homework.models import Homework
from backend.llm.client import LangChainLLMClient
from backend.llm.prompts import build_student_qa_prompt
from backend.schedule.db_models import SchedulePair

logger = logging.getLogger(__name__)

ASK_RATE_LIMIT_MAX = 20
ASK_RATE_LIMIT_WINDOW_SEC = 60.0
_ask_rate_buckets: dict[int, deque[float]] = {}


def _check_ask_rate_limit(telegram_id: int) -> None:
    """Reject excessive /llm/ask calls per telegram_id in a 60s window."""
    now = time.monotonic()
    bucket = _ask_rate_buckets.setdefault(telegram_id, deque())
    while bucket and now - bucket[0] >= ASK_RATE_LIMIT_WINDOW_SEC:
        bucket.popleft()
    if len(bucket) >= ASK_RATE_LIMIT_MAX:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many requests, please wait a moment",
        )
    bucket.append(now)


class AskRequest(BaseModel):
    telegram_id: int
    question: str = Field(..., min_length=1, max_length=1000)


class HomeworkItemResponse(BaseModel):
    subject: str
    description: str
    deadline: str | None = None
    subgroup: int | None = None


class AskResponse(BaseModel):
    answer: str
    items: list[HomeworkItemResponse] = Field(default_factory=list)


router = APIRouter(prefix="/llm", tags=["llm"])


@router.post("/ask", response_model=AskResponse)
async def ask_llm(
    payload: AskRequest,
    session: Annotated[AsyncSession, Depends(get_session)],
    settings: Annotated[Settings, Depends(get_settings)],
    _: Annotated[None, Depends(verify_internal_api_secret)],
) -> AskResponse:
    """Answer student questions using LLM or structured context."""
    question = payload.question.strip()
    if not question:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Question must not be empty",
        )
    verify_telegram_user_allowed(payload.telegram_id, None, settings)
    _check_ask_rate_limit(payload.telegram_id)

    stmt = select(User).where(User.telegram_id == payload.telegram_id)
    res = await session.execute(stmt)
    user = res.scalar_one_or_none()

    if user is None:
        return AskResponse(
            answer=(
                "Привет! Ты пока не привязал Telegram к учебной группе в Zeta. "
                "Открой веб-кабинет для настройки."
            ),
            items=[],
        )

    if not user.group_id:
        return AskResponse(
            answer=(
                "У тебя пока не выбрана учебная группа. Укажи её в настройках профиля."
            ),
            items=[],
        )

    hw_filters = [
        Homework.group_id == user.group_id,
        Homework.is_personal.is_(False),
        Homework.status == "approved",
    ]
    if user.subgroup_number is not None:
        hw_filters.append(
            or_(
                Homework.subgroup.is_(None),
                Homework.subgroup == user.subgroup_number,
            )
        )

    hw_stmt = (
        select(Homework)
        .where(*hw_filters)
        .order_by(Homework.deadline.asc().nulls_last())
        .limit(10)
    )
    hw_res = await session.execute(hw_stmt)
    homeworks = hw_res.scalars().all()

    items = [
        HomeworkItemResponse(
            subject=hw.subject or hw.title,
            description=hw.description,
            deadline=hw.deadline.isoformat() if hw.deadline else None,
            subgroup=hw.subgroup,
        )
        for hw in homeworks
    ]

    if settings.llm_api_key and settings.llm_api_key.get_secret_value().strip():
        try:
            llm_client = LangChainLLMClient.from_settings(settings)
            hw_context_lines = []
            for hw, item in zip(homeworks, items, strict=True):
                subgroup_str = (
                    f" (подгруппа {item.subgroup})"
                    if item.subgroup
                    else " (вся группа)"
                )
                deadline_str = (
                    f", дедлайн: {hw.deadline.strftime('%d.%m.%Y %H:%M')}"
                    if hw.deadline
                    else ""
                )
                hw_context_lines.append(
                    f"- {item.subject}{subgroup_str}: {item.description}{deadline_str}"
                )

            hw_context = (
                "\n".join(hw_context_lines)
                if hw_context_lines
                else "Нет актуальных домашних заданий."
            )

            pair_stmt = select(SchedulePair).where(
                SchedulePair.group_id == user.group_id
            )
            pair_res = await session.execute(pair_stmt)
            schedule_pairs = pair_res.scalars().all()
            schedule_lines: list[str] = []
            for pair in schedule_pairs:
                if not hasattr(pair, "subject"):
                    continue
                if (
                    user.subgroup_number is not None
                    and pair.subgroup is not None
                    and pair.subgroup != user.subgroup_number
                ):
                    continue
                teacher_str = f" · {pair.teacher}" if pair.teacher else ""
                room_str = f" ({pair.room})" if pair.room else ""
                schedule_lines.append(
                    f"- {pair.day_of_week} {pair.start_time}: "
                    f"{pair.subject}{teacher_str}{room_str}"
                )
            schedule_context = (
                "\n".join(schedule_lines[:50]) if schedule_lines else None
            )

            prompt = build_student_qa_prompt(
                question=question,
                context=hw_context,
                schedule_context=schedule_context,
            )
            llm_answer = await llm_client.ainvoke_text(prompt)
            return AskResponse(answer=llm_answer.strip(), items=items)
        except Exception as err:
            logger.warning("LLM generation failed, falling back to heuristic: %s", err)

    if not items:
        return AskResponse(
            answer="На ближайшие дни заданий для твоей группы не найдено! 🎉",
            items=[],
        )

    answer_text = (
        f"Найдено актуальных заданий: {len(items)}. Подробности в списке ниже:"
    )
    return AskResponse(answer=answer_text, items=items)
