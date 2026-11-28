"""Test schedule pair notes preservation with commas."""

import uuid

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from backend.config import Settings
from test_auth_api import _create_elder_with_group


@pytest.mark.asyncio
async def test_notes_with_commas_preserved_intact(
    client: AsyncClient, db_session: AsyncSession, test_settings: Settings
) -> None:
    elder_access = await _create_elder_with_group(
        client, test_settings, 9601, f"NOTES-{uuid.uuid4().hex[:6]}"
    )
    headers = {"Authorization": f"Bearer {elder_access}"}

    payload = {
        "day_of_week": "Понедельник",
        "pair_number": 1,
        "start_time": "09:30",
        "end_time": "11:00",
        "subgroup": 1,
        "subject": "Теория информации",
        "notes": ["в группе, подгруппа 1", "онлайн, zoom"],
    }

    create_resp = await client.post("/schedule/pairs", json=payload, headers=headers)
    assert create_resp.status_code == 201
    created_notes = create_resp.json()["notes"]
    assert created_notes == ["в группе, подгруппа 1", "онлайн, zoom"]
    group_id = create_resp.json()["group_id"]

    list_resp = await client.get(
        f"/schedule/day?day=Понедельник&group_id={group_id}", headers=headers
    )
    assert list_resp.status_code == 200
    pairs = [p for p in list_resp.json() if p["subject"] == "Теория информации"]
    assert len(pairs) == 1
    assert pairs[0]["notes"] == ["в группе, подгруппа 1", "онлайн, zoom"]
