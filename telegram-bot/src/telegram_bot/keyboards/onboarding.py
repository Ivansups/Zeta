"""Inline and reply keyboards for onboarding."""

from aiogram.types import (
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    WebAppInfo,
)


def build_onboarding_keyboard(web_app_url: str) -> InlineKeyboardMarkup:
    """Create inline keyboard with link to Zeta Web App and help action."""
    return InlineKeyboardMarkup(
        inline_keyboard=[
            [
                InlineKeyboardButton(
                    text="🌐 Открыть Zeta Web",
                    url=web_app_url,
                ),
            ],
            [
                InlineKeyboardButton(
                    text="❓ Справка и команды",
                    callback_data="cmd_help",
                ),
            ],
        ]
    )


def build_invite_keyboard(web_app_url: str, invite_token: str) -> InlineKeyboardMarkup:
    """Offer the Mini App first and the web page as a fallback.

    Telegram accepts ``web_app`` buttons only for HTTPS URLs; in local dev the
    button falls back to the browser link so the bot stays usable.
    """
    base_url = web_app_url.rstrip("/")
    web_url = f"{base_url}/invite/{invite_token}"
    mini_app_url = f"{base_url}/tg-app?invite={invite_token}"

    rows: list[list[InlineKeyboardButton]] = []
    if base_url.startswith("https://"):
        rows.append(
            [
                InlineKeyboardButton(
                    text="✅ Вступить в группу",
                    web_app=WebAppInfo(url=mini_app_url),
                )
            ]
        )
    rows.append([InlineKeyboardButton(text="🌐 Открыть в браузере", url=web_url)])
    rows.append(
        [
            InlineKeyboardButton(
                text="❓ Справка и команды",
                callback_data="cmd_help",
            )
        ]
    )
    return InlineKeyboardMarkup(inline_keyboard=rows)
