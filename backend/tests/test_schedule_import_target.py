"""Import decouples the Excel group label from the platform group name.

The timetable comes only from the file: the group the user explicitly targets
owns the imported pairs, and the header label is stored as-is, never resolved
back into ``Group.name``.
"""

import uuid
from datetime import UTC, datetime
from io import BytesIO

from httpx import AsyncClient
from openpyxl.workbook import Workbook
from openpyxl.worksheet.worksheet import Worksheet
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth.models import Group, RoleEnum, User
from backend.auth.security import create_access_token
from backend.config import Settings
from backend.schedule.db_models import SchedulePair

SHEET = "Расписание (бак., спец.)"
XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
HEADER_GROUP = "11 группа"
PLATFORM_GROUP = "ИБ 11"


def _to_bytes(wb: Workbook) -> bytes:
    buffer = BytesIO()
    wb.save(buffer)
    return buffer.getvalue()


async def _auth_headers(
    db_session: AsyncSession,
    settings: Settings,
    *,
    telegram_id: int,
    role: str,
    group_id: uuid.UUID | None = None,
) -> dict[str, str]:
    user = User(telegram_id=telegram_id, role=role, token_version=1, group_id=group_id)
    db_session.add(user)
    await db_session.flush()
    token = create_access_token(
        subject=str(user.id),
        role=user.role,
        token_version=user.token_version,
        secret_key=settings.jwt_secret_key,
        algorithm=settings.jwt_algorithm,
    )
    return {"Authorization": f"Bearer {token}"}


async def _admin_headers(
    db_session: AsyncSession, settings: Settings
) -> dict[str, str]:
    return await _auth_headers(
        db_session, settings, telegram_id=9001, role=RoleEnum.ADMIN.value
    )


def _workbook_with_header_group() -> tuple[Workbook, Worksheet]:
    """Single-group workbook whose header label differs from the platform name."""
    wb = Workbook()
    ws = wb.active
    ws.title = SHEET
    ws["A1"] = "День недели"
    ws["B1"] = "Часы звонков"
    ws["C1"] = "1 курс"
    ws["C2"] = HEADER_GROUP
    ws["C3"] = 'Направление "Информационная безопасность"'
    ws["C4"] = "профиль"
    ws["A5"] = "Понедельник"
    ws["B5"] = "8:00 - 9:35"
    ws["C5"] = "Математический анализ ст.преп. Иванов И.И. 101"
    return wb, ws


async def _platform_group(
    db_session: AsyncSession, name: str = PLATFORM_GROUP
) -> Group:
    group = Group(name=name, faculty="ФКН", university="ВГУ")
    db_session.add(group)
    await db_session.flush()
    return group


async def test_import_writes_to_selected_group_despite_header_label(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """Header ``11 группа`` must not be resolved into a platform group by name."""
    target = await _platform_group(db_session)
    wb, _ = _workbook_with_header_group()

    response = await client.post(
        "/schedule/import",
        headers=await _admin_headers(db_session, test_settings),
        params={
            "sheet_name": SHEET,
            "course": "1",
            "group_name": HEADER_GROUP,
            "target_group_id": str(target.id),
        },
        files={"file": ("schedule.xlsx", _to_bytes(wb), XLSX_MIME)},
    )

    assert response.status_code == 200, response.text
    assert response.json()["groups_processed"] == 1
    assert response.json()["pairs_saved"] == 1

    pairs = (await db_session.execute(select(SchedulePair))).scalars().all()
    assert [pair.group_id for pair in pairs] == [target.id]

    header_group = (
        await db_session.execute(select(Group).where(Group.name == HEADER_GROUP))
    ).scalar_one_or_none()
    assert header_group is None


async def test_import_requires_target_group(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """Without an explicit target group the import is a client error."""
    wb, _ = _workbook_with_header_group()

    response = await client.post(
        "/schedule/import",
        headers=await _admin_headers(db_session, test_settings),
        params={"sheet_name": SHEET, "course": "1", "group_name": HEADER_GROUP},
        files={"file": ("schedule.xlsx", _to_bytes(wb), XLSX_MIME)},
    )

    assert response.status_code == 422
    assert "target_group_id" in response.text


async def test_import_rejects_target_group_foreign_to_actor(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """A helper cannot import into a group they do not manage, and nothing is wiped."""
    target = await _platform_group(db_session)
    other = await _platform_group(db_session, name="ИБ 12")
    wb, _ = _workbook_with_header_group()

    existing = SchedulePair(
        group_id=target.id,
        day_of_week="Среда",
        pair_number=2,
        start_time="10:00",
        end_time="11:35",
        week_parity="both",
        subject="Химия",
        lesson_type="practice",
    )
    db_session.add(existing)
    await db_session.flush()

    helper_headers = await _auth_headers(
        db_session,
        test_settings,
        telegram_id=9011,
        role=RoleEnum.HELPER.value,
        group_id=other.id,
    )

    response = await client.post(
        "/schedule/import",
        headers=helper_headers,
        params={
            "sheet_name": SHEET,
            "course": "1",
            "group_name": HEADER_GROUP,
            "target_group_id": str(target.id),
        },
        files={"file": ("schedule.xlsx", _to_bytes(wb), XLSX_MIME)},
    )

    assert response.status_code == 403
    survivors = (await db_session.execute(select(SchedulePair.subject))).scalars().all()
    assert list(survivors) == ["Химия"]


async def test_import_requires_group_column(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """``group_name`` is a required query parameter of the import endpoint."""
    target = await _platform_group(db_session)
    wb, _ = _workbook_with_header_group()

    response = await client.post(
        "/schedule/import",
        headers=await _admin_headers(db_session, test_settings),
        params={
            "sheet_name": SHEET,
            "course": "1",
            "target_group_id": str(target.id),
        },
        files={"file": ("schedule.xlsx", _to_bytes(wb), XLSX_MIME)},
    )

    assert response.status_code == 422
    assert "group_name" in response.text


async def test_import_rejects_missing_target_group(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """An unknown target group is a 404, not a 500 from a foreign-key violation."""
    wb, _ = _workbook_with_header_group()

    response = await client.post(
        "/schedule/import",
        headers=await _admin_headers(db_session, test_settings),
        params={
            "sheet_name": SHEET,
            "course": "1",
            "group_name": HEADER_GROUP,
            "target_group_id": str(uuid.uuid4()),
        },
        files={"file": ("schedule.xlsx", _to_bytes(wb), XLSX_MIME)},
    )

    assert response.status_code == 404


async def test_import_rejects_soft_deleted_target_group(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """A soft-deleted group must not receive a timetable."""
    target = await _platform_group(db_session)
    target.deleted_at = datetime.now(UTC)
    await db_session.flush()
    wb, _ = _workbook_with_header_group()

    response = await client.post(
        "/schedule/import",
        headers=await _admin_headers(db_session, test_settings),
        params={
            "sheet_name": SHEET,
            "course": "1",
            "group_name": HEADER_GROUP,
            "target_group_id": str(target.id),
        },
        files={"file": ("schedule.xlsx", _to_bytes(wb), XLSX_MIME)},
    )

    assert response.status_code == 404
    pairs = (await db_session.execute(select(SchedulePair))).scalars().all()
    assert pairs == []


async def test_invalid_lesson_keeps_previous_schedule(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """Validation runs before the wipe, so a broken row cannot erase the timetable."""
    target = await _platform_group(db_session)
    existing = SchedulePair(
        group_id=target.id,
        day_of_week="Вторник",
        pair_number=1,
        start_time="08:00",
        end_time="09:35",
        week_parity="both",
        subject="Физика",
        lesson_type="practice",
    )
    db_session.add(existing)
    await db_session.flush()

    wb, ws = _workbook_with_header_group()
    ws["A5"] = "Консультации"

    response = await client.post(
        "/schedule/import",
        headers=await _admin_headers(db_session, test_settings),
        params={
            "sheet_name": SHEET,
            "course": "1",
            "group_name": HEADER_GROUP,
            "target_group_id": str(target.id),
        },
        files={"file": ("schedule.xlsx", _to_bytes(wb), XLSX_MIME)},
    )

    assert response.status_code == 422
    survivors = (await db_session.execute(select(SchedulePair.subject))).scalars().all()
    assert list(survivors) == ["Физика"]


async def test_helper_imports_own_group_with_foreign_header_label(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """A helper succeeds when the Excel label differs from the platform name."""
    target = await _platform_group(db_session)
    wb, _ = _workbook_with_header_group()

    helper_headers = await _auth_headers(
        db_session,
        test_settings,
        telegram_id=9012,
        role=RoleEnum.HELPER.value,
        group_id=target.id,
    )

    response = await client.post(
        "/schedule/import",
        headers=helper_headers,
        params={
            "sheet_name": SHEET,
            "course": "1",
            "group_name": HEADER_GROUP,
            "target_group_id": str(target.id),
        },
        files={"file": ("schedule.xlsx", _to_bytes(wb), XLSX_MIME)},
    )

    assert response.status_code == 200, response.text
    assert response.json()["pairs_saved"] == 1


async def test_scoped_parse_rejects_unknown_header_group(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """A group missing from the sheet header is still a clear 422, listing options."""
    wb, _ = _workbook_with_header_group()

    response = await client.post(
        "/schedule/parse",
        headers=await _admin_headers(db_session, test_settings),
        params={"sheet_name": SHEET, "course": "1", "group_name": "99 группа"},
        files={"file": ("schedule.xlsx", _to_bytes(wb), XLSX_MIME)},
    )

    assert response.status_code == 422
    detail = response.json()["detail"]
    assert "99 группа" in detail
    assert HEADER_GROUP in detail


async def test_import_replaces_only_target_group_schedule(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """Import of one target group must not touch another group's pairs."""
    target = await _platform_group(db_session)
    other = await _platform_group(db_session, name="ИБ 12")
    wb, _ = _workbook_with_header_group()

    other_pair = SchedulePair(
        group_id=other.id,
        day_of_week="Вторник",
        pair_number=1,
        start_time="08:00",
        end_time="09:35",
        week_parity="both",
        subject="Физика",
        lesson_type="practice",
    )
    db_session.add(other_pair)
    await db_session.flush()
    other_pair_id = other_pair.id

    response = await client.post(
        "/schedule/import",
        headers=await _admin_headers(db_session, test_settings),
        params={
            "sheet_name": SHEET,
            "course": "1",
            "group_name": HEADER_GROUP,
            "target_group_id": str(target.id),
        },
        files={"file": ("schedule.xlsx", _to_bytes(wb), XLSX_MIME)},
    )

    assert response.status_code == 200, response.text
    survived = (
        await db_session.execute(
            select(SchedulePair.id).where(SchedulePair.id == other_pair_id)
        )
    ).scalar_one_or_none()
    assert survived == other_pair_id
