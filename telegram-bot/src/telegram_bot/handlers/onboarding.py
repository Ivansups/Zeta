"""Onboarding and general handlers for Zeta Telegram Bot."""

import html
import logging

from aiogram import F, Router
from aiogram.filters import Command, CommandObject, CommandStart
from aiogram.types import CallbackQuery, Message

from telegram_bot.client import (
    BackendAPIError,
    BackendClient,
    BackendClientError,
)
from telegram_bot.config import Settings
from telegram_bot.keyboards.onboarding import (
    build_invite_keyboard,
    build_onboarding_keyboard,
)

logger = logging.getLogger(__name__)

HELP_MESSAGE_TEXT = (
    "📖 <b>Справка по командам Zeta:</b>\n\n"
    "• /start — перезапустить приветствие и онбординг\n"
    "• /help — показать эту справку\n\n"
    "Для входа в систему используй ссылку на веб-версию в приветствии."
)

ROLE_LABELS = {
    "student": "студент",
    "helper": "помощник",
    "curator": "куратор",
    "elder": "староста",
}

router = Router(name="onboarding")


def _parse_invite_token(args: str | None) -> str | None:
    """Extract a token from a /start payload such as ``invite_<token>``."""
    if not args:
        return None
    value = args.strip()
    if value.startswith("invite_"):
        return value[len("invite_") :] or None
    return value or None


async def _answer_invite(
    message: Message,
    settings: Settings,
    backend_client: BackendClient,
    user_name: str,
    invite_token: str,
) -> None:
    """Show what the invite leads to and offer the Mini App join button."""
    try:
        preview = await backend_client.preview_invite(invite_token)
    except BackendAPIError as err:
        logger.info("Invite preview rejected: %s", err)
        await message.answer(
            "Ссылка-приглашение недействительна или устарела. "
            "Попроси старосту прислать новую."
        )
        return
    except BackendClientError as err:
        logger.warning("Invite preview failed: %s", err)
        await message.answer(
            "Не удалось проверить приглашение. Попробуй открыть ссылку позже.",  # noqa: RUF001
            reply_markup=build_invite_keyboard(settings.web_app_url, invite_token),
        )
        return

    group = html.escape(preview.group_name or "учебную группу")
    subgroup = (
        f" · подгруппа {preview.subgroup_number}"
        if preview.subgroup_number is not None
        else ""
    )
    role = ROLE_LABELS.get(preview.role, preview.role)
    expires = preview.expires_at.strftime("%d.%m.%Y")

    text = (
        f"Привет, {user_name}! 👋\n\n"
        f"Приглашение в группу <b>{group}</b>{subgroup}.\n"
        f"Роль: {role}. Ссылка действует до {expires}.\n\n"
        "Нажми «Вступить в группу» — откроется Mini App, "
        "и ты сразу увидишь расписание."
    )
    await message.answer(
        text,
        reply_markup=build_invite_keyboard(settings.web_app_url, invite_token),
    )


@router.message(CommandStart())
async def start_handler(
    message: Message,
    settings: Settings,
    backend_client: BackendClient,
    command: CommandObject | None = None,
) -> None:
    """Handle /start with optional invite deep link."""
    raw_name = message.from_user.full_name if message.from_user else "студент"
    user_name = html.escape(raw_name)

    invite_token = _parse_invite_token(command.args if command else None)
    if invite_token:
        await _answer_invite(message, settings, backend_client, user_name, invite_token)
        return

    text = (
        f"Привет, {user_name}! 👋\n\n"
        "Я бот платформы <b>Zeta</b> — твоего помощника по расписанию "
        "и учебным заданиям.\n\n"
        "Здесь ты сможешь:\n"
        "• Узнавать актуальное расписание пар\n"
        "• Получать и отслеживать домашние задания\n"
        "• Авторизоваться в веб-версии через Telegram\n\n"
        "Нажми кнопку ниже, чтобы открыть веб-кабинет, "
        "или отправь /help для справки."
    )
    await message.answer(
        text, reply_markup=build_onboarding_keyboard(settings.web_app_url)
    )


@router.message(Command("help"))
async def help_handler(message: Message) -> None:
    """Handle /help command with command list and usage guidance."""
    await message.answer(HELP_MESSAGE_TEXT)


@router.callback_query(F.data == "cmd_help")
async def help_callback_handler(callback: CallbackQuery) -> None:
    """Handle callback from the Help button in onboarding keyboard."""
    if callback.message and isinstance(callback.message, Message):
        await callback.message.answer(HELP_MESSAGE_TEXT)
    await callback.answer()
