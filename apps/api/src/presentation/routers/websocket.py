"""WebSocket routes for real-time job progress with debounced updates."""

import asyncio
import json
import time
from typing import Annotated

from fastapi import APIRouter, Depends, WebSocket, WebSocketDisconnect
from prisma import Prisma

from src.core.security import decode_access_token
from src.infrastructure.redis_client import get_redis
from src.infrastructure.database import get_db

router = APIRouter(tags=["WebSocket"])

PIPELINE_STAGES = [
    ("UPLOAD", 0),
    ("DOWNLOAD", 5),
    ("METADATA", 10),
    ("THUMBNAIL", 15),
    ("PROXY", 20),
    ("SPEECH_EXTRACT", 25),
    ("SPEECH", 30),
    ("SPEAKER_ANALYSIS", 40),
    ("FACE_ANALYSIS", 45),
    ("TRANSLATION", 55),
    ("VOICE_SEGMENT", 70),
    ("SUBTITLE", 85),
    ("AUDIO_MIX", 90),
    ("LIP_SYNC", 93),
    ("RENDER", 96),
    ("EXPORT", 98),
    ("COMPLETED", 100),
]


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

    last_send = 0.0
    debounce_ms = 100
    last_event: dict | None = None

    try:
        async for message in pubsub.listen():
            if message["type"] == "message":
                data = message["data"]
                if isinstance(data, bytes):
                    data = data.decode()

                try:
                    event = json.loads(data)
                except json.JSONDecodeError:
                    continue

                event_type = event.get("type", "unknown")
                job_type = event.get("jobType", event.get("type", ""))

                if event_type == "job_progress" or event_type == "job_complete" or event_type == "job_failed":
                    stage = next(
                        (s for s in PIPELINE_STAGES if s[0] == job_type),
                        (job_type, event.get("progress", 50)),
                    )
                    event["stage_progress"] = stage[1] if isinstance(stage, tuple) else 50
                    event["timestamp"] = time.time()

                    current_time = time.time()
                    if current_time - last_send < debounce_ms / 1000 and event_type != "job_failed":
                        last_event = event
                        continue

                    last_send = current_time
                    last_event = None
                    await websocket.send_text(json.dumps(event))
                elif event_type == "translation_started":
                    await websocket.send_text(json.dumps(event))
                else:
                    if last_event:
                        await websocket.send_text(json.dumps(last_event))
                        last_event = None
                    await websocket.send_text(json.dumps(event))

        if last_event:
            try:
                await websocket.send_text(json.dumps(last_event))
            except Exception:
                pass

    except WebSocketDisconnect:
        pass
    finally:
        try:
            await pubsub.unsubscribe(channel)
            await pubsub.close()
        except Exception:
            pass


@router.websocket("/ws/projects/{project_id}/stream")
async def project_websocket_stream(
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
    last_job_data: dict[str, dict] = {}
    debounce_interval = 0.15

    pubsub = redis.pubsub()
    channel = f"project:{project_id}:events"
    await pubsub.subscribe(channel)

    try:
        async def send_debounced():
            while True:
                await asyncio.sleep(debounce_interval)
                if last_job_data:
                    snapshot = list(last_job_data.values())
                    try:
                        await websocket.send_text(json.dumps({
                            "type": "batch_progress",
                            "jobs": snapshot,
                            "timestamp": time.time(),
                        }))
                    except Exception:
                        break
                last_job_data.clear()

        send_task = asyncio.create_task(send_debounced())

        async for message in pubsub.listen():
            if message["type"] == "message":
                data = message["data"]
                if isinstance(data, bytes):
                    data = data.decode()
                try:
                    event = json.loads(data)
                except json.JSONDecodeError:
                    continue

                job_id = event.get("jobId")
                if job_id and ("progress" in event or event.get("type") in ("job_complete", "job_failed")):
                    last_job_data[job_id] = event

                if event.get("type") in ("job_failed", "job_complete"):
                    if last_job_data:
                        snapshot = list(last_job_data.values())
                        try:
                            await websocket.send_text(json.dumps({
                                "type": "batch_progress",
                                "jobs": snapshot,
                                "timestamp": time.time(),
                            }))
                        except Exception:
                            pass
                        last_job_data.clear()

        send_task.cancel()
    except WebSocketDisconnect:
        pass
    finally:
        try:
            await pubsub.unsubscribe(channel)
            await pubsub.close()
        except Exception:
            pass
