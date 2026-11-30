"""Inline and reply keyboards for onboarding."""

from aiogram.types import InlineKeyboardButton, InlineKeyboardMarkup, WebAppInfo

MINI_APP_PATH = "/tg-app"


def build_onboarding_keyboard(
    web_app_url: str, invite_token: str | None = None
) -> InlineKeyboardMarkup:
    """Create inline keyboard with a link to the Zeta Mini App and help action."""
    open_button = (
        InlineKeyboardButton(
            text="🌐 Вступить в группу в Zeta",
            url=f"{web_app_url.rstrip('/')}/invite/{invite_token}",
        )
        if invite_token
        else _mini_app_button(web_app_url)
    )

    return InlineKeyboardMarkup(
        inline_keyboard=[
            [open_button],
            [
                InlineKeyboardButton(
                    text="❓ Справка и команды",
                    callback_data="cmd_help",
                ),
            ],
        ]
    )


def _mini_app_button(web_app_url: str) -> InlineKeyboardButton:
    """Open Zeta as a Mini App over HTTPS; plain links elsewhere (local dev)."""
    url = f"{web_app_url.rstrip('/')}{MINI_APP_PATH}"
    text = "🌐 Открыть Zeta"
    if url.startswith("https://"):
        return InlineKeyboardButton(text=text, web_app=WebAppInfo(url=url))
    return InlineKeyboardButton(text=text, url=url)
