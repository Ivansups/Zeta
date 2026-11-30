"""Inline and reply keyboards for onboarding."""

from aiogram.types import InlineKeyboardButton, InlineKeyboardMarkup, WebAppInfo

MINI_APP_PATH = "/tg-app"


def build_onboarding_keyboard(
    web_app_url: str,
    invite_token: str | None = None,
    *,
    private_chat: bool = True,
) -> InlineKeyboardMarkup:
    """Create inline keyboard with a link to the Zeta Mini App and help action.

    Bot API allows `web_app` buttons only in private chats, so callers must pass
    `private_chat=False` for groups and channels.
    """
    open_button = (
        InlineKeyboardButton(
            text="🌐 Вступить в группу в Zeta",
            url=f"{web_app_url.rstrip('/')}/invite/{invite_token}",
        )
        if invite_token
        else _mini_app_button(web_app_url, private_chat)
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


def _mini_app_button(web_app_url: str, private_chat: bool) -> InlineKeyboardButton:
    """Open Zeta as a Mini App over HTTPS; plain links elsewhere (local dev)."""
    url = f"{web_app_url.rstrip('/')}{MINI_APP_PATH}"
    text = "🌐 Открыть Zeta"
    if private_chat and url.lower().startswith("https://"):
        return InlineKeyboardButton(text=text, web_app=WebAppInfo(url=url))
    return InlineKeyboardButton(text=text, url=url)
