"""Prisma database client lifecycle."""

import os
from collections.abc import AsyncGenerator

from prisma import Prisma

from src.core.config import get_settings

_settings = get_settings()
os.environ.setdefault("DATABASE_URL", _settings.database_url)

db = Prisma(datasource={"url": _settings.database_url})


async def connect_db() -> None:
    if not db.is_connected():
        await db.connect()


async def disconnect_db() -> None:
    if db.is_connected():
        await db.disconnect()


async def get_db() -> AsyncGenerator[Prisma, None]:
    yield db
