from typing import cast

import httpx
import pytest

from telegram_bot.client import BackendAPIError, BackendClient


def _pair_payload(
    *,
    pair_id: str = "11111111-1111-1111-1111-111111111111",
    day_of_week: str = "Понедельник",
    pair_number: int = 1,
    week_parity: str = "both",
    subgroup: int | None = None,
) -> dict[str, object]:
    return {
        "id": pair_id,
        "group_id": "22222222-2222-2222-2222-222222222222",
        "group_name": "IU5-11B",
        "subgroup": subgroup,
        "day_of_week": day_of_week,
        "pair_number": pair_number,
        "start_time": "09:00",
        "end_time": "10:30",
        "week_parity": week_parity,
        "subject": "Матан",
        "subject_id": None,
        "teacher": "Иванов",
        "teacher_title": None,
        "room": "401",
        "is_online": False,
        "lesson_type": "lecture",
        "notes": [],
    }


async def test_get_week_schedule_sends_group_and_optional_filters() -> None:
    seen: dict[str, object] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.method == "GET"
        assert request.url.path == "/schedule/week"
        seen["params"] = dict(request.url.params)
        return httpx.Response(200, json=[_pair_payload()])

    async with BackendClient(
        base_url="http://testbackend", transport=httpx.MockTransport(handler)
    ) as client:
        pairs = await client.get_week_schedule(
            group_id="22222222-2222-2222-2222-222222222222",
            subgroup=2,
        )

    params = cast(dict[str, str], seen["params"])
    assert params["group_id"] == "22222222-2222-2222-2222-222222222222"
    assert params["subgroup"] == "2"
    assert "parity" not in params
    assert len(pairs) == 1
    assert pairs[0].subject == "Матан"
    assert pairs[0].notes == []


async def test_get_week_schedule_omits_subgroup_when_unknown() -> None:
    seen: dict[str, object] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["params"] = dict(request.url.params)
        return httpx.Response(200, json=[])

    async with BackendClient(
        base_url="http://testbackend", transport=httpx.MockTransport(handler)
    ) as client:
        pairs = await client.get_week_schedule(
            group_id="22222222-2222-2222-2222-222222222222"
        )

    params = cast(dict[str, str], seen["params"])
    assert "subgroup" not in params
    assert pairs == []


async def test_get_week_schedule_raises_on_backend_error() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(400, json={"detail": "Either group_id or group_name"})

    async with BackendClient(
        base_url="http://testbackend", transport=httpx.MockTransport(handler)
    ) as client:
        with pytest.raises(BackendAPIError) as exc_info:
            await client.get_week_schedule(group_id="2222")

    assert exc_info.value.status_code == 400


async def test_get_week_schedule_raises_on_invalid_payload() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=[{"unexpected": True}])

    async with BackendClient(
        base_url="http://testbackend", transport=httpx.MockTransport(handler)
    ) as client:
        with pytest.raises(Exception, match="invalid"):
            await client.get_week_schedule(group_id="2222")
