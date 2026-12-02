from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

BACKEND_DIR = Path(__file__).resolve().parents[1]


@pytest.fixture
def alembic_config(test_database_url: str) -> Config:
    config = Config(str(BACKEND_DIR / "alembic.ini"))
    config.set_main_option("script_location", str(BACKEND_DIR / "migrations"))
    config.set_main_option("sqlalchemy.url", test_database_url)
    return config


def test_upgrade_head_and_downgrade_base(alembic_config: Config) -> None:
    command.upgrade(alembic_config, "head")
    command.downgrade(alembic_config, "base")
    # Restore head for subsequent tests
    command.upgrade(alembic_config, "head")


def test_downgrade_drops_rows_incompatible_with_not_null(
    alembic_config: Config, test_database_url: str
) -> None:
    """Downgrade removes personal/backlog rows before restoring NOT NULL."""
    command.upgrade(alembic_config, "head")

    async def seed() -> None:
        engine = create_async_engine(test_database_url)
        async with engine.begin() as conn:
            await conn.execute(text("TRUNCATE TABLE homeworks CASCADE"))
            await conn.execute(
                text(
                    "INSERT INTO homeworks "
                    "(id, group_id, title, description, deadline, is_personal, "
                    "status, target_type, created_at, updated_at) VALUES "
                    "('11111111-1111-1111-1111-111111111111', NULL, "
                    "'Личная', 'Описание', now(), true, 'approved', 'all', "
                    "now(), now()), "
                    "('22222222-2222-2222-2222-222222222222', NULL, "
                    "'Без срока', 'Описание', NULL, true, 'approved', 'all', "
                    "now(), now())"
                )
            )
        await engine.dispose()

    async def count_rows() -> int:
        engine = create_async_engine(test_database_url)
        async with engine.connect() as conn:
            value = await conn.scalar(text("SELECT count(*) FROM homeworks"))
        await engine.dispose()
        return int(value or 0)

    import asyncio

    asyncio.run(seed())
    try:
        command.downgrade(alembic_config, "20261128_0f1e2d3c4b5a")
        assert asyncio.run(count_rows()) == 0
    finally:
        command.upgrade(alembic_config, "head")
