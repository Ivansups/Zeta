"""Inline and reply keyboards for onboarding."""

from urllib.parse import quote, urlparse

from aiogram.types import (
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    WebAppInfo,
)

MINI_APP_PATH = "/tg-app"


_LOOPBACK_HOSTS = {"localhost", "127.0.0.1", "::1"}


def _is_telegram_valid_url(url: str) -> bool:
    """Return True if Telegram Bot API accepts this URL in an inline button."""
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    return (
        parsed.scheme in {"http", "https"}
        and bool(host)
        and host not in _LOOPBACK_HOSTS
    )


def _mini_app_button(web_app_url: str, private_chat: bool) -> InlineKeyboardButton:
    """Open Zeta as a Mini App over HTTPS; plain links elsewhere."""
    url = f"{web_app_url.rstrip('/')}{MINI_APP_PATH}"
    text = "🌐 Открыть Zeta"
    if private_chat and url.lower().startswith("https://"):
        return InlineKeyboardButton(text=text, web_app=WebAppInfo(url=url))
    return InlineKeyboardButton(text=text, url=url)


def build_onboarding_keyboard(
    web_app_url: str,
    invite_token: str | None = None,
    *,
    private_chat: bool = True,
) -> InlineKeyboardMarkup:
    """Create inline keyboard with a link to the Zeta Mini App and help action.

    Bot API allows `web_app` buttons only in private chats, so callers must pass
    `private_chat=False` for groups and channels, and rejects loopback URLs.
    """
    rows: list[list[InlineKeyboardButton]] = []
    if _is_telegram_valid_url(web_app_url):
        safe_token = quote(invite_token) if invite_token else None
        open_button = (
            InlineKeyboardButton(
                text="🌐 Вступить в группу в Zeta",
                url=f"{web_app_url.rstrip('/')}/invite/{safe_token}",
            )
            if safe_token
            else _mini_app_button(web_app_url, private_chat)
        )
        rows.append([open_button])

    rows.append(
        [
            InlineKeyboardButton(
                text="❓ Справка и команды",
                callback_data="cmd_help",
            ),
        ]
    )
    return InlineKeyboardMarkup(inline_keyboard=rows)


def build_invite_keyboard(
    web_app_url: str, invite_token: str, *, is_private: bool = True
) -> InlineKeyboardMarkup:
    """Offer the Mini App first and the web page as a fallback.

    Telegram accepts ``web_app`` buttons only for HTTPS URLs in private chats;
    in local dev or group chats the button falls back to the browser link.
    """
    base_url = web_app_url.rstrip("/")
    safe_token = quote(invite_token)
    web_url = f"{base_url}/invite/{safe_token}"
    mini_app_url = f"{base_url}/tg-app?invite={safe_token}"

    rows: list[list[InlineKeyboardButton]] = []
    if is_private and base_url.startswith("https://"):
        rows.append(
            [
                InlineKeyboardButton(
                    text="✅ Вступить в группу",
                    web_app=WebAppInfo(url=mini_app_url),
                )
            ]
        )
    if _is_telegram_valid_url(base_url):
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
