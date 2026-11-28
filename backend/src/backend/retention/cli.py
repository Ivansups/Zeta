"""CLI runner for data retention cleanup."""

import asyncio
import logging

from backend.db.session import _default_session_factory
from backend.retention.service import RetentionService

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)


async def main() -> None:
    """Run retention cleanup job."""
    session_factory = _default_session_factory()
    async with session_factory() as session:
        service = RetentionService(session=session)
        stats = await service.run_cleanup()
        logger.info("Retention cleanup completed: %s", stats)


if __name__ == "__main__":
    asyncio.run(main())
