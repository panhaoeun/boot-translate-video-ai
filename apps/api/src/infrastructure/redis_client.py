"""Redis client and job queue helpers."""

import json
from typing import Any

import httpx
import redis.asyncio as redis

from src.core.config import get_settings

_redis: redis.Redis | None = None


async def get_redis() -> redis.Redis:
    global _redis
    if _redis is None:
        settings = get_settings()
        _redis = redis.from_url(settings.redis_url, decode_responses=True)
    return _redis


async def close_redis() -> None:
    global _redis
    if _redis:
        await _redis.close()
        _redis = None


async def publish_job_event(project_id: str, event: dict[str, Any]) -> None:
    client = await get_redis()
    channel = f"project:{project_id}:events"
    await client.publish(channel, json.dumps(event))


async def enqueue_bull_job(queue_name: str, payload: dict[str, Any]) -> str:
    """Enqueue job via BullMQ worker HTTP API."""
    settings = get_settings()
    job_id = payload.get("jobId", "")
    url = f"{settings.worker_enqueue_url.rstrip('/')}/enqueue/{queue_name}"

    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            response = await client.post(url, json=payload)
            if response.status_code >= 400:
                detail = response.json().get("detail", response.text) if response.content else response.text
                raise RuntimeError(f"Failed to enqueue {queue_name} job: {detail}")
            return job_id
    except (httpx.TimeoutException, httpx.ConnectError):
        raise RuntimeError(
            f"Worker service at {settings.worker_enqueue_url} is not reachable. "
            f"Make sure the worker is running (npm run dev from project root)."
        )
