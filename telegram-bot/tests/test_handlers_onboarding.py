from datetime import UTC, datetime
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

from telegram_bot.api_models import BotUser, InvitePreview
from telegram_bot.client import BackendAPIError, BackendClient, BackendClientError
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
    user.id = 42
    user.full_name = "Иван Иванов"
    message.from_user = user
    message.chat = MagicMock(spec=Chat)
    message.chat.type = ChatType.PRIVATE
    message.answer = AsyncMock()
    return message


@pytest.fixture
def backend_client() -> AsyncMock:
    return AsyncMock(spec=BackendClient)


async def test_start_handler(
    mock_message: MagicMock,
    dummy_settings: Settings,
    backend_client: AsyncMock,
) -> None:
    await start_handler(mock_message, dummy_settings, backend_client)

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
    mock_message: MagicMock,
    dummy_settings: Settings,
    backend_client: AsyncMock,
) -> None:
    mock_message.from_user.full_name = "<b>Иван</b> & Co"

    await start_handler(mock_message, dummy_settings, backend_client)

    text = mock_message.answer.call_args.args[0]
    assert "&lt;b&gt;Иван&lt;/b&gt; &amp; Co" in text
    assert "<b>Иван</b>" not in text


async def test_start_handler_uses_plain_link_in_group_chat(
    mock_message: MagicMock, dummy_settings: Settings, backend_client: AsyncMock
) -> None:
    mock_message.chat.type = ChatType.GROUP

    await start_handler(mock_message, dummy_settings, backend_client)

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
    mock_message: MagicMock,
    dummy_settings: Settings,
    backend_client: AsyncMock,
) -> None:
    from aiogram.filters import CommandObject

    backend_client.preview_invite.return_value = InvitePreview(
        group_name="ИУ5-11Б",  # noqa: RUF001
        subgroup_number=1,
        role="student",
        expires_at=datetime(2026, 12, 8, tzinfo=UTC),
    )
    cmd = CommandObject(prefix="/", command="start", args="invite_secret123")
    await start_handler(mock_message, dummy_settings, backend_client, command=cmd)

    backend_client.preview_invite.assert_awaited_once_with("secret123")
    mock_message.answer.assert_called_once()
    args, kwargs = mock_message.answer.call_args
    text = args[0] if args else kwargs.get("text", "")
    assert "ИУ5-11Б" in text  # noqa: RUF001
    assert "подгруппа 1" in text
    assert "08.12.2026" in text

    reply_markup = kwargs.get("reply_markup")
    buttons = [button for row in reply_markup.inline_keyboard for button in row]
    join_button = next(button for button in buttons if button.web_app)
    assert join_button.web_app.url == (
        "https://test.zeta.local/tg-app?invite=secret123"
    )
    assert any(
        button.url == "https://test.zeta.local/invite/secret123" for button in buttons
    )


async def test_start_handler_warns_elder_about_own_invite(
    mock_message: MagicMock,
    dummy_settings: Settings,
    backend_client: AsyncMock,
) -> None:
    from aiogram.filters import CommandObject

    backend_client.preview_invite.return_value = InvitePreview(
        group_id="group-1",
        group_name="ИУ5-11Б",  # noqa: RUF001
        subgroup_number=None,
        role="student",
        expires_at=datetime(2026, 12, 8, tzinfo=UTC),
    )
    backend_client.get_telegram_user.return_value = BotUser(
        telegram_id=42, role="elder", group_id="group-1"
    )
    cmd = CommandObject(prefix="/", command="start", args="invite_secret123")

    await start_handler(mock_message, dummy_settings, backend_client, command=cmd)

    text = mock_message.answer.call_args.args[0]
    assert "Ты уже староста этой группы" in text
    assert mock_message.answer.call_args.kwargs.get("reply_markup") is None


async def test_start_handler_with_invalid_invite(
    mock_message: MagicMock,
    dummy_settings: Settings,
    backend_client: AsyncMock,
) -> None:
    from aiogram.filters import CommandObject

    backend_client.preview_invite.side_effect = BackendAPIError(
        400, "Ссылка-приглашение недействительна или отозвана"
    )
    cmd = CommandObject(prefix="/", command="start", args="invite_broken")
    await start_handler(mock_message, dummy_settings, backend_client, command=cmd)

    args, kwargs = mock_message.answer.call_args
    text = args[0] if args else kwargs.get("text", "")
    assert "недействительна" in text
    assert kwargs.get("reply_markup") is None


async def test_start_handler_with_unreachable_backend_keeps_fallback(
    mock_message: MagicMock,
    dummy_settings: Settings,
    backend_client: AsyncMock,
) -> None:
    from aiogram.filters import CommandObject

    backend_client.preview_invite.side_effect = BackendClientError("timeout")
    cmd = CommandObject(prefix="/", command="start", args="invite_secret123")
    await start_handler(mock_message, dummy_settings, backend_client, command=cmd)

    args, kwargs = mock_message.answer.call_args
    text = args[0] if args else kwargs.get("text", "")
    assert "Не удалось проверить" in text  # noqa: RUF001
    reply_markup = kwargs.get("reply_markup")
    assert isinstance(reply_markup, InlineKeyboardMarkup)


async def test_start_handler_ignores_non_invite_args(
    mock_message: MagicMock,
    dummy_settings: Settings,
    backend_client: AsyncMock,
) -> None:
    from aiogram.filters import CommandObject

    cmd = CommandObject(prefix="/", command="start", args="help_something")
    await start_handler(mock_message, dummy_settings, backend_client, command=cmd)

    backend_client.preview_invite.assert_not_called()
    text = mock_message.answer.call_args.args[0]
    assert "Я бот платформы" in text


async def test_start_handler_server_error_reports_temporary_failure(
    mock_message: MagicMock,
    dummy_settings: Settings,
    backend_client: AsyncMock,
) -> None:
    from aiogram.filters import CommandObject

    backend_client.preview_invite.side_effect = BackendAPIError(
        500, "Internal Server Error"
    )
    cmd = CommandObject(prefix="/", command="start", args="invite_secret123")
    await start_handler(mock_message, dummy_settings, backend_client, command=cmd)

    text = mock_message.answer.call_args.args[0]
    assert "временно недоступен" in text.lower()
    assert "недействительна" not in text.lower()


async def test_start_handler_in_group_chat_prompts_private_chat(
    mock_message: MagicMock,
    dummy_settings: Settings,
    backend_client: AsyncMock,
) -> None:
    from aiogram.filters import CommandObject

    mock_message.chat.type = ChatType.GROUP
    cmd = CommandObject(prefix="/", command="start", args="invite_secret123")
    await start_handler(mock_message, dummy_settings, backend_client, command=cmd)

    backend_client.preview_invite.assert_not_called()
    text = mock_message.answer.call_args.args[0]
    assert "личные сообщения" in text.lower()
