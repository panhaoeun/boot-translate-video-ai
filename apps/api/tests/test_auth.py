"""API tests."""

import pytest


@pytest.mark.asyncio
async def test_health(client):
    response = await client.get("/health")
    assert response.status_code == 200
    assert response.json()["status"] == "healthy"


@pytest.mark.asyncio
async def test_register_and_login(client):
    register_data = {
        "email": "test@example.com",
        "password": "securepass123",
        "name": "Test User",
    }
    response = await client.post("/api/v1/auth/register", json=register_data)
    if response.status_code == 201:
        data = response.json()
        assert "access_token" in data
        assert "refresh_token" in data

        me_response = await client.get(
            "/api/v1/auth/me",
            headers={"Authorization": f"Bearer {data['access_token']}"},
        )
        assert me_response.status_code == 200
        assert me_response.json()["email"] == "test@example.com"
    else:
        login_response = await client.post(
            "/api/v1/auth/login",
            json={"email": "test@example.com", "password": "securepass123"},
        )
        assert login_response.status_code == 200
