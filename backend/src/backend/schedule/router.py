"""HTTP API for importing and querying schedule timetables."""

import asyncio
import uuid
from io import BytesIO
from typing import Annotated

import openpyxl
from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth.dependencies import RequireHelper, get_optional_user
from backend.auth.models import User
from backend.db.session import get_session
from backend.schedule.db_models import SchedulePair
from backend.schedule.dependencies import get_llm_fallback_service
from backend.schedule.excel_parser import ScheduleExcelParser, ScheduleStructureError
from backend.schedule.llm_fallback import LLMFallbackService
from backend.schedule.models import ScheduleParseResult, WorkbookInspection
from backend.schedule.permissions import assert_can_manage_group_schedule
from backend.schedule.schemas import (
    ScheduleImportResponse,
    SchedulePairCreate,
    SchedulePairRead,
    SchedulePairUpdate,
)
from backend.schedule.service import ScheduleStorageService

router = APIRouter(prefix="/schedule", tags=["schedule"])


def _notes_to_list(notes: list[str] | str | None) -> list[str]:
    """Normalize JSONB note arrays and legacy comma-separated strings."""
    if isinstance(notes, list):
        return [note.strip() for note in notes if note.strip()]
    if isinstance(notes, str):
        return [note.strip() for note in notes.split(",") if note.strip()]
    return []


def _scoped_group(
    group_id: uuid.UUID | None,
    group_name: str | None,
    user: User | None,
) -> tuple[uuid.UUID | None, str | None]:
    """Prefer an explicit group; otherwise read the signed-in user's own group.

    Lets the dashboard ask for its week without waiting for ``/auth/me`` first,
    while anonymous callers (the bot) still have to address a group explicitly.
    """
    if group_id or group_name:
        return group_id, group_name
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Either group_id or group_name must be provided",
        )
    return user.group_id, None


def _map_pair_to_read(pair: SchedulePair) -> SchedulePairRead:
    notes_list = _notes_to_list(pair.notes)
    group_name = pair.group.name if pair.group else None
    return SchedulePairRead(
        id=pair.id,
        group_id=pair.group_id,
        group_name=group_name,
        subgroup=pair.subgroup,
        day_of_week=pair.day_of_week,
        pair_number=pair.pair_number,
        start_time=pair.start_time,
        end_time=pair.end_time,
        week_parity=pair.week_parity,
        subject=pair.subject,
        subject_id=pair.subject_id,
        teacher=pair.teacher,
        teacher_title=pair.teacher_title,
        room=pair.room,
        is_online=pair.is_online,
        lesson_type=pair.lesson_type,
        notes=notes_list,
    )


MAX_WORKBOOK_BYTES = 10 * 1024 * 1024


async def _load_workbook(file: UploadFile) -> openpyxl.Workbook:
    """Read an uploaded .xlsx file into a workbook or raise a clear HTTP error."""
    if not file.filename or not file.filename.lower().endswith(".xlsx"):
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Only .xlsx files are supported",
        )

    content = await file.read()
    if len(content) > MAX_WORKBOOK_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            detail="Workbook file is too large (max 10 MB)",
        )
    try:
        return await asyncio.to_thread(
            openpyxl.load_workbook, BytesIO(content), data_only=True
        )
    except Exception as err:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Cannot read the uploaded workbook",
        ) from err


@router.post("/inspect-workbook", response_model=WorkbookInspection)
async def inspect_schedule_workbook(
    _: RequireHelper,
    file: Annotated[UploadFile, File(description="Excel timetable (.xlsx)")],
) -> WorkbookInspection:
    """Return schedule sheets, courses and groups found in the header."""
    workbook = await _load_workbook(file)
    parser = ScheduleExcelParser()
    try:
        return parser.inspect_workbook(workbook)
    except ScheduleStructureError as err:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(err),
        ) from err


@router.post("/parse", response_model=ScheduleParseResult)
async def parse_schedule_workbook(
    _: RequireHelper,
    file: Annotated[UploadFile, File(description="Excel timetable (.xlsx)")],
    llm_service: Annotated[LLMFallbackService, Depends(get_llm_fallback_service)],
    sheet_name: Annotated[str | None, Query(description="Schedule sheet name")] = None,
    course: Annotated[int | None, Query(description="Course number")] = None,
    group_name: Annotated[
        str | None, Query(description="Group column label in the file")
    ] = None,
) -> ScheduleParseResult:
    """Parse an uploaded timetable and return extracted lessons without saving."""
    workbook = await _load_workbook(file)

    parser = ScheduleExcelParser(llm_service=llm_service)
    try:
        return await parser.parse_workbook(
            workbook, sheet_name=sheet_name, course=course, group_name=group_name
        )
    except ScheduleStructureError as err:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(err),
        ) from err


@router.post("/import", response_model=ScheduleImportResponse)
async def import_schedule_workbook(
    current_user: RequireHelper,
    file: Annotated[UploadFile, File(description="Excel timetable (.xlsx)")],
    llm_service: Annotated[LLMFallbackService, Depends(get_llm_fallback_service)],
    session: Annotated[AsyncSession, Depends(get_session)],
    group_name: Annotated[str, Query(description="Group column label in the file")],
    target_group_id: Annotated[
        uuid.UUID,
        Query(description="Platform group that owns the imported pairs"),
    ],
    sheet_name: Annotated[str, Query(description="Schedule sheet name")],
    course: Annotated[int, Query(description="Course number")],
) -> ScheduleImportResponse:
    """Parse an Excel timetable and save it as the target group's timetable.

    The Excel header label only selects columns inside the file. The imported
    pairs always belong to the explicitly chosen ``target_group_id``.
    """
    storage_service = ScheduleStorageService(session=session)
    try:
        target_group = await storage_service.resolve_import_target(
            target_group_id, current_user
        )
    except LookupError as err:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(err),
        ) from err
    except PermissionError as err:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=str(err),
        ) from err

    # Release the pooled connection: regex and LLM parsing can take a while.
    await session.commit()

    workbook = await _load_workbook(file)

    parser = ScheduleExcelParser(llm_service=llm_service)
    try:
        parse_result = await parser.parse_workbook(
            workbook, sheet_name=sheet_name, course=course, group_name=group_name
        )
    except ScheduleStructureError as err:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(err),
        ) from err

    try:
        stats = await storage_service.replace_group_schedule(
            parse_result.lessons, group=target_group
        )
    except LookupError as err:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(err),
        ) from err
    except ValueError as err:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=str(err),
        ) from err

    return ScheduleImportResponse(
        status="ok",
        groups_processed=stats["groups_processed"],
        pairs_saved=stats["pairs_saved"],
        parse_stats={
            "total_cells": parse_result.total_cells_processed,
            "regex_parsed": parse_result.regex_parsed_count,
            "llm_parsed": parse_result.llm_parsed_count,
            "unresolved": parse_result.unresolved_count,
        },
    )


@router.get("/day", response_model=list[SchedulePairRead])
async def get_day_schedule(
    session: Annotated[AsyncSession, Depends(get_session)],
    day: Annotated[str, Query(description="Day of week (e.g. 'Понедельник')")],
    current_user: Annotated[User | None, Depends(get_optional_user)],
    group_id: Annotated[uuid.UUID | None, Query(description="Group ID")] = None,
    group_name: Annotated[str | None, Query(description="Group name")] = None,
    subgroup: Annotated[int | None, Query(description="Subgroup (1 or 2)")] = None,
    parity: Annotated[str | None, Query(description="Week parity")] = None,
) -> list[SchedulePairRead]:
    """Retrieve schedule pairs for a single day with subgroup filtering."""
    group_id, group_name = _scoped_group(group_id, group_name, current_user)
    if group_id is None and group_name is None:
        return []

    storage_service = ScheduleStorageService(session=session)
    pairs = await storage_service.get_day_schedule(
        group_id=group_id,
        group_name=group_name,
        day_of_week=day,
        subgroup=subgroup,
        week_parity=parity,
    )
    return [_map_pair_to_read(p) for p in pairs]


@router.get("/week", response_model=list[SchedulePairRead])
async def get_week_schedule(
    session: Annotated[AsyncSession, Depends(get_session)],
    current_user: Annotated[User | None, Depends(get_optional_user)],
    group_id: Annotated[uuid.UUID | None, Query(description="Group ID")] = None,
    group_name: Annotated[str | None, Query(description="Group name")] = None,
    subgroup: Annotated[int | None, Query(description="Subgroup (1 or 2)")] = None,
    parity: Annotated[str | None, Query(description="Week parity filter")] = None,
) -> list[SchedulePairRead]:
    """Retrieve full weekly schedule grid for a group with subgroup filtering."""
    group_id, group_name = _scoped_group(group_id, group_name, current_user)
    if group_id is None and group_name is None:
        return []

    storage_service = ScheduleStorageService(session=session)
    pairs = await storage_service.get_week_schedule(
        group_id=group_id,
        group_name=group_name,
        subgroup=subgroup,
        week_parity=parity,
    )
    return [_map_pair_to_read(p) for p in pairs]


@router.post(
    "/pairs",
    response_model=SchedulePairRead,
    status_code=status.HTTP_201_CREATED,
)
async def create_schedule_pair(
    data: SchedulePairCreate,
    current_user: RequireHelper,
    session: Annotated[AsyncSession, Depends(get_session)],
) -> SchedulePairRead:
    """Add a new lesson pair to the schedule."""
    target_group_id = data.group_id or current_user.group_id
    if not target_group_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="group_id must be provided or user must be assigned to a group",
        )

    await assert_can_manage_group_schedule(current_user, target_group_id, session)

    storage_service = ScheduleStorageService(session=session)
    try:
        pair = await storage_service.create_pair(group_id=target_group_id, data=data)
    except IntegrityError as err:
        await session.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Пара на этот слот уже существует",
        ) from err
    # Ensure group relation is loaded for response
    loaded_pair = await storage_service.get_pair(pair.id)
    return _map_pair_to_read(loaded_pair or pair)


@router.patch("/pairs/{pair_id}", response_model=SchedulePairRead)
async def update_schedule_pair(
    pair_id: uuid.UUID,
    data: SchedulePairUpdate,
    current_user: RequireHelper,
    session: Annotated[AsyncSession, Depends(get_session)],
) -> SchedulePairRead:
    """Update details of an existing schedule pair."""
    storage_service = ScheduleStorageService(session=session)
    pair = await storage_service.get_pair(pair_id)
    if not pair:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Schedule pair not found",
        )

    await assert_can_manage_group_schedule(current_user, pair.group_id, session)

    try:
        updated = await storage_service.update_pair(pair=pair, data=data)
    except IntegrityError as err:
        await session.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Пара на этот слот уже существует",
        ) from err
    return _map_pair_to_read(updated)


@router.delete("/pairs/{pair_id}", status_code=status.HTTP_200_OK)
async def delete_schedule_pair(
    pair_id: uuid.UUID,
    current_user: RequireHelper,
    session: Annotated[AsyncSession, Depends(get_session)],
) -> dict[str, str]:
    """Delete a schedule pair by ID."""
    storage_service = ScheduleStorageService(session=session)
    pair = await storage_service.get_pair(pair_id)
    if not pair:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Schedule pair not found",
        )

    await assert_can_manage_group_schedule(current_user, pair.group_id, session)

    await storage_service.delete_pair(pair=pair)
    return {"status": "deleted", "id": str(pair_id)}
