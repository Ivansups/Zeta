"""FastAPI router for homework endpoints."""

import logging
import time
import uuid
from collections import deque
from datetime import UTC, date, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth.dependencies import (
    get_current_user,
    get_settings,
    verify_internal_api_secret,
)
from backend.auth.models import User
from backend.config import Settings
from backend.db.session import get_session
from backend.homework.models import Homework
from backend.homework.schemas import (
    CancelDraftResponse,
    ConfirmedHomeworkResponse,
    HomeworkCancelRequest,
    HomeworkCompletionResponse,
    HomeworkConfirmRequest,
    HomeworkCreate,
    HomeworkDraftResponse,
    HomeworkLLMParsed,
    HomeworkModerateRequest,
    HomeworkParsePreview,
    HomeworkParsePreviewRequest,
    HomeworkParseRequest,
    HomeworkParticipantRead,
    HomeworkParticipantStatusUpdate,
    HomeworkRead,
    HomeworkUpdate,
)
from backend.homework.service import HomeworkService
from backend.llm.client import LangChainLLMClient
from backend.llm.prompts import build_homework_parse_prompt
from backend.schedule.db_models import SchedulePair

logger = logging.getLogger(__name__)

PARSE_RATE_LIMIT_MAX = 20
PARSE_RATE_LIMIT_WINDOW_SEC = 60.0
_parse_rate_buckets: dict[uuid.UUID, deque[float]] = {}


def _check_parse_rate_limit(user_id: uuid.UUID) -> None:
    """Reject excessive /homework/parse calls per user in a 60s window."""
    now = time.monotonic()
    bucket = _parse_rate_buckets.setdefault(user_id, deque())
    while bucket and now - bucket[0] >= PARSE_RATE_LIMIT_WINDOW_SEC:
        bucket.popleft()
    if len(bucket) >= PARSE_RATE_LIMIT_MAX:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many requests, please wait a moment",
        )
    bucket.append(now)


router = APIRouter(prefix="/homework", tags=["homework"])


def _map_homework_to_read(
    hw: Homework, current_user_id: uuid.UUID | None = None
) -> HomeworkRead:
    group_name = hw.group.name if hw.group else None
    is_completed = bool(
        current_user_id and any(c.user_id == current_user_id for c in hw.completions)
    )

    participants_list = [
        HomeworkParticipantRead(
            user_id=p.user_id,
            display_name=p.user.display_name if p.user else None,
            is_submitted=p.is_submitted,
            submitted_at=p.submitted_at,
        )
        for p in hw.participants
    ]

    return HomeworkRead(
        id=hw.id,
        group_id=hw.group_id,
        group_name=group_name,
        schedule_pair_id=hw.schedule_pair_id,
        subgroup=hw.subgroup,
        title=hw.title,
        description=hw.description,
        subject=hw.subject,
        deadline=hw.deadline,
        lesson_date=hw.lesson_date,
        is_personal=hw.is_personal,
        status=hw.status,
        target_type=hw.target_type,
        moderation_comment=hw.moderation_comment,
        approved_by_id=hw.approved_by_id,
        edited_by_id=hw.edited_by_id,
        submitted_to_group_at=hw.submitted_to_group_at,
        is_completed=is_completed,
        participants=participants_list,
        created_by_id=hw.created_by_id,
        created_at=hw.created_at,
        updated_at=hw.updated_at,
    )


@router.post("", response_model=HomeworkRead, status_code=status.HTTP_201_CREATED)
async def create_homework(
    data: HomeworkCreate,
    current_user: Annotated[User, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> HomeworkRead:
    """Create a new homework task for the user's group."""
    service = HomeworkService(session=session)
    hw = await service.create_homework(user=current_user, data=data)
    return _map_homework_to_read(hw, current_user_id=current_user.id)


@router.get("", response_model=list[HomeworkRead])
async def list_homeworks(
    current_user: Annotated[User, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
    group_id: Annotated[uuid.UUID | None, Query(description="Group ID filter")] = None,
    subgroup: Annotated[int | None, Query(description="Subgroup filter")] = None,
    date_from: Annotated[datetime | None, Query(description="Deadline from")] = None,
    date_to: Annotated[datetime | None, Query(description="Deadline to")] = None,
) -> list[HomeworkRead]:
    """Retrieve homework tasks with role-based group and subgroup filtering."""
    service = HomeworkService(session=session)
    items = await service.get_homeworks(
        user=current_user,
        group_id=group_id,
        subgroup=subgroup,
        date_from=date_from,
        date_to=date_to,
    )
    return [_map_homework_to_read(hw, current_user_id=current_user.id) for hw in items]


async def _parse_homework_with_llm(
    text: str,
    user: User,
    session: AsyncSession,
    settings: Settings,
    service: HomeworkService,
) -> HomeworkParsePreview:
    """Analyze and fine-tune homework text via LLM, falling back to regex."""
    if settings.llm_api_key and settings.llm_api_key.get_secret_value().strip():
        try:
            subjects: list[str] = []
            schedule_lines: list[str] = []
            if user.group_id is not None:
                pair_stmt = select(SchedulePair).where(
                    SchedulePair.group_id == user.group_id
                )
                pair_res = await session.execute(pair_stmt)
                raw_items = pair_res.scalars().all()
                seen_lines: set[str] = set()
                for item in raw_items:
                    if isinstance(item, str):
                        subjects.append(item)
                        continue
                    subjects.append(item.subject)
                    sub_label = (
                        f"Подгруппа {item.subgroup}" if item.subgroup else "Вся группа"
                    )
                    teacher_label = item.teacher or "преподаватель не указан"
                    line = (
                        f"{item.day_of_week} {item.start_time} | "
                        f"{item.subject} | {teacher_label} | {sub_label}"
                    )
                    if line not in seen_lines:
                        seen_lines.add(line)
                        schedule_lines.append(line)

            today_iso = datetime.now(UTC).date().isoformat()
            prompt = build_homework_parse_prompt(
                raw_text=text,
                today_iso=today_iso,
                subjects=subjects,
                schedule_lines=schedule_lines,
            )
            llm_client = LangChainLLMClient.from_settings(settings)
            parsed = await llm_client.complete_structured(prompt, HomeworkLLMParsed)

            deadline_dt: datetime | None = None
            if parsed.deadline_date:
                try:
                    deadline_dt = datetime.combine(
                        date.fromisoformat(parsed.deadline_date[:10]),
                        datetime.min.time(),
                        tzinfo=UTC,
                    )
                except ValueError:
                    deadline_dt = None

            return HomeworkParsePreview(
                subject=parsed.subject.strip(),
                description=parsed.description.strip() or text,
                deadline=deadline_dt,
                subgroup=parsed.subgroup,
            )
        except Exception as err:
            logger.warning("LLM homework parse failed, falling back to regex: %s", err)

    return service.parse_preview(text)


@router.post("/parse", response_model=HomeworkParsePreview)
async def parse_homework_for_web(
    payload: HomeworkParsePreviewRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> HomeworkParsePreview:
    """Analyze and fine-tune free-form homework text via LLM with regex fallback."""
    text = payload.text.strip()
    if not text:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Homework text must not be empty",
        )
    _check_parse_rate_limit(current_user.id)

    service = HomeworkService(session=session)
    return await _parse_homework_with_llm(
        text=text,
        user=current_user,
        session=session,
        settings=settings,
        service=service,
    )


@router.get("/{homework_id}", response_model=HomeworkRead)
async def get_homework(
    homework_id: uuid.UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> HomeworkRead:
    """Retrieve details of a single homework assignment."""
    service = HomeworkService(session=session)
    hw = await service.get_homework_by_id(user=current_user, homework_id=homework_id)
    return _map_homework_to_read(hw, current_user_id=current_user.id)


@router.patch("/{homework_id}", response_model=HomeworkRead)
async def update_homework(
    homework_id: uuid.UUID,
    data: HomeworkUpdate,
    current_user: Annotated[User, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> HomeworkRead:
    """Update an existing homework assignment (elder, helper or admin)."""
    service = HomeworkService(session=session)
    hw = await service.update_homework(
        user=current_user, homework_id=homework_id, data=data
    )
    return _map_homework_to_read(hw, current_user_id=current_user.id)


@router.post("/{homework_id}/suggest", response_model=HomeworkRead)
async def suggest_homework(
    homework_id: uuid.UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> HomeworkRead:
    """Student suggests their personal task to their group."""
    service = HomeworkService(session=session)
    hw = await service.suggest_homework(user=current_user, homework_id=homework_id)
    return _map_homework_to_read(hw, current_user_id=current_user.id)


@router.post("/{homework_id}/recall", response_model=HomeworkRead)
async def recall_homework(
    homework_id: uuid.UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> HomeworkRead:
    """Student recalls their pending suggestion back to personal."""
    service = HomeworkService(session=session)
    hw = await service.recall_homework(user=current_user, homework_id=homework_id)
    return _map_homework_to_read(hw, current_user_id=current_user.id)


@router.post("/{homework_id}/moderate", response_model=HomeworkRead)
async def moderate_homework(
    homework_id: uuid.UUID,
    data: HomeworkModerateRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> HomeworkRead:
    """Elder moderates and approves/rejects proposed homework."""
    service = HomeworkService(session=session)
    hw = await service.moderate_homework(
        user=current_user, homework_id=homework_id, data=data
    )
    return _map_homework_to_read(hw, current_user_id=current_user.id)


@router.post(
    "/{homework_id}/participants/{user_id}/status",
    response_model=HomeworkParticipantRead,
)
async def update_participant_status(
    homework_id: uuid.UUID,
    user_id: uuid.UUID,
    data: HomeworkParticipantStatusUpdate,
    current_user: Annotated[User, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> HomeworkParticipantRead:
    """Elder marks submission status for a specific participant."""
    service = HomeworkService(session=session)
    part = await service.update_participant_status(
        user=current_user,
        homework_id=homework_id,
        target_user_id=user_id,
        data=data,
    )
    display_name = part.user.display_name if part.user else None
    return HomeworkParticipantRead(
        user_id=part.user_id,
        display_name=display_name,
        is_submitted=part.is_submitted,
        submitted_at=part.submitted_at,
    )


@router.post("/{homework_id}/complete", response_model=HomeworkCompletionResponse)
async def toggle_homework_completion(
    homework_id: uuid.UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> HomeworkCompletionResponse:
    """Toggle student's personal completion status."""
    service = HomeworkService(session=session)
    return await service.toggle_completion(user=current_user, homework_id=homework_id)


@router.delete("/{homework_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_homework(
    homework_id: uuid.UUID,
    current_user: Annotated[User, Depends(get_current_user)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> None:
    """Delete a homework assignment (elder, helper or admin)."""
    service = HomeworkService(session=session)
    await service.delete_homework(user=current_user, homework_id=homework_id)


@router.post("/parse-from-text", response_model=HomeworkDraftResponse)
async def parse_homework_from_text(
    payload: HomeworkParseRequest,
    session: Annotated[AsyncSession, Depends(get_session)],
    settings: Annotated[Settings, Depends(get_settings)],
    _: Annotated[None, Depends(verify_internal_api_secret)],
) -> HomeworkDraftResponse:
    """Parse unstructured homework text from Telegram Bot using LLM."""
    text = payload.text.strip()
    if not text:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Homework text must not be empty",
        )
    stmt = select(User).where(User.telegram_id == payload.telegram_id)
    res = await session.execute(stmt)
    user = res.scalar_one_or_none()
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not registered in Zeta",
        )
    if not user.group_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="User has no group assigned",
        )
    _check_parse_rate_limit(user.id)
    service = HomeworkService(session=session)
    preview = await _parse_homework_with_llm(
        text=text,
        user=user,
        session=session,
        settings=settings,
        service=service,
    )
    return await service.parse_text_to_draft(text=text, user=user, preview=preview)


@router.post("/confirm-draft", response_model=ConfirmedHomeworkResponse)
async def confirm_homework_draft(
    payload: HomeworkConfirmRequest,
    session: Annotated[AsyncSession, Depends(get_session)],
    _: Annotated[None, Depends(verify_internal_api_secret)],
) -> ConfirmedHomeworkResponse:
    """Confirm and persist a parsed homework draft."""
    stmt = select(User).where(User.telegram_id == payload.telegram_id)
    res = await session.execute(stmt)
    user = res.scalar_one_or_none()
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not registered in Zeta",
        )
    if not user.group_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="User has no group assigned",
        )
    service = HomeworkService(session=session)
    return await service.confirm_draft(user=user, draft_id=payload.draft_id)


@router.post("/cancel-draft", response_model=CancelDraftResponse)
async def cancel_homework_draft(
    payload: HomeworkCancelRequest,
    session: Annotated[AsyncSession, Depends(get_session)],
    _: Annotated[None, Depends(verify_internal_api_secret)],
) -> CancelDraftResponse:
    """Cancel and delete a parsed homework draft."""
    stmt = select(User).where(User.telegram_id == payload.telegram_id)
    res = await session.execute(stmt)
    user = res.scalar_one_or_none()
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User not registered in Zeta",
        )
    if not user.group_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="User has no group assigned",
        )
    service = HomeworkService(session=session)
    await service.cancel_draft(user=user, draft_id=payload.draft_id)
    return CancelDraftResponse(status="ok", draft_id=payload.draft_id)
