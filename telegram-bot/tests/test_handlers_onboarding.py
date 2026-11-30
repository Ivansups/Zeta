from unittest.mock import AsyncMock, MagicMock

import pytest
from aiogram.enums import ChatType
from aiogram.types import (
    CallbackQuery,
    Chat,
    InlineKeyboardMarkup,
    Message,
    User,
)
from pydantic import SecretStr

from telegram_bot.config import Settings
from telegram_bot.handlers.fallback import unknown_message_handler
from telegram_bot.handlers.onboarding import (
    help_callback_handler,
    help_handler,
    start_handler,
)


@pytest.fixture
def dummy_settings() -> Settings:
    return Settings(
        bot_token=SecretStr("123456:TEST"),
        web_app_url="https://test.zeta.local",
    )


@pytest.fixture
def mock_message() -> MagicMock:
    message = MagicMock(spec=Message)
    user = MagicMock(spec=User)
    user.full_name = "Иван Иванов"
    message.from_user = user
    message.chat = MagicMock(spec=Chat)
    message.chat.type = ChatType.PRIVATE
    message.answer = AsyncMock()
    return message


async def test_start_handler(mock_message: MagicMock, dummy_settings: Settings) -> None:
    await start_handler(mock_message, dummy_settings)

    mock_message.answer.assert_called_once()
    args, kwargs = mock_message.answer.call_args
    text = args[0] if args else kwargs.get("text", "")
    assert "Zeta" in text
    assert "Иван Иванов" in text

    reply_markup = kwargs.get("reply_markup")
    assert isinstance(reply_markup, InlineKeyboardMarkup)
    assert any(
        button.web_app is not None
        and button.web_app.url == "https://test.zeta.local/tg-app"
        for row in reply_markup.inline_keyboard
        for button in row
    )


async def test_start_handler_escapes_user_name(
    mock_message: MagicMock, dummy_settings: Settings
) -> None:
    mock_message.from_user.full_name = "<b>Иван</b> & Co"

    await start_handler(mock_message, dummy_settings)

    text = mock_message.answer.call_args.args[0]
    assert "&lt;b&gt;Иван&lt;/b&gt; &amp; Co" in text
    assert "<b>Иван</b>" not in text


async def test_start_handler_uses_plain_link_in_group_chat(
    mock_message: MagicMock, dummy_settings: Settings
) -> None:
    mock_message.chat.type = ChatType.GROUP

    await start_handler(mock_message, dummy_settings)

    reply_markup = mock_message.answer.call_args.kwargs["reply_markup"]
    button = reply_markup.inline_keyboard[0][0]
    assert button.web_app is None
    assert button.url == "https://test.zeta.local/tg-app"


async def test_help_handler(mock_message: MagicMock) -> None:
    await help_handler(mock_message)

    mock_message.answer.assert_called_once()
    args, kwargs = mock_message.answer.call_args
    text = args[0] if args else kwargs.get("text", "")
    assert "/start" in text
    assert "/help" in text


async def test_help_callback_handler(mock_message: MagicMock) -> None:
    callback = MagicMock(spec=CallbackQuery)
    callback.message = mock_message
    callback.answer = AsyncMock()

    await help_callback_handler(callback)

    callback.answer.assert_called_once()
    mock_message.answer.assert_called_once()
    args, kwargs = mock_message.answer.call_args
    text = args[0] if args else kwargs.get("text", "")
    assert "/start" in text
    assert "/help" in text


async def test_unknown_message_handler(mock_message: MagicMock) -> None:
    await unknown_message_handler(mock_message)

    mock_message.answer.assert_called_once()
    args, kwargs = mock_message.answer.call_args
    text = args[0] if args else kwargs.get("text", "")
    assert "не понимаю" in text.lower()
    assert "/help" in text


async def test_start_handler_with_invite_deep_link(
    mock_message: MagicMock, dummy_settings: Settings
) -> None:
    from aiogram.filters import CommandObject

    cmd = CommandObject(prefix="/", command="start", args="invite_secret123")
    await start_handler(mock_message, dummy_settings, command=cmd)

    mock_message.answer.assert_called_once()
    args, kwargs = mock_message.answer.call_args
    text = args[0] if args else kwargs.get("text", "")
    assert "приглашению" in text

    reply_markup = kwargs.get("reply_markup")
    assert any(
        button.url == "https://test.zeta.local/invite/secret123"
        for row in reply_markup.inline_keyboard
        for button in row
    )
