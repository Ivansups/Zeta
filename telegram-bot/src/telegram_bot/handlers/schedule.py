"""Handler for the student weekly schedule."""

import logging

from aiogram import F, Router
from aiogram.filters import Command
from aiogram.types import Message

from telegram_bot.client import BackendAPIError, BackendClient, BackendClientError
from telegram_bot.formatters import format_week_schedule
from telegram_bot.messages import CLOSED_BETA_MESSAGE

logger = logging.getLogger(__name__)

NOT_BOUND_MESSAGE = (
    "Ты пока не привязан к учебной группе. Войди в Zeta через веб-кабинет, "
    "чтобы получить расписание."
)
NO_GROUP_MESSAGE = "У твоего профиля нет учебной группы. Укажи её в веб-кабинете Zeta."  # noqa: RUF001
UNAVAILABLE_MESSAGE = "Сервис Zeta недоступен. Попробуй позже."

router = Router(name="schedule")


async def send_schedule(message: Message, backend_client: BackendClient) -> None:
    """Resolve the user's group and answer with the weekly schedule."""
    user = message.from_user
    if user is None:
        return
    try:
        bot_user = await backend_client.get_telegram_user(user.id)
    except BackendAPIError as err:
        if err.status_code == 403:
            await message.answer(CLOSED_BETA_MESSAGE)
        else:
            await message.answer("Проверить профиль сейчас нельзя. Попробуй позже.")
        return
    except BackendClientError:
        await message.answer(UNAVAILABLE_MESSAGE)
        return

    if bot_user.role == "guest":
        await message.answer(NOT_BOUND_MESSAGE)
        return
    if bot_user.group_id is None:
        await message.answer(NO_GROUP_MESSAGE)
        return

    try:
        pairs = await backend_client.get_week_schedule(
            group_id=bot_user.group_id,
            subgroup=bot_user.subgroup,
        )
    except BackendAPIError as err:
        logger.warning("Failed to load schedule: %s", err)
        await message.answer("Расписание получить не получилось. Попробуй позже.")
        return
    except BackendClientError:
        await message.answer(UNAVAILABLE_MESSAGE)
        return

    await message.answer(
        format_week_schedule(pairs, subgroup_known=bot_user.subgroup is not None)
    )


@router.message(Command("schedule"))
async def schedule_handler(message: Message, backend_client: BackendClient) -> None:
    """Show the weekly schedule for the user's group and subgroup."""
    await send_schedule(message, backend_client)


@router.message(F.text == "Расписание")
async def schedule_button_handler(
    message: Message, backend_client: BackendClient
) -> None:
    """Reply to the schedule button text the same way as the command."""
    await send_schedule(message, backend_client)
