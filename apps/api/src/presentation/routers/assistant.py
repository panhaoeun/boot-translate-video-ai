"""AI Assistant command parser and workflow dispatch."""

import re
from typing import Annotated, Any

from fastapi import APIRouter, Depends
from prisma import Prisma
from pydantic import BaseModel, Field

from src.core.deps import CurrentUser, get_db
from src.infrastructure.redis_client import enqueue_bull_job

router = APIRouter(prefix="/assistant", tags=["Assistant"])

INTENT_PATTERNS: dict[str, list[str]] = {
    "translate": [r"translate", r"dub", r"localization"],
    "split": [r"split", r"cut at"],
    "crop": [r"crop", r"resize frame"],
    "remove_silence": [r"remove silence", r"trim silence", r"delete pauses"],
    "generate_shorts": [r"generate shorts", r"create shorts", r"make short"],
    "generate_captions": [r"generate captions", r"add subtitles", r"create captions"],
    "enhance_voice": [r"enhance voice", r"improve audio", r"clean audio"],
    "remove_noise": [r"remove noise", r"denoise", r"noise reduction"],
    "upscale": [r"upscale", r"increase resolution", r"enhance video"],
    "publish": [r"publish", r"export and publish", r"upload to"],
}


class ChatMessage(BaseModel):
    role: str = Field(pattern="^(user|assistant)$")
    content: str


class AssistantRequest(BaseModel):
    project_id: str
    video_id: str | None = None
    message: str = Field(min_length=1, max_length=2000)
    history: list[ChatMessage] = []


class AssistantResponse(BaseModel):
    reply: str
    intent: str | None
    workflow: dict[str, Any] | None
    job_id: str | None = None


@router.post("/chat", response_model=AssistantResponse)
async def chat(
    data: AssistantRequest,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> AssistantResponse:
    intent = _parse_intent(data.message)
    workflow = _build_workflow(intent, data.project_id, data.video_id, data.message)

    job_id = None
    if workflow and workflow.get("dispatch"):
        job = await db.job.create(
            data={
                "projectId": data.project_id,
                "videoId": data.video_id,
                "type": workflow["job_type"],
                "status": "QUEUED",
                "input": workflow["input"],
            }
        )
        await enqueue_bull_job(workflow["queue"], {
            "jobId": job.id,
            "projectId": data.project_id,
            "videoId": data.video_id,
            "userId": user.id,
            "type": workflow["job_type"],
            "input": workflow["input"],
        })
        job_id = job.id

    reply = _generate_reply(intent, workflow)
    return AssistantResponse(
        reply=reply,
        intent=intent,
        workflow=workflow,
        job_id=job_id,
    )


def _parse_intent(message: str) -> str | None:
    msg_lower = message.lower()
    for intent, patterns in INTENT_PATTERNS.items():
        for pattern in patterns:
            if re.search(pattern, msg_lower):
                return intent
    return None


def _build_workflow(
    intent: str | None, project_id: str, video_id: str | None, message: str
) -> dict[str, Any] | None:
    if not intent:
        return None

    workflows: dict[str, dict] = {
        "translate": {
            "dispatch": True,
            "job_type": "TRANSLATION",
            "queue": "translation",
            "input": {"projectId": project_id, "videoId": video_id, "command": message},
        },
        "generate_captions": {
            "dispatch": True,
            "job_type": "SUBTITLE",
            "queue": "subtitle",
            "input": {"projectId": project_id, "videoId": video_id, "command": message},
        },
        "remove_silence": {
            "dispatch": True,
            "job_type": "RENDER",
            "queue": "render",
            "input": {"projectId": project_id, "videoId": video_id, "filter": "remove_silence"},
        },
        "enhance_voice": {
            "dispatch": True,
            "job_type": "VOICE",
            "queue": "voice",
            "input": {"projectId": project_id, "videoId": video_id, "filter": "enhance"},
        },
        "generate_shorts": {
            "dispatch": True,
            "job_type": "RENDER",
            "queue": "render",
            "input": {"projectId": project_id, "videoId": video_id, "format": "shorts"},
        },
    }
    return workflows.get(intent, {"dispatch": False, "intent": intent})


def _generate_reply(intent: str | None, workflow: dict[str, Any] | None) -> str:
    if not intent:
        return (
            "I can help you translate videos, generate captions, remove silence, "
            "enhance voice, create shorts, and more. Try: 'Translate this video to Spanish' "
            "or 'Generate captions for this clip'."
        )
    if workflow and workflow.get("dispatch"):
        return f"Got it! I've started the '{intent.replace('_', ' ')}' workflow. You'll see progress in the jobs panel."
    return f"I understood you want to '{intent.replace('_', ' ')}'. This feature is coming soon."
