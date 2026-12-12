from typing import cast
from unittest.mock import AsyncMock, MagicMock

import pytest
from aiogram.types import Message, User

from telegram_bot.api_models import BotUser, SchedulePair
from telegram_bot.client import BackendAPIError, BackendClient, BackendClientError
from telegram_bot.handlers.schedule import schedule_handler


@pytest.fixture
def message() -> MagicMock:
    msg = MagicMock(spec=Message)
    user = MagicMock(spec=User)
    user.id = 42
    user.full_name = "Студент"
    msg.from_user = user
    msg.text = "/schedule"
    msg.answer = AsyncMock()
    return msg


@pytest.fixture
def backend() -> MagicMock:
    client = MagicMock(spec=BackendClient)
    client.get_telegram_user = AsyncMock(
        return_value=BotUser(
            telegram_id=42,
            role="student",
            group_id="22222222-2222-2222-2222-222222222222",
            subgroup=1,
        )
    )
    client.get_week_schedule = AsyncMock(
        return_value=[
            SchedulePair(
                id="11111111-1111-1111-1111-111111111111",
                group_id="22222222-2222-2222-2222-222222222222",
                group_name="IU5-11B",
                subgroup=1,
                day_of_week="Понедельник",
                pair_number=1,
                start_time="09:00",
                end_time="10:30",
                week_parity="both",
                subject="Матан",
                teacher="Иванов",
                room="401",
            )
        ]
    )
    return client


def _answer_text(message: MagicMock) -> str:
    return cast(str, message.answer.call_args.args[0])


async def test_schedule_renders_week_from_backend(
    message: MagicMock, backend: MagicMock
) -> None:
    await schedule_handler(message, cast(BackendClient, backend))

    backend.get_telegram_user.assert_awaited_once_with(42)
    backend.get_week_schedule.assert_awaited_once_with(
        group_id="22222222-2222-2222-2222-222222222222",
        subgroup=1,
    )
    text = _answer_text(message)
    assert "Матан" in text
    assert "Понедельник" in text


async def test_schedule_reports_guest_without_group(
    message: MagicMock, backend: MagicMock
) -> None:
    backend.get_telegram_user.return_value = BotUser(telegram_id=42, role="guest")

    await schedule_handler(message, cast(BackendClient, backend))

    backend.get_week_schedule.assert_not_awaited()
    assert "групп" in _answer_text(message).lower()


async def test_schedule_reports_profile_without_group(
    message: MagicMock, backend: MagicMock
) -> None:
    backend.get_telegram_user.return_value = BotUser(
        telegram_id=42, role="student", group_id=None, subgroup=None
    )

    await schedule_handler(message, cast(BackendClient, backend))

    backend.get_week_schedule.assert_not_awaited()
    assert "групп" in _answer_text(message).lower()


async def test_schedule_omits_subgroup_when_unknown(
    message: MagicMock, backend: MagicMock
) -> None:
    backend.get_telegram_user.return_value = BotUser(
        telegram_id=42,
        role="student",
        group_id="22222222-2222-2222-2222-222222222222",
        subgroup=None,
    )

    await schedule_handler(message, cast(BackendClient, backend))

    backend.get_week_schedule.assert_awaited_once_with(
        group_id="22222222-2222-2222-2222-222222222222",
        subgroup=None,
    )
    assert "подгруппа не указана" in _answer_text(message).lower()


async def test_schedule_reports_closed_beta(
    message: MagicMock, backend: MagicMock
) -> None:
    backend.get_telegram_user.side_effect = BackendAPIError(403, "closed beta")

    await schedule_handler(message, cast(BackendClient, backend))

    assert "закрыт" in _answer_text(message).lower()


async def test_schedule_reports_backend_error(
    message: MagicMock, backend: MagicMock
) -> None:
    backend.get_week_schedule.side_effect = BackendAPIError(500, "boom")

    await schedule_handler(message, cast(BackendClient, backend))

    assert "не получилось" in _answer_text(message).lower()


async def test_schedule_reports_client_outage(
    message: MagicMock, backend: MagicMock
) -> None:
    backend.get_week_schedule.side_effect = BackendClientError("unavailable")

    await schedule_handler(message, cast(BackendClient, backend))

    assert "недоступ" in _answer_text(message).lower()
