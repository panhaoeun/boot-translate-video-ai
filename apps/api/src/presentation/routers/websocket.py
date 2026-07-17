"""WebSocket routes for real-time job progress."""

import json
from typing import Annotated

from fastapi import APIRouter, Depends, WebSocket, WebSocketDisconnect
from prisma import Prisma

from src.core.security import decode_access_token
from src.infrastructure.redis_client import get_redis
from src.infrastructure.database import get_db

router = APIRouter(tags=["WebSocket"])


@router.websocket("/ws/projects/{project_id}")
async def project_websocket(
    websocket: WebSocket,
    project_id: str,
    token: str,
) -> None:
    try:
        payload = decode_access_token(token)
        if payload.get("type") != "access":
            await websocket.close(code=4001)
            return
    except ValueError:
        await websocket.close(code=4001)
        return

    await websocket.accept()
    redis = await get_redis()
    pubsub = redis.pubsub()
    channel = f"project:{project_id}:events"
    await pubsub.subscribe(channel)

    try:
        async for message in pubsub.listen():
            if message["type"] == "message":
                data = message["data"]
                if isinstance(data, bytes):
                    data = data.decode()
                await websocket.send_text(data)
    except WebSocketDisconnect:
        pass
    finally:
        await pubsub.unsubscribe(channel)
        await pubsub.close()
