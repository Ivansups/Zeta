from aiogram.types import InlineKeyboardButton, InlineKeyboardMarkup

from telegram_bot.keyboards.onboarding import build_onboarding_keyboard


def _first_button(markup: InlineKeyboardMarkup) -> InlineKeyboardButton:
    return markup.inline_keyboard[0][0]


def test_https_url_opens_mini_app_inside_telegram() -> None:
    markup = build_onboarding_keyboard("https://zeta.example.com")

    button = _first_button(markup)

    assert button.web_app is not None
    assert button.web_app.url == "https://zeta.example.com/tg-app"
    assert button.url is None


def test_http_url_falls_back_to_regular_link() -> None:
    markup = build_onboarding_keyboard("http://zeta.example.com")

    button = _first_button(markup)

    assert button.web_app is None
    assert button.url == "http://zeta.example.com/tg-app"


def test_localhost_url_omits_button_because_telegram_rejects_loopback() -> None:
    markup = build_onboarding_keyboard("http://localhost:3000")

    assert len(markup.inline_keyboard) == 1
    assert _first_button(markup).callback_data == "cmd_help"


def test_non_private_chat_falls_back_to_regular_link() -> None:
    # Bot API allows `web_app` buttons only in private chats.
    markup = build_onboarding_keyboard("https://zeta.example.com", private_chat=False)

    button = _first_button(markup)

    assert button.web_app is None
    assert button.url == "https://zeta.example.com/tg-app"


def test_invite_token_stays_a_regular_link() -> None:
    markup = build_onboarding_keyboard(
        "https://zeta.example.com", invite_token="secret123"
    )

    button = _first_button(markup)

    assert button.web_app is None
    assert button.url == "https://zeta.example.com/invite/secret123"
