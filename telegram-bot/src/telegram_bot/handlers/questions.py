"""Handlers for free-form student questions answered via the LLM."""

import logging

from aiogram import Bot, F, Router
from aiogram.enums import ChatAction
from aiogram.filters import Command
from aiogram.types import Message

from telegram_bot.client import BackendAPIError, BackendClient, BackendClientError
from telegram_bot.formatters import format_ask_response
from telegram_bot.messages import CLOSED_BETA_MESSAGE
from telegram_bot.throttle import QuestionThrottle

logger = logging.getLogger(__name__)

QUESTION_STARTS = {
    "что",
    "какие",
    "какой",
    "какая",
    "когда",
    "где",
    "сколько",
    "как",
    "есть",
    "задали",
}

router = Router(name="questions")


def looks_like_question(text: str | None) -> bool:
    """Heuristically detect a free-form question addressed to the bot."""
    if not text:
        return False
    stripped = text.strip()
    if not stripped or stripped.startswith("/"):
        return False
    if "?" in stripped:
        return True
    words = stripped.lower().split()
    if not words:
        return False
    return words[0] in QUESTION_STARTS or "задали" in words


async def _answer_question(
    message: Message,
    text: str,
    backend_client: BackendClient,
    question_throttle: QuestionThrottle,
    bot: Bot,
) -> None:
    """Send a validated question to backend LLM and reply to the user."""
    user = message.from_user
    if user is None or not text:
        return
    if not question_throttle.allow(user.id):
        await message.answer(
            "⏳ <b>Чуть помедленнее</b>\n\n"
            "Дай мне пару секунд передохнуть перед следующим вопросом."
        )
        return
    await bot.send_chat_action(chat_id=message.chat.id, action=ChatAction.TYPING)
    try:
        response = await backend_client.ask_question(user.id, text)
    except BackendAPIError as err:
        logger.warning("Failed to answer question: %s", err)
        if err.status_code == 403:
            await message.answer(CLOSED_BETA_MESSAGE)
        elif err.status_code in {404, 409}:
            await message.answer(
                "👋 <b>Аккаунт ещё не привязан к группе</b>\n\n"
                "Открой веб-версию Zeta через /start, чтобы выбрать группу — "
                "и я сразу смогу отвечать по вашим заданиям и расписанию."
            )
        elif err.status_code == 429:
            await message.answer(
                "⏳ <b>Слишком много запросов</b>\n\nПодожди минутку и повтори вопрос."  # noqa: RUF001
            )
        else:
            await message.answer(
                "😔 Не получилось подготовить ответ. Попробуй чуть позже."  # noqa: RUF001
            )
        return
    except BackendClientError:
        await message.answer(
            "🔌 <b>Сервис Zeta временно недоступен</b>\n\n"
            "Уже чиним связь — попробуй повторить запрос через минуту."
        )
        return
    await message.answer(format_ask_response(response))


@router.message(Command("ask"))
async def ask_command_handler(
    message: Message,
    backend_client: BackendClient,
    question_throttle: QuestionThrottle,
    bot: Bot,
) -> None:
    """Answer a student question passed via `/ask <question>`."""
    raw = (message.text or "").strip()
    parts = raw.split(maxsplit=1)
    question = parts[1].strip() if len(parts) > 1 else ""
    if not question:
        await message.answer(
            "💬 <b>Спроси меня о заданиях или расписании</b>\n\n"  # noqa: RUF001
            "Напиши вопрос после команды, например:\n"
            "<code>/ask Что задали по матану?</code>"
        )
        return
    await _answer_question(message, question, backend_client, question_throttle, bot)


@router.message(F.text.func(looks_like_question))
async def question_handler(
    message: Message,
    backend_client: BackendClient,
    question_throttle: QuestionThrottle,
    bot: Bot,
) -> None:
    """Answer a student question using the group-scoped LLM context."""
    text = (message.text or "").strip()
    await _answer_question(message, text, backend_client, question_throttle, bot)
