import re

from pydantic import SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

DEFAULT_JWT_SECRET = "zeta-dev-secret-key-change-in-production-must-be-long-enough"  # noqa: S105
DEFAULT_BOT_TOKEN = "mock-bot-token"  # noqa: S105


class Settings(BaseSettings):
    """Application settings loaded from the environment and `.env`."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str
    environment: str = "development"
    telegram_bot_token: str = DEFAULT_BOT_TOKEN
    jwt_secret_key: str = DEFAULT_JWT_SECRET
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 15
    refresh_token_expire_days: int = 30
    invite_ttl_days: int = 7

    # Telegram IDs that are always promoted to the platform admin role on login
    admin_telegram_ids: str | None = None

    # Internal API Secret for trusted bot-to-backend communication
    internal_api_secret: str | None = None

    # Allowed Telegram users/IDs for closed beta testing (comma or space separated)
    allowed_telegram_users: str | None = None

    # Development-only login without Telegram; always refused in production
    dev_login_enabled: bool = False
    dev_login_telegram_id: int = 156587029

    # LLM (OpenAI-compatible)
    llm_api_key: SecretStr | None = None
    llm_base_url: str = "https://api.openai.com/v1"
    llm_model: str = "gpt-4o-mini"
    llm_timeout: float = 30.0

    @field_validator("admin_telegram_ids")
    @classmethod
    def _normalize_admin_telegram_ids(cls, value: str | None) -> str | None:
        """Accept only numeric Telegram IDs, separated by comma, space or semicolon."""
        if value is None or not value.strip():
            return None
        tokens = [token for token in re.split(r"[\s,;]+", value.strip()) if token]
        invalid = [token for token in tokens if not token.isdigit()]
        if invalid:
            msg = (
                "ADMIN_TELEGRAM_IDS must contain only numeric Telegram IDs; "
                f"invalid values: {', '.join(invalid)}"
            )
            raise ValueError(msg)
        return " ".join(tokens)

    @model_validator(mode="after")
    def _reject_insecure_defaults_in_production(self) -> "Settings":
        """Refuse to start in production with development secrets."""
        if self.environment.strip().lower() != "production":
            return self

        insecure: list[str] = []
        if self.jwt_secret_key == DEFAULT_JWT_SECRET:
            insecure.append("JWT_SECRET_KEY")
        if self.telegram_bot_token == DEFAULT_BOT_TOKEN:
            insecure.append("TELEGRAM_BOT_TOKEN")
        if not (self.internal_api_secret or "").strip():
            insecure.append("INTERNAL_API_SECRET")
        if self.dev_login_enabled:
            insecure.append("DEV_LOGIN_ENABLED must be False")

        if insecure:
            msg = "Production requires secure values for: " + ", ".join(insecure)
            raise ValueError(msg)
        return self
