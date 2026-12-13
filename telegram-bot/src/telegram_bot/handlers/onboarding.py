"""Onboarding and general handlers for Zeta Telegram Bot."""

import html
import logging
import re

from aiogram import F, Router
from aiogram.enums import ChatType
from aiogram.filters import Command, CommandObject, CommandStart
from aiogram.types import CallbackQuery, Message

from telegram_bot.api_models import InvitePreview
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
    "• /schedule — расписание на неделю\n"
    "• /ask — задать вопрос AI-ассистенту по заданиям\n"
    "• /help — показать эту справку\n\n"
    "Также можно просто написать вопрос в чат или отправить задание "
    "в формате <code>ДЗ по матану: решить номера 1-5</code>."
)

ROLE_LABELS = {
    "student": "студент",
    "helper": "зам старосты",
    "curator": "куратор",
    "elder": "староста",
    "admin": "администратор",
}

_INVITE_TOKEN_RE = re.compile(r"^[A-Za-z0-9_-]{4,128}$")

router = Router(name="onboarding")


def _parse_invite_token(args: str | None) -> str | None:
    """Extract a token from a /start payload such as ``invite_<token>``."""
    if not args:
        return None
    value = args.strip()
    if not value.startswith("invite_"):
        return None
    token = value[len("invite_") :].strip()
    if token and _INVITE_TOKEN_RE.match(token):
        return token
    return None


async def _is_invite_creator_group_elder(
    message: Message, backend_client: BackendClient, preview: InvitePreview
) -> bool:
    """Tell whether the sender already leads the invited group themselves."""
    if not preview.group_id or message.from_user is None:
        return False
    try:
        bot_user = await backend_client.get_telegram_user(message.from_user.id)
    except (BackendAPIError, BackendClientError) as err:
        logger.warning("Cannot resolve bot user for invite: %s", err)
        return False
    return bot_user.role == "elder" and bot_user.group_id == preview.group_id


async def _answer_invite(
    message: Message,
    settings: Settings,
    backend_client: BackendClient,
    user_name: str,
    invite_token: str,
) -> None:
    """Show what the invite leads to and offer the Mini App join button."""
    is_private = getattr(message.chat, "type", "private") == "private"
    try:
        preview = await backend_client.preview_invite(invite_token)
    except BackendAPIError as err:
        if err.status_code in (400, 404):
            logger.info("Invite preview rejected: %s", err)
            await message.answer(
                "Ссылка-приглашение недействительна или устарела. "
                "Попроси старосту прислать новую."
            )
            return
        logger.error("Invite preview backend error: %s", err)
        await message.answer(
            "Сервис временно недоступен. Попробуй открыть ссылку позже.",
            reply_markup=build_invite_keyboard(
                settings.web_app_url, invite_token, is_private=is_private
            ),
        )
        return
    except BackendClientError as err:
        logger.warning("Invite preview failed: %s", err)
        await message.answer(
            "Не удалось проверить приглашение. Попробуй открыть ссылку позже.",  # noqa: RUF001
            reply_markup=build_invite_keyboard(
                settings.web_app_url, invite_token, is_private=is_private
            ),
        )
        return

    if await _is_invite_creator_group_elder(message, backend_client, preview):
        await message.answer(
            "Ты уже староста этой группы. Ссылка предназначена для студентов."
        )
        return

    subgroup = (
        f" · подгруппа {preview.subgroup_number}"
        if preview.subgroup_number is not None
        else ""
    )
    role = html.escape(ROLE_LABELS.get(preview.role, preview.role))
    expires = preview.expires_at.strftime("%d.%m.%Y")

    if preview.group_name:
        group_line = (
            f"Приглашение в группу <b>{html.escape(preview.group_name)}</b>{subgroup}."
        )
    else:
        group_line = f"Приглашение в учебную группу{subgroup}."

    if is_private and settings.web_app_url.startswith("https://"):
        cta = (
            "Нажми «Вступить в группу» — откроется Mini App, "
            "и ты сразу увидишь расписание."
        )
    else:
        cta = "Нажми «Открыть в браузере», чтобы войти и присоединиться к группе."

    text = (
        f"Привет, {user_name}! 👋\n\n"
        f"{group_line}\n"
        f"Роль: {role}. Ссылка действует до {expires}.\n\n"
        f"{cta}"
    )
    await message.answer(
        text,
        reply_markup=build_invite_keyboard(
            settings.web_app_url, invite_token, is_private=is_private
        ),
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
        if message.chat.type != ChatType.PRIVATE:
            await message.answer(
                "Для активации ссылки-приглашения перейдите в личные сообщения с ботом."  # noqa: RUF001
            )
            return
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
        "Нажми кнопку ниже, чтобы открыть Zeta, "
        "или отправь /help для справки."
    )
    keyboard = build_onboarding_keyboard(
        settings.web_app_url,
        private_chat=message.chat.type == ChatType.PRIVATE,
    )
    await message.answer(text, reply_markup=keyboard)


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
