"""Integration tests for homework HTTP API endpoints."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth.models import Group, RoleEnum, User
from backend.auth.security import create_access_token
from backend.config import Settings
from backend.homework.models import Homework, HomeworkDraft
from backend.schedule.db_models import SchedulePair


def _now() -> datetime:
    return datetime.now(UTC)


async def _create_group(db_session: AsyncSession, name: str) -> Group:
    group = Group(name=name, faculty="ФКН", university="ВГУ")
    db_session.add(group)
    await db_session.flush()
    return group


async def _create_user(
    db_session: AsyncSession,
    *,
    telegram_id: int,
    role: str,
    group_id: uuid.UUID | None = None,
    subgroup_number: int | None = None,
) -> User:
    user = User(
        telegram_id=telegram_id,
        role=role,
        group_id=group_id,
        subgroup_number=subgroup_number,
        token_version=1,
    )
    db_session.add(user)
    await db_session.flush()
    return user


def _auth_header(user: User, settings: Settings) -> dict[str, str]:
    token = create_access_token(
        subject=str(user.id),
        role=user.role,
        token_version=user.token_version,
        secret_key=settings.jwt_secret_key,
        algorithm=settings.jwt_algorithm,
    )
    return {"Authorization": f"Bearer {token}"}


async def _create_pair(
    db_session: AsyncSession,
    group_id: uuid.UUID,
    subject: str = "Высшая математика",
    subgroup: int | None = None,
) -> SchedulePair:
    pair = SchedulePair(
        group_id=group_id,
        subgroup=subgroup,
        day_of_week="Понедельник",
        pair_number=1,
        start_time="08:00",
        end_time="09:35",
        subject=subject,
    )
    db_session.add(pair)
    await db_session.flush()
    return pair


# =========================================================================
# 1. CREATE HOMEWORK (POST /homework)
# =========================================================================


@pytest.mark.asyncio
async def test_elder_create_homework_success(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    group = await _create_group(db_session, "CS-101")
    elder = await _create_user(
        db_session, telegram_id=1001, role=RoleEnum.ELDER.value, group_id=group.id
    )

    deadline = (_now() + timedelta(days=3)).isoformat()
    resp = await client.post(
        "/homework",
        headers=_auth_header(elder, test_settings),
        json={
            "title": "Домашнее задание 1",
            "description": "Решить задачи 1-5 на стр. 42",
            "subject": "Математический анализ",
            "deadline": deadline,
            "subgroup": 1,
        },
    )
    assert resp.status_code == 201
    data = resp.json()
    assert data["title"] == "Домашнее задание 1"
    assert data["description"] == "Решить задачи 1-5 на стр. 42"
    assert data["subject"] == "Математический анализ"
    assert data["subgroup"] == 1
    assert data["group_id"] == str(group.id)
    assert data["created_by_id"] == str(elder.id)


@pytest.mark.asyncio
async def test_create_homework_returns_participants_with_display_name(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """Created homework returns participants with display names."""
    group = await _create_group(db_session, "CS-103")
    elder = await _create_user(
        db_session, telegram_id=1003, role=RoleEnum.ELDER.value, group_id=group.id
    )
    student = await _create_user(
        db_session, telegram_id=1004, role=RoleEnum.STUDENT.value, group_id=group.id
    )
    student.display_name = "Иван Петров"
    await db_session.flush()
    db_session.expunge(student)

    resp = await client.post(
        "/homework",
        headers=_auth_header(elder, test_settings),
        json={
            "title": "Индивидуальное задание",
            "description": "Подготовить доклад",
            "target_type": "custom",
            "participant_ids": [str(student.id)],
        },
    )
    assert resp.status_code == 201
    participants = resp.json()["participants"]
    assert len(participants) == 1
    assert participants[0]["user_id"] == str(student.id)
    assert participants[0]["display_name"] == "Иван Петров"
    assert participants[0]["is_submitted"] is False


@pytest.mark.asyncio
async def test_helper_create_homework_success(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    group = await _create_group(db_session, "CS-102")
    helper = await _create_user(
        db_session, telegram_id=1002, role=RoleEnum.HELPER.value, group_id=group.id
    )

    deadline = (_now() + timedelta(days=4)).isoformat()
    resp = await client.post(
        "/homework",
        headers=_auth_header(helper, test_settings),
        json={
            "title": "Лабораторная по ОС",
            "description": "Сделать форки процессов",
            "deadline": deadline,
        },
    )
    assert resp.status_code == 201
    data = resp.json()
    assert data["title"] == "Лабораторная по ОС"
    assert data["group_id"] == str(group.id)


@pytest.mark.asyncio
async def test_admin_create_homework_for_any_group(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    group = await _create_group(db_session, "CS-103")
    admin = await _create_user(db_session, telegram_id=9999, role=RoleEnum.ADMIN.value)

    deadline = (_now() + timedelta(days=5)).isoformat()
    resp = await client.post(
        "/homework",
        headers=_auth_header(admin, test_settings),
        json={
            "title": "Админское задание",
            "description": "Пройти анкетирование",
            "deadline": deadline,
            "group_id": str(group.id),
        },
    )
    assert resp.status_code == 201
    assert resp.json()["group_id"] == str(group.id)


@pytest.mark.asyncio
async def test_student_and_curator_cannot_create_homework(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    group = await _create_group(db_session, "CS-104")
    student = await _create_user(
        db_session, telegram_id=2001, role=RoleEnum.STUDENT.value, group_id=group.id
    )
    curator = await _create_user(
        db_session, telegram_id=2002, role=RoleEnum.CURATOR.value, group_id=group.id
    )

    payload = {
        "title": "Задание",
        "description": "Тест",
        "deadline": (_now() + timedelta(days=2)).isoformat(),
    }

    # Student forbidden
    resp_student = await client.post(
        "/homework",
        headers=_auth_header(student, test_settings),
        json=payload,
    )
    assert resp_student.status_code == 403

    # Curator forbidden
    resp_curator = await client.post(
        "/homework",
        headers=_auth_header(curator, test_settings),
        json=payload,
    )
    assert resp_curator.status_code == 403


@pytest.mark.asyncio
async def test_elder_cannot_create_homework_for_other_group(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    group_a = await _create_group(db_session, "CS-105-A")
    group_b = await _create_group(db_session, "CS-105-B")
    elder_a = await _create_user(
        db_session, telegram_id=3001, role=RoleEnum.ELDER.value, group_id=group_a.id
    )

    resp = await client.post(
        "/homework",
        headers=_auth_header(elder_a, test_settings),
        json={
            "title": "Вторжение",
            "description": "Тест",
            "deadline": (_now() + timedelta(days=2)).isoformat(),
            "group_id": str(group_b.id),
        },
    )
    assert resp.status_code == 403


@pytest.mark.asyncio
async def test_create_homework_with_schedule_pair(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    group_a = await _create_group(db_session, "CS-106-A")
    group_b = await _create_group(db_session, "CS-106-B")
    elder = await _create_user(
        db_session, telegram_id=4001, role=RoleEnum.ELDER.value, group_id=group_a.id
    )
    pair_a = await _create_pair(db_session, group_id=group_a.id, subject="Алгебра")
    pair_b = await _create_pair(db_session, group_id=group_b.id, subject="Физика")

    deadline = (_now() + timedelta(days=2)).isoformat()

    # Success: pair belongs to group_a
    resp_ok = await client.post(
        "/homework",
        headers=_auth_header(elder, test_settings),
        json={
            "title": "Задание по алгебре",
            "description": "Стр 15",
            "deadline": deadline,
            "schedule_pair_id": str(pair_a.id),
        },
    )
    assert resp_ok.status_code == 201
    assert resp_ok.json()["schedule_pair_id"] == str(pair_a.id)

    # Error 400: pair belongs to another group
    resp_foreign = await client.post(
        "/homework",
        headers=_auth_header(elder, test_settings),
        json={
            "title": "Задание по физике",
            "description": "Стр 20",
            "deadline": deadline,
            "schedule_pair_id": str(pair_b.id),
        },
    )
    assert resp_foreign.status_code == 400

    # Error 404: nonexistent pair
    resp_none = await client.post(
        "/homework",
        headers=_auth_header(elder, test_settings),
        json={
            "title": "Задание несуществующее",
            "description": "Стр 99",
            "deadline": deadline,
            "schedule_pair_id": str(uuid.uuid4()),
        },
    )
    assert resp_none.status_code == 404


# =========================================================================
# 2. LIST HOMEWORKS (GET /homework)
# =========================================================================


@pytest.mark.asyncio
async def test_list_homeworks_subgroup_and_date_filtering(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    group = await _create_group(db_session, "CS-201")
    elder = await _create_user(
        db_session, telegram_id=5001, role=RoleEnum.ELDER.value, group_id=group.id
    )
    student1 = await _create_user(
        db_session,
        telegram_id=5002,
        role=RoleEnum.STUDENT.value,
        group_id=group.id,
        subgroup_number=1,
    )
    curator = await _create_user(
        db_session,
        telegram_id=5003,
        role=RoleEnum.CURATOR.value,
        group_id=group.id,
    )

    base = _now()
    # HW1: All subgroups, due in 2 days
    hw1 = Homework(
        group_id=group.id,
        title="Общее ДЗ",
        description="Для всех",
        subgroup=None,
        deadline=base + timedelta(days=2),
    )
    # HW2: Subgroup 1, due in 4 days
    hw2 = Homework(
        group_id=group.id,
        title="ДЗ подгруппы 1",
        description="Только 1",
        subgroup=1,
        deadline=base + timedelta(days=4),
    )
    # HW3: Subgroup 2, due in 6 days
    hw3 = Homework(
        group_id=group.id,
        title="ДЗ подгруппы 2",
        description="Только 2",
        subgroup=2,
        deadline=base + timedelta(days=6),
    )
    db_session.add_all([hw1, hw2, hw3])
    await db_session.flush()

    # 1. Elder sees all 3
    resp_elder = await client.get(
        "/homework", headers=_auth_header(elder, test_settings)
    )
    assert resp_elder.status_code == 200
    assert len(resp_elder.json()) == 3

    # 2. Student 1 without subgroup param defaults to subgroup 1 (sees hw1 and hw2)
    resp_s1 = await client.get(
        "/homework", headers=_auth_header(student1, test_settings)
    )
    assert resp_s1.status_code == 200
    titles_s1 = [item["title"] for item in resp_s1.json()]
    assert "Общее ДЗ" in titles_s1
    assert "ДЗ подгруппы 1" in titles_s1
    assert "ДЗ подгруппы 2" not in titles_s1

    # 3. Student 1 explicitly requests subgroup 2 (sees hw1 and hw3)
    resp_s1_sub2 = await client.get(
        "/homework",
        params={"subgroup": 2},
        headers=_auth_header(student1, test_settings),
    )
    assert resp_s1_sub2.status_code == 200
    titles_sub2 = [item["title"] for item in resp_s1_sub2.json()]
    assert "Общее ДЗ" in titles_sub2
    assert "ДЗ подгруппы 2" in titles_sub2
    assert "ДЗ подгруппы 1" not in titles_sub2

    # 4. Curator sees all 3
    resp_curator = await client.get(
        "/homework", headers=_auth_header(curator, test_settings)
    )
    assert resp_curator.status_code == 200
    assert len(resp_curator.json()) == 3

    # 5. Date filtering
    d_from = (base + timedelta(days=3)).isoformat()
    d_to = (base + timedelta(days=5)).isoformat()
    resp_date = await client.get(
        "/homework",
        params={"date_from": d_from, "date_to": d_to},
        headers=_auth_header(elder, test_settings),
    )
    assert resp_date.status_code == 200
    date_items = resp_date.json()
    assert len(date_items) == 1
    assert date_items[0]["title"] == "ДЗ подгруппы 1"


@pytest.mark.asyncio
async def test_list_homeworks_cross_group_access_denied(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    group_a = await _create_group(db_session, "CS-301-A")
    group_b = await _create_group(db_session, "CS-301-B")
    student_a = await _create_user(
        db_session, telegram_id=6001, role=RoleEnum.STUDENT.value, group_id=group_a.id
    )

    resp = await client.get(
        "/homework",
        params={"group_id": str(group_b.id)},
        headers=_auth_header(student_a, test_settings),
    )
    assert resp.status_code == 403


# =========================================================================
# 3. GET SINGLE HOMEWORK (GET /homework/{id})
# =========================================================================


@pytest.mark.asyncio
async def test_get_single_homework(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    group_a = await _create_group(db_session, "CS-401-A")
    group_b = await _create_group(db_session, "CS-401-B")
    elder_a = await _create_user(
        db_session, telegram_id=7001, role=RoleEnum.ELDER.value, group_id=group_a.id
    )
    student_b = await _create_user(
        db_session, telegram_id=7002, role=RoleEnum.STUDENT.value, group_id=group_b.id
    )
    admin = await _create_user(db_session, telegram_id=9998, role=RoleEnum.ADMIN.value)

    hw = Homework(
        group_id=group_a.id,
        title="Важное задание",
        description="Текст",
        deadline=_now() + timedelta(days=1),
    )
    db_session.add(hw)
    await db_session.flush()

    # Success: elder of group_a
    resp_ok = await client.get(
        f"/homework/{hw.id}", headers=_auth_header(elder_a, test_settings)
    )
    assert resp_ok.status_code == 200
    assert resp_ok.json()["title"] == "Важное задание"

    # Forbidden: student of group_b
    resp_forbid = await client.get(
        f"/homework/{hw.id}", headers=_auth_header(student_b, test_settings)
    )
    assert resp_forbid.status_code == 403

    # Admin: can access any
    resp_admin = await client.get(
        f"/homework/{hw.id}", headers=_auth_header(admin, test_settings)
    )
    assert resp_admin.status_code == 200

    # 404: nonexistent id
    resp_404 = await client.get(
        f"/homework/{uuid.uuid4()}", headers=_auth_header(elder_a, test_settings)
    )
    assert resp_404.status_code == 404


# =========================================================================
# 4. UPDATE HOMEWORK (PATCH /homework/{id})
# =========================================================================


@pytest.mark.asyncio
async def test_update_homework_success_and_permissions(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    group = await _create_group(db_session, "CS-501")
    elder = await _create_user(
        db_session, telegram_id=8001, role=RoleEnum.ELDER.value, group_id=group.id
    )
    helper = await _create_user(
        db_session, telegram_id=8002, role=RoleEnum.HELPER.value, group_id=group.id
    )
    student = await _create_user(
        db_session, telegram_id=8003, role=RoleEnum.STUDENT.value, group_id=group.id
    )

    hw = Homework(
        group_id=group.id,
        title="Исходный заголовок",
        description="Исходное описание",
        deadline=_now() + timedelta(days=2),
    )
    db_session.add(hw)
    await db_session.flush()

    # Student cannot update -> 403
    resp_student = await client.patch(
        f"/homework/{hw.id}",
        headers=_auth_header(student, test_settings),
        json={"title": "Попытка взлома"},
    )
    assert resp_student.status_code == 403

    # Elder updates title and description
    resp_elder = await client.patch(
        f"/homework/{hw.id}",
        headers=_auth_header(elder, test_settings),
        json={
            "title": "Обновленный заголовок",
            "description": "Обновленное описание",
            "subgroup": 2,
        },
    )
    assert resp_elder.status_code == 200
    data_elder = resp_elder.json()
    assert data_elder["title"] == "Обновленный заголовок"
    assert data_elder["description"] == "Обновленное описание"
    assert data_elder["subgroup"] == 2

    # Helper updates deadline
    new_dl = (_now() + timedelta(days=10)).isoformat()
    resp_helper = await client.patch(
        f"/homework/{hw.id}",
        headers=_auth_header(helper, test_settings),
        json={"deadline": new_dl},
    )
    assert resp_helper.status_code == 200


# =========================================================================
# 5. DELETE HOMEWORK (DELETE /homework/{id})
# =========================================================================


@pytest.mark.asyncio
async def test_delete_homework_lifecycle(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    group = await _create_group(db_session, "CS-601")
    elder = await _create_user(
        db_session, telegram_id=9001, role=RoleEnum.ELDER.value, group_id=group.id
    )
    student = await _create_user(
        db_session, telegram_id=9002, role=RoleEnum.STUDENT.value, group_id=group.id
    )

    hw = Homework(
        group_id=group.id,
        title="Для удаления",
        description="Текст",
        deadline=_now() + timedelta(days=1),
    )
    db_session.add(hw)
    await db_session.flush()

    # Student cannot delete -> 403
    resp_student = await client.delete(
        f"/homework/{hw.id}", headers=_auth_header(student, test_settings)
    )
    assert resp_student.status_code == 403

    # Elder deletes -> 204
    resp_del = await client.delete(
        f"/homework/{hw.id}", headers=_auth_header(elder, test_settings)
    )
    assert resp_del.status_code == 204

    # Subsequent GET returns 404
    resp_get = await client.get(
        f"/homework/{hw.id}", headers=_auth_header(elder, test_settings)
    )
    assert resp_get.status_code == 404


# =========================================================================
# 6. DRAFT LIFECYCLE (PARSE, CONFIRM, CANCEL)
# =========================================================================


@pytest.mark.asyncio
async def test_draft_lifecycle_integration(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    group_a = await _create_group(db_session, "CS-701-A")
    group_b = await _create_group(db_session, "CS-701-B")
    elder_a = await _create_user(
        db_session, telegram_id=9501, role=RoleEnum.ELDER.value, group_id=group_a.id
    )
    student_a = await _create_user(
        db_session, telegram_id=9502, role=RoleEnum.STUDENT.value, group_id=group_a.id
    )
    elder_b = await _create_user(
        db_session, telegram_id=9503, role=RoleEnum.ELDER.value, group_id=group_b.id
    )

    # 1. Parse draft via text
    parse_resp = await client.post(
        "/homework/parse-from-text",
        json={
            "telegram_id": elder_a.telegram_id,
            "text": "ДЗ по матану: номера 1-10 к пятнице для 1 подгруппы",
        },
    )
    assert parse_resp.status_code == 200
    draft_data = parse_resp.json()
    draft_id = draft_data["draft_id"]
    assert draft_data["subgroup"] == 1
    assert "Математический анализ" in draft_data["subject"]

    # 2. Student cannot cancel the draft -> 403
    cancel_student = await client.post(
        "/homework/cancel-draft",
        json={"telegram_id": student_a.telegram_id, "draft_id": draft_id},
    )
    assert cancel_student.status_code == 403

    # 3. Student cannot confirm the draft -> 403
    confirm_student = await client.post(
        "/homework/confirm-draft",
        json={"telegram_id": student_a.telegram_id, "draft_id": draft_id},
    )
    assert confirm_student.status_code == 403

    # 4. Elder B cannot confirm draft of group A -> 403
    confirm_foreign = await client.post(
        "/homework/confirm-draft",
        json={"telegram_id": elder_b.telegram_id, "draft_id": draft_id},
    )
    assert confirm_foreign.status_code == 403

    # 5. Elder A successfully confirms draft
    confirm_ok = await client.post(
        "/homework/confirm-draft",
        json={"telegram_id": elder_a.telegram_id, "draft_id": draft_id},
    )
    assert confirm_ok.status_code == 200
    hw_data = confirm_ok.json()
    assert "id" in hw_data
    assert hw_data["subgroup"] == 1

    # Verify draft is deleted and HW is in DB
    draft_in_db = await db_session.scalar(
        select(HomeworkDraft).where(HomeworkDraft.id == uuid.UUID(draft_id))
    )
    assert draft_in_db is None

    hw_in_db = await db_session.scalar(
        select(Homework).where(Homework.id == uuid.UUID(hw_data["id"]))
    )
    assert hw_in_db is not None
    assert hw_in_db.group_id == group_a.id


@pytest.mark.asyncio
async def test_draft_cancel_integration(
    client: AsyncClient, db_session: AsyncSession
) -> None:
    group = await _create_group(db_session, "CS-702")
    elder = await _create_user(
        db_session, telegram_id=9601, role=RoleEnum.ELDER.value, group_id=group.id
    )

    # 1. Parse draft
    parse_resp = await client.post(
        "/homework/parse-from-text",
        json={
            "telegram_id": elder.telegram_id,
            "text": "ДЗ по питону: лаба 3",
        },
    )
    assert parse_resp.status_code == 200
    draft_id = parse_resp.json()["draft_id"]

    # 2. Cancel draft
    cancel_resp = await client.post(
        "/homework/cancel-draft",
        json={"telegram_id": elder.telegram_id, "draft_id": draft_id},
    )
    assert cancel_resp.status_code == 200
    assert cancel_resp.json()["status"] == "ok"

    # Verify draft is deleted
    draft_in_db = await db_session.scalar(
        select(HomeworkDraft).where(HomeworkDraft.id == uuid.UUID(draft_id))
    )
    assert draft_in_db is None


# =========================================================================
# 4. RESPONSE MAPPING & AI PREVIEW REGRESSIONS
# =========================================================================


@pytest.mark.asyncio
async def test_create_homework_maps_group_without_async_lazy_load(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """Regression: response mapping must not lazy-load group outside greenlet."""
    group = await _create_group(db_session, "CS-801")
    elder = await _create_user(
        db_session, telegram_id=9701, role=RoleEnum.ELDER.value, group_id=group.id
    )
    await db_session.commit()
    db_session.expunge_all()

    resp = await client.post(
        "/homework",
        headers=_auth_header(elder, test_settings),
        json={
            "title": "Математический анализ",
            "description": "Номера 45-50",
            "subject": "Математический анализ",
            "deadline": (_now() + timedelta(days=2)).isoformat(),
            "subgroup": 1,
        },
    )

    assert resp.status_code == 201
    assert resp.json()["group_name"] == "CS-801"


@pytest.mark.asyncio
async def test_parse_homework_preview_for_authenticated_elder(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    group = await _create_group(db_session, "CS-802")
    elder = await _create_user(
        db_session, telegram_id=9702, role=RoleEnum.ELDER.value, group_id=group.id
    )

    resp = await client.post(
        "/homework/parse",
        headers=_auth_header(elder, test_settings),
        json={
            "text": (
                "ДЗ по матану: номера 45-50 к следующему понедельнику для 1 подгруппы"
            )
        },
    )

    assert resp.status_code == 200
    data = resp.json()
    assert data["subject"] == "Математический анализ"
    assert data["subgroup"] == 1
    assert "45-50" in data["description"]
    assert "подгрупп" not in data["description"].lower()
    assert data["deadline"] is not None


@pytest.mark.asyncio
async def test_parse_homework_preview_allowed_for_student(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    group = await _create_group(db_session, "CS-803")
    student = await _create_user(
        db_session,
        telegram_id=9703,
        role=RoleEnum.STUDENT.value,
        group_id=group.id,
        subgroup_number=1,
    )

    resp = await client.post(
        "/homework/parse",
        headers=_auth_header(student, test_settings),
        json={"text": "ДЗ по питону: лаба 3"},
    )

    assert resp.status_code == 200
    assert resp.json()["description"]


@pytest.mark.asyncio
async def test_update_homework_can_clear_subgroup_to_group_wide(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    group = await _create_group(db_session, "CS-804")
    elder = await _create_user(
        db_session, telegram_id=9704, role=RoleEnum.ELDER.value, group_id=group.id
    )
    homework = Homework(
        group_id=group.id,
        subgroup=1,
        title="ДЗ подгруппы",
        description="Только для первой",
        deadline=_now() + timedelta(days=2),
    )
    db_session.add(homework)
    await db_session.commit()

    resp = await client.patch(
        f"/homework/{homework.id}",
        headers=_auth_header(elder, test_settings),
        json={"subgroup": None},
    )

    assert resp.status_code == 200
    assert resp.json()["subgroup"] is None


@pytest.mark.asyncio
async def test_update_homework_can_rebind_and_clear_schedule_pair(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    group = await _create_group(db_session, "CS-805")
    elder = await _create_user(
        db_session, telegram_id=9705, role=RoleEnum.ELDER.value, group_id=group.id
    )
    pair = await _create_pair(db_session, group.id, subject="Физика")
    homework = Homework(
        group_id=group.id,
        schedule_pair_id=pair.id,
        title="Лаба по физике",
        description="Сдать отчет",
        deadline=_now() + timedelta(days=3),
    )
    db_session.add(homework)
    await db_session.commit()

    # Clear schedule_pair_id (unbind)
    resp_clear = await client.patch(
        f"/homework/{homework.id}",
        headers=_auth_header(elder, test_settings),
        json={"schedule_pair_id": None},
    )
    assert resp_clear.status_code == 200
    assert resp_clear.json()["schedule_pair_id"] is None

    # Rebind back to pair
    resp_rebind = await client.patch(
        f"/homework/{homework.id}",
        headers=_auth_header(elder, test_settings),
        json={"schedule_pair_id": str(pair.id)},
    )
    assert resp_rebind.status_code == 200
    assert resp_rebind.json()["schedule_pair_id"] == str(pair.id)


@pytest.mark.asyncio
async def test_participant_status_returns_display_name_for_new_row(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """Regression: a newly created participant row must expose its user."""
    group = await _create_group(db_session, "CS-902")
    elder = await _create_user(
        db_session, telegram_id=9801, role=RoleEnum.ELDER.value, group_id=group.id
    )
    student = await _create_user(
        db_session, telegram_id=9802, role=RoleEnum.STUDENT.value, group_id=group.id
    )
    student.display_name = "Иван Петров"
    homework = Homework(
        group_id=group.id,
        title="Индивидуальное задание",
        description="Подготовить доклад",
        target_type="custom",
    )
    db_session.add(homework)
    await db_session.commit()
    db_session.expunge_all()

    resp = await client.post(
        f"/homework/{homework.id}/participants/{student.id}/status",
        headers=_auth_header(elder, test_settings),
        json={"is_submitted": True},
    )

    assert resp.status_code == 200
    data = resp.json()
    assert data["user_id"] == str(student.id)
    assert data["display_name"] == "Иван Петров"
    assert data["is_submitted"] is True


@pytest.mark.asyncio
async def test_completion_survives_update_and_suggest(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """Regression: mutation responses must keep the caller's completion flag."""
    group = await _create_group(db_session, "CS-903")
    student = await _create_user(
        db_session, telegram_id=9803, role=RoleEnum.STUDENT.value, group_id=group.id
    )

    create_resp = await client.post(
        "/homework",
        headers=_auth_header(student, test_settings),
        json={
            "title": "Личный конспект",
            "description": "Написать конспект",
            "is_personal": True,
        },
    )
    assert create_resp.status_code == 201
    homework_id = create_resp.json()["id"]

    complete_resp = await client.post(
        f"/homework/{homework_id}/complete",
        headers=_auth_header(student, test_settings),
    )
    assert complete_resp.json()["is_completed"] is True

    update_resp = await client.patch(
        f"/homework/{homework_id}",
        headers=_auth_header(student, test_settings),
        json={"description": "Написать и проверить конспект"},
    )
    assert update_resp.status_code == 200
    assert update_resp.json()["is_completed"] is True

    suggest_resp = await client.post(
        f"/homework/{homework_id}/suggest",
        headers=_auth_header(student, test_settings),
    )
    assert suggest_resp.status_code == 200
    assert suggest_resp.json()["is_completed"] is True


@pytest.mark.asyncio
async def test_completion_survives_moderation(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """Regression: moderation response must include loaded completions."""
    group = await _create_group(db_session, "CS-904")
    elder = await _create_user(
        db_session, telegram_id=9804, role=RoleEnum.ELDER.value, group_id=group.id
    )
    student = await _create_user(
        db_session, telegram_id=9805, role=RoleEnum.STUDENT.value, group_id=group.id
    )

    create_resp = await client.post(
        "/homework",
        headers=_auth_header(student, test_settings),
        json={
            "title": "Предложенное задание",
            "description": "Подготовить доклад",
            "is_personal": True,
        },
    )
    homework_id = create_resp.json()["id"]
    suggest_resp = await client.post(
        f"/homework/{homework_id}/suggest",
        headers=_auth_header(student, test_settings),
    )
    assert suggest_resp.status_code == 200

    complete_resp = await client.post(
        f"/homework/{homework_id}/complete",
        headers=_auth_header(elder, test_settings),
    )
    assert complete_resp.json()["is_completed"] is True

    moderate_resp = await client.post(
        f"/homework/{homework_id}/moderate",
        headers=_auth_header(elder, test_settings),
        json={"action": "approve"},
    )
    assert moderate_resp.status_code == 200
    assert moderate_resp.json()["is_completed"] is True


@pytest.mark.asyncio
async def test_custom_target_is_visible_only_to_participants(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """Custom homework is exposed to its participants and privileged users."""
    group = await _create_group(db_session, "CS-905")
    elder = await _create_user(
        db_session, telegram_id=9806, role=RoleEnum.ELDER.value, group_id=group.id
    )
    participant = await _create_user(
        db_session, telegram_id=9807, role=RoleEnum.STUDENT.value, group_id=group.id
    )
    outsider = await _create_user(
        db_session, telegram_id=9808, role=RoleEnum.STUDENT.value, group_id=group.id
    )

    create_resp = await client.post(
        "/homework",
        headers=_auth_header(elder, test_settings),
        json={
            "title": "Индивидуальное задание",
            "description": "Подготовить доклад",
            "target_type": "custom",
            "participant_ids": [str(participant.id)],
        },
    )
    assert create_resp.status_code == 201
    homework_id = create_resp.json()["id"]

    participant_list = await client.get(
        "/homework", headers=_auth_header(participant, test_settings)
    )
    assert homework_id in [item["id"] for item in participant_list.json()]

    outsider_list = await client.get(
        "/homework", headers=_auth_header(outsider, test_settings)
    )
    assert homework_id not in [item["id"] for item in outsider_list.json()]

    participant_detail = await client.get(
        f"/homework/{homework_id}",
        headers=_auth_header(participant, test_settings),
    )
    assert participant_detail.status_code == 200

    outsider_detail = await client.get(
        f"/homework/{homework_id}",
        headers=_auth_header(outsider, test_settings),
    )
    assert outsider_detail.status_code == 404

    outsider_complete = await client.post(
        f"/homework/{homework_id}/complete",
        headers=_auth_header(outsider, test_settings),
    )
    assert outsider_complete.status_code == 404

    participant_complete = await client.post(
        f"/homework/{homework_id}/complete",
        headers=_auth_header(participant, test_settings),
    )
    assert participant_complete.status_code == 200
    assert participant_complete.json()["is_completed"] is True


@pytest.mark.asyncio
async def test_custom_target_requires_participants(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """Creating or updating to custom without participants is rejected with 422."""
    group = await _create_group(db_session, "CS-906")
    elder = await _create_user(
        db_session, telegram_id=9809, role=RoleEnum.ELDER.value, group_id=group.id
    )

    empty_create = await client.post(
        "/homework",
        headers=_auth_header(elder, test_settings),
        json={
            "title": "Индивидуальное задание",
            "description": "Подготовить доклад",
            "target_type": "custom",
        },
    )
    assert empty_create.status_code == 422

    create_resp = await client.post(
        "/homework",
        headers=_auth_header(elder, test_settings),
        json={
            "title": "Обычное задание",
            "description": "Решить задачи",
        },
    )
    assert create_resp.status_code == 201
    homework_id = create_resp.json()["id"]

    empty_update = await client.patch(
        f"/homework/{homework_id}",
        headers=_auth_header(elder, test_settings),
        json={"target_type": "custom", "participant_ids": []},
    )
    assert empty_update.status_code == 422


@pytest.mark.asyncio
async def test_date_range_excludes_undated_tasks(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """A bounded deadline range must not return backlog tasks."""
    group = await _create_group(db_session, "CS-907")
    elder = await _create_user(
        db_session, telegram_id=9810, role=RoleEnum.ELDER.value, group_id=group.id
    )
    db_session.add_all(
        [
            Homework(
                group_id=group.id,
                title="В диапазоне",
                description="Первое",
                deadline=_now() + timedelta(days=2),
            ),
            Homework(
                group_id=group.id,
                title="Вне диапазона",
                description="Второе",
                deadline=_now() + timedelta(days=10),
            ),
            Homework(
                group_id=group.id,
                title="Без срока",
                description="Третье",
                deadline=None,
            ),
        ]
    )
    await db_session.commit()

    resp = await client.get(
        "/homework",
        headers=_auth_header(elder, test_settings),
        params={
            "date_from": _now().isoformat(),
            "date_to": (_now() + timedelta(days=5)).isoformat(),
        },
    )

    assert resp.status_code == 200
    assert [item["title"] for item in resp.json()] == ["В диапазоне"]


@pytest.mark.asyncio
async def test_personal_homework_cannot_target_a_group(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """is_personal together with group_id must not silently publish."""
    group = await _create_group(db_session, "CS-908")
    student = await _create_user(
        db_session, telegram_id=9811, role=RoleEnum.STUDENT.value, group_id=group.id
    )

    resp = await client.post(
        "/homework",
        headers=_auth_header(student, test_settings),
        json={
            "title": "Личная задача",
            "description": "Только для меня",
            "is_personal": True,
            "group_id": str(group.id),
        },
    )

    assert resp.status_code == 400
    assert "group" in resp.json()["detail"].lower()


@pytest.mark.asyncio
async def test_create_homework_rejects_invalid_participants(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """Participants must exist and belong to the homework group."""
    group = await _create_group(db_session, "CS-909")
    other_group = await _create_group(db_session, "CS-910")
    elder = await _create_user(
        db_session, telegram_id=9812, role=RoleEnum.ELDER.value, group_id=group.id
    )
    outsider = await _create_user(
        db_session,
        telegram_id=9813,
        role=RoleEnum.STUDENT.value,
        group_id=other_group.id,
    )

    payload = {
        "title": "Индивидуальное задание",
        "description": "Подготовить доклад",
        "target_type": "custom",
    }
    foreign = await client.post(
        "/homework",
        headers=_auth_header(elder, test_settings),
        json={**payload, "participant_ids": [str(outsider.id)]},
    )
    assert foreign.status_code == 422

    missing = await client.post(
        "/homework",
        headers=_auth_header(elder, test_settings),
        json={**payload, "participant_ids": [str(uuid.uuid4())]},
    )
    assert missing.status_code == 422


@pytest.mark.asyncio
async def test_update_homework_rejects_foreign_participants(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """PATCH cannot assign participants from another group."""
    group = await _create_group(db_session, "CS-911")
    other_group = await _create_group(db_session, "CS-912")
    elder = await _create_user(
        db_session, telegram_id=9814, role=RoleEnum.ELDER.value, group_id=group.id
    )
    outsider = await _create_user(
        db_session,
        telegram_id=9815,
        role=RoleEnum.STUDENT.value,
        group_id=other_group.id,
    )
    homework = Homework(
        group_id=group.id,
        title="Обычное задание",
        description="Решить задачи",
    )
    db_session.add(homework)
    await db_session.commit()

    resp = await client.patch(
        f"/homework/{homework.id}",
        headers=_auth_header(elder, test_settings),
        json={
            "target_type": "custom",
            "participant_ids": [str(outsider.id)],
        },
    )

    assert resp.status_code == 422


@pytest.mark.asyncio
async def test_moderate_rejects_foreign_participants(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """Approving with participants from another group is rejected."""
    group = await _create_group(db_session, "CS-913")
    other_group = await _create_group(db_session, "CS-914")
    elder = await _create_user(
        db_session, telegram_id=9816, role=RoleEnum.ELDER.value, group_id=group.id
    )
    student = await _create_user(
        db_session, telegram_id=9817, role=RoleEnum.STUDENT.value, group_id=group.id
    )
    outsider = await _create_user(
        db_session,
        telegram_id=9818,
        role=RoleEnum.STUDENT.value,
        group_id=other_group.id,
    )

    create_resp = await client.post(
        "/homework",
        headers=_auth_header(student, test_settings),
        json={
            "title": "Предложенное задание",
            "description": "Подготовить доклад",
            "is_personal": True,
        },
    )
    homework_id = create_resp.json()["id"]
    await client.post(
        f"/homework/{homework_id}/suggest",
        headers=_auth_header(student, test_settings),
    )

    resp = await client.post(
        f"/homework/{homework_id}/moderate",
        headers=_auth_header(elder, test_settings),
        json={
            "action": "approve",
            "target_type": "custom",
            "participant_ids": [str(outsider.id)],
        },
    )

    assert resp.status_code == 422


@pytest.mark.asyncio
async def test_update_personal_homework_rejects_schedule_pair(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """A personal task cannot be bound to a pair through PATCH."""
    group = await _create_group(db_session, "CS-915")
    student = await _create_user(
        db_session, telegram_id=9819, role=RoleEnum.STUDENT.value, group_id=group.id
    )
    pair = await _create_pair(db_session, group.id)

    create_resp = await client.post(
        "/homework",
        headers=_auth_header(student, test_settings),
        json={
            "title": "Личная задача",
            "description": "Только для меня",
            "is_personal": True,
        },
    )
    assert create_resp.status_code == 201
    homework_id = create_resp.json()["id"]

    resp = await client.patch(
        f"/homework/{homework_id}",
        headers=_auth_header(student, test_settings),
        json={"schedule_pair_id": str(pair.id)},
    )

    assert resp.status_code == 400
    assert "personal homework" in resp.json()["detail"].lower()


@pytest.mark.asyncio
async def test_author_can_edit_and_delete_their_published_homework(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """A student keeps control of an approved proposal they authored."""
    group = await _create_group(db_session, "CS-916")
    elder = await _create_user(
        db_session, telegram_id=9820, role=RoleEnum.ELDER.value, group_id=group.id
    )
    student = await _create_user(
        db_session, telegram_id=9821, role=RoleEnum.STUDENT.value, group_id=group.id
    )

    create_resp = await client.post(
        "/homework",
        headers=_auth_header(student, test_settings),
        json={
            "title": "Предложенное задание",
            "description": "Подготовить доклад",
            "is_personal": True,
        },
    )
    homework_id = create_resp.json()["id"]
    await client.post(
        f"/homework/{homework_id}/suggest",
        headers=_auth_header(student, test_settings),
    )
    approve_resp = await client.post(
        f"/homework/{homework_id}/moderate",
        headers=_auth_header(elder, test_settings),
        json={"action": "approve"},
    )
    assert approve_resp.json()["is_personal"] is False

    update_resp = await client.patch(
        f"/homework/{homework_id}",
        headers=_auth_header(student, test_settings),
        json={"description": "Подготовить доклад и презентацию"},
    )
    assert update_resp.status_code == 200
    assert update_resp.json()["description"] == "Подготовить доклад и презентацию"

    delete_resp = await client.delete(
        f"/homework/{homework_id}",
        headers=_auth_header(student, test_settings),
    )
    assert delete_resp.status_code == 204


@pytest.mark.asyncio
async def test_recall_clears_submitted_timestamp(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """Recalling a proposal resets when it was submitted to the group."""
    group = await _create_group(db_session, "CS-917")
    student = await _create_user(
        db_session, telegram_id=9822, role=RoleEnum.STUDENT.value, group_id=group.id
    )

    create_resp = await client.post(
        "/homework",
        headers=_auth_header(student, test_settings),
        json={
            "title": "Предложенное задание",
            "description": "Подготовить доклад",
            "is_personal": True,
        },
    )
    homework_id = create_resp.json()["id"]
    suggest_resp = await client.post(
        f"/homework/{homework_id}/suggest",
        headers=_auth_header(student, test_settings),
    )
    assert suggest_resp.json()["submitted_to_group_at"] is not None

    recall_resp = await client.post(
        f"/homework/{homework_id}/recall",
        headers=_auth_header(student, test_settings),
    )

    assert recall_resp.status_code == 200
    assert recall_resp.json()["submitted_to_group_at"] is None


@pytest.mark.asyncio
async def test_group_members_may_publish_without_moderation(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """When group moderation is disabled, any group member can publish directly."""
    group = await _create_group(db_session, "CS-918")
    group.require_homework_moderation = False
    await db_session.flush()
    curator = await _create_user(
        db_session, telegram_id=9823, role=RoleEnum.CURATOR.value, group_id=group.id
    )
    student = await _create_user(
        db_session, telegram_id=9824, role=RoleEnum.STUDENT.value, group_id=group.id
    )

    curator_publish = await client.post(
        "/homework",
        headers=_auth_header(curator, test_settings),
        json={"title": "Лекция", "description": "Конспект"},
    )
    assert curator_publish.status_code == 201

    student_publish = await client.post(
        "/homework",
        headers=_auth_header(student, test_settings),
        json={"title": "Семинар", "description": "Доклад"},
    )
    assert student_publish.status_code == 201

    student_personal = await client.post(
        "/homework",
        headers=_auth_header(student, test_settings),
        json={
            "title": "Личное",
            "description": "Только для меня",
            "is_personal": True,
        },
    )
    assert student_personal.status_code == 201


@pytest.mark.asyncio
async def test_homework_keeps_lesson_date_of_the_task(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    """Homework remembers the lesson date it was given at, not just a deadline."""
    group = await _create_group(db_session, "CS-910")
    elder = await _create_user(
        db_session, telegram_id=9910, role=RoleEnum.ELDER.value, group_id=group.id
    )
    pair = await _create_pair(db_session, group.id, subject="Теория информации")

    resp = await client.post(
        "/homework",
        headers=_auth_header(elder, test_settings),
        json={
            "title": "Теория информации",
            "description": "Энтропия",
            "schedule_pair_id": str(pair.id),
            "lesson_date": "2026-12-22",
            "deadline": "2026-12-29T12:00:00Z",
        },
    )
    assert resp.status_code == 201
    assert resp.json()["lesson_date"] == "2026-12-22"

    listed = await client.get("/homework", headers=_auth_header(elder, test_settings))
    assert listed.status_code == 200
    assert listed.json()[0]["lesson_date"] == "2026-12-22"

    updated = await client.patch(
        f"/homework/{resp.json()['id']}",
        headers=_auth_header(elder, test_settings),
        json={"lesson_date": "2026-12-24"},
    )
    assert updated.status_code == 200
    assert updated.json()["lesson_date"] == "2026-12-24"

    cleared = await client.patch(
        f"/homework/{resp.json()['id']}",
        headers=_auth_header(elder, test_settings),
        json={"lesson_date": None},
    )
    assert cleared.status_code == 200
    assert cleared.json()["lesson_date"] is None
