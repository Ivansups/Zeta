"""API tests for the schedule Excel import endpoint."""

import uuid
from io import BytesIO
from typing import Any
from unittest.mock import AsyncMock

from httpx import AsyncClient
from openpyxl.workbook import Workbook
from openpyxl.worksheet.worksheet import Worksheet
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth.models import Group, RoleEnum, User
from backend.auth.security import create_access_token
from backend.config import Settings
from backend.main import app
from backend.schedule.db_models import SchedulePair
from backend.schedule.dependencies import get_llm_fallback_service
from backend.schedule.llm_fallback import LLMFallbackService
from backend.schedule.models import LessonCellExtraction, WeekParity

SHEET = "Расписание (бак., спец.)"
XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def _add_headers(ws: Worksheet) -> None:
    ws["A1"] = "День недели"
    ws["B1"] = "Часы звонков"
    ws["C1"] = "1 курс"
    ws["D1"] = "1 курс"
    ws.merge_cells("C1:D1")
    ws["C2"] = "1 группа"
    ws["D2"] = "2 группа"
    direction = 'Направление "Информационные системы и технологии"'
    ws["C3"] = direction
    ws["D3"] = direction
    profile = 'профиль "Инженерия ИСТ"'
    ws["C4"] = profile
    ws["D4"] = profile


def _new_workbook(sheet_name: str = SHEET) -> tuple[Workbook, Worksheet]:
    wb = Workbook()
    ws = wb.active
    ws.title = sheet_name
    _add_headers(ws)
    return wb, ws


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


async def _parse(
    client: AsyncClient,
    headers: dict[str, str],
    wb: Workbook,
    filename: str = "schedule.xlsx",
    params: dict[str, str] | None = None,
) -> dict[str, Any]:
    response = await client.post(
        "/schedule/parse",
        headers=headers,
        params=params,
        files={"file": (filename, _to_bytes(wb), XLSX_MIME)},
    )
    assert response.status_code == 200, response.text
    payload: dict[str, Any] = response.json()
    return payload


async def test_parse_returns_lessons_with_parity_and_groups(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """Standard cells are parsed, merged lectures fan out to every group."""
    wb, ws = _new_workbook()
    ws["A5"] = "Понедельник"
    ws["B5"] = "8:00 - 9:35"
    ws["C5"] = "Введение в программирование (id=10570) ст.преп. Соломатин Д.И. (ДО)"
    ws.merge_cells("C5:D5")
    ws["C6"] = "Технологии искусственного интеллекта  асс. Крутаков Р.С.  295"
    ws["D6"] = "Моделирование бизнес-процессов доц. Громковский А.А. 314П"
    ws.merge_cells("A5:A6")
    ws.merge_cells("B5:B6")

    data = await _parse(client, await _admin_headers(db_session, test_settings), wb)

    assert data["regex_parsed_count"] == 3
    assert data["unresolved_count"] == 0
    lessons = data["lessons"]

    lecture = [item for item in lessons if item["subject"].startswith("Введение")]
    assert len(lecture) == 2
    assert {item["group"] for item in lecture} == {"1 группа", "2 группа"}
    assert lecture[0]["subject_id"] == "10570"
    assert lecture[0]["teacher_title"] == "ст.преп."
    assert lecture[0]["room"] == "ДО"
    assert lecture[0]["is_online"] is True
    assert lecture[0]["week_parity"] == WeekParity.NUMERATOR
    assert lecture[0]["start_time"] == "08:00"
    assert lecture[0]["end_time"] == "09:35"

    practice = next(
        item
        for item in lessons
        if item["group"] == "1 группа" and item["subject"].startswith("Технологии")
    )
    assert practice["room"] == "295"
    assert practice["week_parity"] == WeekParity.DENOMINATOR

    lab = next(item for item in lessons if item["subject"].startswith("Моделирование"))
    assert lab["room"] == "314П"
    assert lab["group"] == "2 группа"


async def test_unstructured_cell_falls_back_to_llm(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """Cells the regex parser rejects are resolved by the LLM service."""
    wb, ws = _new_workbook()
    ws["A5"] = "Понедельник"
    ws["B5"] = "8:00 - 9:35"
    ws["C5"] = "Военная подготовка"

    mock_client = AsyncMock()
    mock_client.complete_structured.return_value = LessonCellExtraction(
        subject="Военная подготовка",
        room="ВУЦ",
        lesson_type="practice",
        notes=["ВУЦ"],
    )
    app.dependency_overrides[get_llm_fallback_service] = lambda: LLMFallbackService(
        client=mock_client
    )

    data = await _parse(client, await _admin_headers(db_session, test_settings), wb)

    assert data["llm_parsed_count"] == 1
    lesson = data["lessons"][0]
    assert lesson["subject"] == "Военная подготовка"
    assert lesson["room"] == "ВУЦ"
    assert lesson["parsed_by"] == "llm"

    mock_client.complete_structured.assert_awaited_once()
    prompt, schema = mock_client.complete_structured.await_args.args
    assert "Военная подготовка" in prompt
    assert schema is LessonCellExtraction


async def test_unstructured_cell_without_llm_stays_unresolved(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """Without an LLM API key the endpoint degrades instead of failing."""
    wb, ws = _new_workbook()
    ws["A5"] = "Понедельник"
    ws["B5"] = "8:00 - 9:35"
    ws["C5"] = "Военная подготовка"

    data = await _parse(client, await _admin_headers(db_session, test_settings), wb)

    assert data["unresolved_count"] == 1
    assert data["lessons"] == []


async def test_parse_requires_admin(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """Only administrators may upload a university-wide timetable."""
    wb, _ = _new_workbook()
    student_headers = await _auth_headers(
        db_session, test_settings, telegram_id=9002, role=RoleEnum.STUDENT.value
    )

    forbidden = await client.post(
        "/schedule/parse",
        headers=student_headers,
        files={"file": ("schedule.xlsx", _to_bytes(wb), XLSX_MIME)},
    )
    assert forbidden.status_code == 403

    anonymous = await client.post(
        "/schedule/parse",
        files={"file": ("schedule.xlsx", _to_bytes(wb), XLSX_MIME)},
    )
    assert anonymous.status_code == 401


async def test_parse_rejects_non_xlsx_file(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """Uploading anything but .xlsx is a client error."""
    wb, _ = _new_workbook()

    response = await client.post(
        "/schedule/parse",
        headers=await _admin_headers(db_session, test_settings),
        files={"file": ("schedule.csv", _to_bytes(wb), "text/csv")},
    )

    assert response.status_code == 415


async def test_parse_rejects_workbook_without_schedule_sheets(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """A changed workbook structure produces a clear error, not an empty result."""
    wb, _ = _new_workbook(sheet_name="Лист1")

    response = await client.post(
        "/schedule/parse",
        headers=await _admin_headers(db_session, test_settings),
        files={"file": ("schedule.xlsx", _to_bytes(wb), XLSX_MIME)},
    )

    assert response.status_code == 422
    assert "schedule" in response.json()["detail"].lower()


async def test_import_and_query_schedule_endpoints(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """Import endpoint persists schedule and query endpoints return day and week."""
    wb, ws = _new_workbook()
    ws["A5"] = "Понедельник"
    ws["B5"] = "8:00 - 9:35"
    ws["C5"] = "Введение в программирование (id=10570) ст.преп. Соломатин Д.И. (ДО)"
    ws.merge_cells("C5:D5")
    ws["C6"] = "Технологии искусственного интеллекта  асс. Крутаков Р.С.  295"
    ws["D6"] = "Моделирование бизнес-процессов доц. Громковский А.А. 314П"
    ws.merge_cells("A5:A6")
    ws.merge_cells("B5:B6")

    admin_headers = await _admin_headers(db_session, test_settings)
    group = Group(name="1 группа", faculty="ФКН", university="ВГУ")
    db_session.add(group)
    await db_session.flush()

    # 1. Import
    import_resp = await client.post(
        "/schedule/import",
        headers=admin_headers,
        params={
            "sheet_name": SHEET,
            "course": "1",
            "group_name": "1 группа",
            "target_group_id": str(group.id),
        },
        files={"file": ("schedule.xlsx", _to_bytes(wb), XLSX_MIME)},
    )
    assert import_resp.status_code == 200, import_resp.text
    import_data = import_resp.json()
    assert import_data["status"] == "ok"
    assert import_data["groups_processed"] == 1
    assert import_data["pairs_saved"] == 2

    # 2. Query Day Schedule
    day_resp = await client.get(
        "/schedule/day",
        params={"group_name": "1 группа", "day": "Понедельник"},
    )
    assert day_resp.status_code == 200, day_resp.text
    pairs = day_resp.json()
    assert len(pairs) == 2
    subjects = [p["subject"] for p in pairs]
    assert "Введение в программирование" in subjects
    assert "Технологии искусственного интеллекта" in subjects

    # 3. Query Week Schedule
    week_resp = await client.get(
        "/schedule/week",
        params={"group_name": "1 группа"},
    )
    assert week_resp.status_code == 200, week_resp.text
    assert len(week_resp.json()) == 2

    # 4. Idempotent re-import
    reimport_resp = await client.post(
        "/schedule/import",
        headers=admin_headers,
        params={
            "sheet_name": SHEET,
            "course": "1",
            "group_name": "1 группа",
            "target_group_id": str(group.id),
        },
        files={"file": ("schedule.xlsx", _to_bytes(wb), XLSX_MIME)},
    )
    assert reimport_resp.status_code == 200
    assert reimport_resp.json()["pairs_saved"] == 2


async def test_helper_cannot_import_schedule_for_foreign_groups(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """A helper may only replace the timetable of the group they manage."""
    admin_headers = await _admin_headers(db_session, test_settings)
    own = Group(name="1 группа", faculty="ФКН", university="ВГУ")
    foreign = Group(name="2 группа", faculty="ФКН", university="ВГУ")
    db_session.add_all([own, foreign])
    await db_session.flush()

    wb, ws = _new_workbook()
    ws["A5"] = "Понедельник"
    ws["B5"] = "8:00 - 9:35"
    ws["C5"] = "Математический анализ ст.преп. Иванов И.И. 101"

    first = await client.post(
        "/schedule/import",
        headers=admin_headers,
        params={
            "sheet_name": SHEET,
            "course": "1",
            "group_name": "1 группа",
            "target_group_id": str(own.id),
        },
        files={"file": ("schedule.xlsx", _to_bytes(wb), XLSX_MIME)},
    )
    assert first.status_code == 200, first.text

    helper_headers = await _auth_headers(
        db_session,
        test_settings,
        telegram_id=9002,
        role=RoleEnum.HELPER.value,
        group_id=own.id,
    )

    response = await client.post(
        "/schedule/import",
        headers=helper_headers,
        params={
            "sheet_name": SHEET,
            "course": "1",
            "group_name": "2 группа",
            "target_group_id": str(foreign.id),
        },
        files={"file": ("schedule.xlsx", _to_bytes(wb), XLSX_MIME)},
    )

    assert response.status_code == 403
    pair_count = await db_session.scalar(select(func.count(SchedulePair.id)))
    assert pair_count == 1


def _new_two_course_workbook() -> tuple[Workbook, Worksheet]:
    """Workbook with two courses whose groups share the same names."""
    wb = Workbook()
    ws = wb.active
    ws.title = SHEET
    ws["A1"] = "День недели"
    ws["B1"] = "Часы звонков"
    for column, course, group in (
        ("C", "1 курс", "1 группа"),
        ("D", "1 курс", "2 группа"),
        ("E", "2 курс", "1 группа"),
        ("F", "2 курс", "2 группа"),
    ):
        ws[f"{column}1"] = course
        ws[f"{column}2"] = group
        ws[f"{column}3"] = "Направление"
        ws[f"{column}4"] = "профиль"
    for left, right in (("C", "D"), ("E", "F")):
        ws.merge_cells(f"{left}1:{right}1")
    notes = wb.create_sheet("Заметки")
    notes["A1"] = "Не расписание"
    return wb, ws


async def test_inspect_workbook_lists_sheets_courses_and_groups(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """The header-only endpoint lets the elder pick their own group."""
    wb, ws = _new_two_course_workbook()
    ws["G2"] = "Часы звонков"
    ws["G3"] = "Направление"

    response = await client.post(
        "/schedule/inspect-workbook",
        headers=await _admin_headers(db_session, test_settings),
        files={"file": ("schedule.xlsx", _to_bytes(wb), XLSX_MIME)},
    )

    assert response.status_code == 200, response.text
    sheets = response.json()["sheets"]
    assert [sheet["name"] for sheet in sheets] == [SHEET]
    groups = {(group["course"], group["name"]) for group in sheets[0]["groups"]}
    assert groups == {
        (1, "1 группа"),
        (1, "2 группа"),
        (2, "1 группа"),
        (2, "2 группа"),
    }


async def test_parse_can_limit_to_a_single_course_and_group(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """Only the requested group's columns are parsed, not the whole faculty."""
    wb, ws = _new_two_course_workbook()
    ws["A5"] = "Понедельник"
    ws["B5"] = "8:00 - 9:35"
    ws["C5"] = "Математический анализ ст.преп. Иванов И.И. 101"
    ws["D5"] = "Физика доц. Петров П.П. 202"
    ws["E5"] = "История асс. Сидоров С.С. 303"

    data = await _parse(
        client,
        await _admin_headers(db_session, test_settings),
        wb,
        params={"sheet_name": SHEET, "course": "2", "group_name": "1 группа"},
    )

    assert data["total_cells_processed"] == 1
    assert [lesson["subject"] for lesson in data["lessons"]] == ["История"]
    assert data["lessons"][0]["course"] == 2
    assert data["lessons"][0]["group"] == "1 группа"


async def test_parse_rejects_unknown_group(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """A wrong group selection is reported instead of silently parsing nothing."""
    wb, _ = _new_two_course_workbook()

    response = await client.post(
        "/schedule/parse",
        headers=await _admin_headers(db_session, test_settings),
        params={"sheet_name": SHEET, "course": "1", "group_name": "99 группа"},
        files={"file": ("schedule.xlsx", _to_bytes(wb), XLSX_MIME)},
    )

    assert response.status_code == 422
    assert "99 группа" in response.json()["detail"]


async def test_import_can_limit_to_a_single_group(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """A scoped import saves only the selected group's pairs."""
    wb, ws = _new_two_course_workbook()
    ws["A5"] = "Понедельник"
    ws["B5"] = "8:00 - 9:35"
    ws["C5"] = "Математический анализ ст.преп. Иванов И.И. 101"
    ws["D5"] = "Физика доц. Петров П.П. 202"

    group = Group(name="1 группа", faculty="ФКН", university="ВГУ")
    db_session.add(group)
    await db_session.flush()

    response = await client.post(
        "/schedule/import",
        headers=await _admin_headers(db_session, test_settings),
        params={
            "sheet_name": SHEET,
            "course": "1",
            "group_name": "1 группа",
            "target_group_id": str(group.id),
        },
        files={"file": ("schedule.xlsx", _to_bytes(wb), XLSX_MIME)},
    )

    assert response.status_code == 200, response.text
    assert response.json()["groups_processed"] == 1
    assert response.json()["pairs_saved"] == 1
    saved_groups = (
        (
            await db_session.execute(
                select(SchedulePair.subject).join(Group).where(Group.name == "1 группа")
            )
        )
        .scalars()
        .all()
    )
    assert list(saved_groups) == ["Математический анализ"]


async def test_elder_imports_own_group_even_if_excel_profile_differs(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """The Excel profile must not be compared with the group's university."""
    group = Group(name="1 группа", faculty="ФКН", university="ВГУ")
    db_session.add(group)
    await db_session.flush()
    elder_headers = await _auth_headers(
        db_session,
        test_settings,
        telegram_id=9003,
        role=RoleEnum.ELDER.value,
        group_id=group.id,
    )
    wb, ws = _new_workbook()
    ws["A5"] = "Понедельник"
    ws["B5"] = "8:00 - 9:35"
    ws["C5"] = "Математический анализ ст.преп. Иванов И.И. 101"

    response = await client.post(
        "/schedule/import",
        headers=elder_headers,
        params={
            "sheet_name": SHEET,
            "course": "1",
            "group_name": "1 группа",
            "target_group_id": str(group.id),
        },
        files={"file": ("schedule.xlsx", _to_bytes(wb), XLSX_MIME)},
    )

    assert response.status_code == 200, response.text
    assert response.json()["groups_processed"] == 1
    assert response.json()["pairs_saved"] == 1


def _new_subgroup_workbook() -> tuple[Workbook, Worksheet]:
    """Workbook where one group spans two subgroup columns."""
    wb = Workbook()
    ws = wb.active
    ws.title = SHEET
    ws["A1"] = "День недели"
    ws["B1"] = "Часы звонков"
    ws["C1"] = "1 курс"
    ws.merge_cells("C1:D1")
    ws["C2"] = "11 группа"
    ws.merge_cells("C2:D2")
    ws["C3"] = "Направление"
    ws["C4"] = "профиль"
    return wb, ws


async def test_import_splits_two_subgroup_columns_into_subgroups(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """Two subgroup columns in one slot must become subgroup 1 and 2, not a 500."""
    wb, ws = _new_subgroup_workbook()
    ws["A5"] = "Понедельник"
    ws["B5"] = "9:45 - 11:20"
    ws["C5"] = "Ин.яз. доц. Вострикова И.Ю. 308П"
    ws["D5"] = "ТИПиС ст.преп. Ермаков М.В. 387"
    ws.merge_cells("A5:A6")
    ws.merge_cells("B5:B6")

    group = Group(name="11 группа", faculty="ФКН", university="ВГУ")
    db_session.add(group)
    await db_session.flush()

    response = await client.post(
        "/schedule/import",
        headers=await _admin_headers(db_session, test_settings),
        params={
            "sheet_name": SHEET,
            "course": "1",
            "group_name": "11 группа",
            "target_group_id": str(group.id),
        },
        files={"file": ("schedule.xlsx", _to_bytes(wb), XLSX_MIME)},
    )

    assert response.status_code == 200, response.text
    assert response.json()["pairs_saved"] == 2
    pairs = (
        (await db_session.execute(select(SchedulePair).order_by(SchedulePair.subgroup)))
        .scalars()
        .all()
    )
    assert [(pair.subgroup, pair.subject) for pair in pairs] == [
        (1, "Ин.яз."),
        (2, "ТИПиС"),
    ]


async def test_parse_numbers_pairs_by_time_slots(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """Each new time slot starts the next pair; a new day restarts numbering."""
    wb, ws = _new_workbook()
    ws["A5"] = "Понедельник"
    ws["B5"] = "8:00 - 9:35"
    ws["C5"] = "Математический анализ ст.преп. Иванов И.И. 101"
    ws["B7"] = "9:45 - 11:20"
    ws["C7"] = "Физика доц. Петров П.П. 202"
    ws["A9"] = "Вторник"
    ws["B9"] = "8:00 - 9:35"
    ws["C9"] = "История асс. Сидоров С.С. 303"

    data = await _parse(client, await _admin_headers(db_session, test_settings), wb)

    pairs = {item["subject"]: item["pair_number"] for item in data["lessons"]}
    assert pairs == {"Математический анализ": 1, "Физика": 2, "История": 1}


async def test_conflicting_cells_in_one_slot_are_reported_for_manual_resolution(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """Cells that fight for one slot must surface as unresolved, not be dropped."""
    wb = Workbook()
    ws = wb.active
    ws.title = SHEET
    ws["A1"] = "День недели"
    ws["B1"] = "Часы звонков"
    ws["C1"] = "1 курс"
    ws.merge_cells("C1:E1")
    ws["C2"] = "22 группа"
    ws.merge_cells("C2:E2")
    ws["A5"] = "Понедельник"
    ws["B5"] = "8:00 - 9:35"
    ws["C5"] = "Математический анализ ст.преп. Иванов И.И. 101"
    ws["D5"] = "Физика доц. Петров П.П. 202"
    ws["E5"] = "История асс. Сидоров С.С. 303"

    data = await _parse(client, await _admin_headers(db_session, test_settings), wb)

    assert data["lessons"] == []
    assert data["unresolved_count"] == 3
    assert {item["raw_text"] for item in data["unresolved_cells"]} == {
        "Математический анализ ст.преп. Иванов И.И. 101",
        "Физика доц. Петров П.П. 202",
        "История асс. Сидоров С.С. 303",
    }
