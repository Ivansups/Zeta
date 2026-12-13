"""HTTP client for Zeta Backend REST API."""

import logging
from collections.abc import Mapping
from typing import Any

import httpx
from pydantic import BaseModel, ValidationError

from telegram_bot.api_models import (
    AskResponse,
    BotUser,
    ConfirmedHomework,
    HomeworkDraft,
    InvitePreview,
    SchedulePair,
)

logger = logging.getLogger(__name__)

QueryValue = str | int | float | bool | None


class BackendClientError(Exception):
    """Base exception for backend API client failures."""


class BackendAPIError(BackendClientError):
    """Backend responded with an HTTP error status."""

    def __init__(self, status_code: int, detail: str) -> None:
        """Store the HTTP status and human-readable detail."""
        super().__init__(f"Backend API error {status_code}: {detail}")
        self.status_code = status_code


def _error_detail(response: httpx.Response) -> str:
    try:
        data = response.json()
    except ValueError:
        return response.text[:200]
    if isinstance(data, dict) and "detail" in data:
        return str(data["detail"])
    return response.text[:200]


def _validate_payload[ModelT: BaseModel](
    model: type[ModelT], payload: dict[str, Any], path: str
) -> ModelT:
    try:
        return model.model_validate(payload)
    except ValidationError as err:
        logger.error("Backend response from %s failed validation: %s", path, err)
        raise BackendClientError(f"Backend response from {path} is invalid") from err


class BackendClient:
    """Asynchronous client for interacting with Zeta Backend."""

    def __init__(
        self,
        base_url: str,
        timeout: float = 10.0,
        internal_secret: str | None = None,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        """Initialize backend client with base URL, timeout, and secret."""
        self._base_url = base_url.rstrip("/")
        self._timeout = timeout
        headers = {}
        if internal_secret:
            headers["X-Internal-Secret"] = internal_secret
        self._client = httpx.AsyncClient(
            base_url=self._base_url,
            timeout=timeout,
            headers=headers,
            transport=transport,
        )

    async def __aenter__(self) -> "BackendClient":
        """Enter async context manager."""
        await self._client.__aenter__()
        return self

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc_val: BaseException | None,
        exc_tb: Any,
    ) -> None:
        """Exit async context manager and close client."""
        await self._client.__aexit__(exc_type, exc_val, exc_tb)

    async def close(self) -> None:
        """Close underlying HTTP client connections."""
        await self._client.aclose()

    async def healthcheck(self) -> bool:
        """Check if backend is healthy.

        Returns True if /health responds with 200 and status 'ok', False otherwise.
        """
        try:
            response = await self._client.get("/health")
            if response.status_code == 200:
                data = response.json()
                if isinstance(data, dict) and data.get("status") == "ok":
                    return True
            logger.warning(
                "Backend healthcheck returned unexpected status: %s %s",
                response.status_code,
                response.text,
            )
            return False
        except (httpx.HTTPError, ValueError) as err:
            logger.warning("Backend healthcheck failed with network error: %s", err)
            return False

    async def get(self, path: str, **kwargs: Any) -> httpx.Response:
        """Send GET request to backend."""
        try:
            return await self._client.get(path, **kwargs)
        except httpx.HTTPError as err:
            logger.error("GET request to %s failed: %s", path, err)
            raise BackendClientError(f"Backend GET {path} failed: {err}") from err

    async def _post_json(
        self,
        path: str,
        payload: Mapping[str, object],
        request_timeout: float | None = None,
    ) -> dict[str, Any]:
        effective_timeout = (
            request_timeout if request_timeout is not None else self._timeout
        )
        try:
            response = await self._client.post(
                path,
                json=payload,
                timeout=effective_timeout,
            )
        except httpx.HTTPError as err:
            logger.error("POST request to %s failed: %s", path, err)
            raise BackendClientError(f"Backend POST {path} failed: {err}") from err
        if response.status_code >= 400:
            detail = _error_detail(response)
            logger.warning(
                "Backend POST %s returned %s: %s", path, response.status_code, detail
            )
            raise BackendAPIError(response.status_code, detail)
        try:
            data = response.json()
        except ValueError as err:
            logger.error("Backend POST %s returned invalid JSON: %s", path, err)
            raise BackendClientError(
                f"Backend POST {path} returned invalid JSON"
            ) from err
        if not isinstance(data, dict):
            raise BackendClientError(f"Backend POST {path} returned non-object JSON")
        return data

    async def _get_json(
        self, path: str, params: Mapping[str, QueryValue] | None = None
    ) -> Any:
        """Send a GET request and decode a JSON body."""
        try:
            response = await self._client.get(path, params=params)
        except httpx.HTTPError as err:
            logger.error("GET request to %s failed: %s", path, err)
            raise BackendClientError(f"Backend GET {path} failed: {err}") from err
        if response.status_code >= 400:
            detail = _error_detail(response)
            logger.warning(
                "Backend GET %s returned %s: %s", path, response.status_code, detail
            )
            raise BackendAPIError(response.status_code, detail)
        try:
            return response.json()
        except ValueError as err:
            logger.error("Backend GET %s returned invalid JSON: %s", path, err)
            raise BackendClientError(
                f"Backend GET {path} returned invalid JSON"
            ) from err

    async def get_telegram_user(self, telegram_id: int) -> BotUser:
        """Resolve the Zeta user and role bound to a Telegram account."""
        payload = await self._post_json(
            "/auth/telegram/bot", {"telegram_id": telegram_id}
        )
        return _validate_payload(BotUser, payload, "/auth/telegram/bot")

    async def parse_homework_draft(self, telegram_id: int, text: str) -> HomeworkDraft:
        """Send free-form homework text to the backend for structuring."""
        payload = await self._post_json(
            "/homework/parse-from-text", {"telegram_id": telegram_id, "text": text}
        )
        return _validate_payload(HomeworkDraft, payload, "/homework/parse-from-text")

    async def confirm_homework_draft(
        self, telegram_id: int, draft_id: str
    ) -> ConfirmedHomework:
        """Persist a previously parsed homework draft."""
        payload = await self._post_json(
            "/homework/confirm-draft",
            {"telegram_id": telegram_id, "draft_id": draft_id},
        )
        return _validate_payload(ConfirmedHomework, payload, "/homework/confirm-draft")

    async def cancel_homework_draft(self, telegram_id: int, draft_id: str) -> None:
        """Cancel and remove a previously parsed homework draft."""
        await self._post_json(
            "/homework/cancel-draft",
            {"telegram_id": telegram_id, "draft_id": draft_id},
        )

    async def ask_question(self, telegram_id: int, question: str) -> AskResponse:
        """Ask the LLM a question scoped to the user's group and subgroup."""
        payload = await self._post_json(
            "/llm/ask",
            {"telegram_id": telegram_id, "question": question},
            request_timeout=max(self._timeout, 35.0),
        )
        return _validate_payload(AskResponse, payload, "/llm/ask")

    async def get_week_schedule(
        self,
        group_id: str,
        subgroup: int | None = None,
    ) -> list[SchedulePair]:
        """Fetch the full weekly schedule for a group via `GET /schedule/week`.

        `parity` is intentionally omitted: the backend applies no parity filter
        then and returns both weeks, which the formatter labels per pair. The
        bot has no source of the current week parity yet.
        """
        params: dict[str, QueryValue] = {"group_id": group_id}
        if subgroup is not None:
            params["subgroup"] = subgroup
        payload = await self._get_json("/schedule/week", params=params)
        if not isinstance(payload, list):
            raise BackendClientError("Backend response from /schedule/week is invalid")
        return [
            _validate_payload(SchedulePair, item, "/schedule/week") for item in payload
        ]

    async def preview_invite(self, token: str) -> InvitePreview:
        """Describe an invite without consuming it."""
        payload = await self._post_json("/auth/invites/preview", {"token": token})
        return _validate_payload(InvitePreview, payload, "/auth/invites/preview")
