"""Test fixtures."""

import pytest
from httpx import ASGITransport, AsyncClient

from src.infrastructure.database import connect_db, disconnect_db
from src.main import app


@pytest.fixture
async def client():
    await connect_db()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac
    await disconnect_db()
