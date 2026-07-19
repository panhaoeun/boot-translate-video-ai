"""AI Assistant — natural language commands for the dubbing studio."""

from __future__ import annotations

import re
from typing import Annotated, Any

from fastapi import APIRouter, Depends
from prisma import Prisma
from pydantic import BaseModel, Field

from src.core.deps import CurrentUser, get_db
from src.domain.dubbing import build_voice_design_prompt
from src.infrastructure.jobs import create_job
from src.infrastructure.redis_client import enqueue_bull_job

router = APIRouter(prefix="/assistant", tags=["Assistant"])

LANG_MAP = {
    "japanese": "ja",
    "spanish": "es",
    "french": "fr",
    "german": "de",
    "khmer": "km",
    "chinese": "zh",
    "korean": "ko",
    "thai": "th",
    "vietnamese": "vi",
    "portuguese": "pt",
    "italian": "it",
    "arabic": "ar",
    "english": "en",
}


class ChatMessage(BaseModel):
    role: str = Field(pattern="^(user|assistant)$")
    content: str


class AssistantRequest(BaseModel):
    project_id: str
    video_id: str | None = None
    translation_id: str | None = None
    segment_id: str | None = None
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
    intent, params = _parse(data.message)
    job_id = None
    workflow: dict[str, Any] | None = {"intent": intent, "params": params}

    try:
        if intent == "translate":
            job_id, workflow = await _do_translate(db, user.id, data, params)
        elif intent == "speaker_style":
            job_id, workflow = await _do_speaker_style(db, user.id, data, params)
        elif intent == "segment_emotion":
            job_id, workflow = await _do_segment_emotion(db, user.id, data, params)
        elif intent == "regenerate_sentence":
            job_id, workflow = await _do_regenerate(db, user.id, data, params)
        elif intent == "same_voice":
            job_id, workflow = await _do_same_voice(db, user.id, data, params)
        elif intent == "update_subtitles":
            job_id, workflow = await _do_subtitles(db, user.id, data)
        elif intent == "generate_captions":
            job_id, workflow = await _do_subtitles(db, user.id, data)
        else:
            workflow = {"dispatch": False, "intent": intent}
    except Exception as exc:  # noqa: BLE001
        return AssistantResponse(
            reply=f"I understood '{intent}', but hit an error: {exc}",
            intent=intent,
            workflow=workflow,
            job_id=None,
        )

    return AssistantResponse(
        reply=_reply(intent, workflow),
        intent=intent,
        workflow=workflow,
        job_id=job_id,
    )


def _parse(message: str) -> tuple[str | None, dict[str, Any]]:
    msg = message.lower().strip()
    params: dict[str, Any] = {}

    m = re.search(r"speaker\s*(\d+)", msg)
    if m:
        params["speaker_n"] = int(m.group(1))

    m = re.search(r"(?:excitement|intensity|emotion).*?(\d{1,3})\s*%?", msg)
    if m:
        params["intensity"] = min(100, int(m.group(1)))

    for name, code in LANG_MAP.items():
        if name in msg:
            params["target_lang"] = code
            params["target_lang_name"] = name
            break

    if re.search(r"regenerate\s+only\s+this\s+sentence|regenerate\s+this\s+segment", msg):
        return "regenerate_sentence", params
    if re.search(r"same\s+voice\s+throughout|use\s+the\s+same\s+voice", msg):
        return "same_voice", params
    if re.search(r"update\s+subtitles|resync\s+subtitles", msg):
        return "update_subtitles", params
    if re.search(r"generate\s+captions|add\s+subtitles|create\s+captions", msg):
        return "generate_captions", params
    if re.search(
        r"calmer|youthful|warm\s+documentary|documentary\s+narrator|"
        r"speaker\s*\d+.*(?:voice|sound|style)|make\s+speaker",
        msg,
    ):
        if "calm" in msg:
            params["style"] = "Documentary Narrator"
            params["emotion"] = "Calm"
        elif "youth" in msg or "young" in msg:
            params["style"] = "Young Adult"
            params["emotion"] = "Friendly"
        elif "document" in msg or "narrator" in msg:
            params["style"] = "Documentary Narrator"
            params["emotion"] = "Documentary"
        elif "emotional" in msg or "excit" in msg:
            params["style"] = "Movie Character"
            params["emotion"] = "Excited"
        elif "child" in msg:
            params["style"] = "Child Soft"
            params["emotion"] = "Playful"
        return "speaker_style", params
    if re.search(r"more\s+emotional|increase\s+excit|excitement\s+to", msg):
        params.setdefault("emotion", "Excited")
        params.setdefault("intensity", 90)
        return "segment_emotion", params
    if re.search(r"translate|dub|localize", msg):
        return "translate", params
    return None, params


async def _resolve_translation(db: Prisma, data: AssistantRequest):
    if data.translation_id:
        t = await db.translation.find_unique(where={"id": data.translation_id})
        if t:
            return t
    if data.video_id:
        return await db.translation.find_first(
            where={"videoId": data.video_id, "projectId": data.project_id},
            order={"createdAt": "desc"},
        )
    return await db.translation.find_first(
        where={"projectId": data.project_id},
        order={"createdAt": "desc"},
    )


async def _do_translate(
    db: Prisma, user_id: str, data: AssistantRequest, params: dict[str, Any]
) -> tuple[str, dict]:
    video_id = data.video_id
    if not video_id:
        video = await db.video.find_first(
            where={"projectId": data.project_id},
            order={"createdAt": "desc"},
        )
        if not video:
            raise RuntimeError("No video in this project")
        video_id = video.id

    target = params.get("target_lang") or "en"
    translation = await db.translation.create(
        data={
            "project": {"connect": {"id": data.project_id}},
            "video": {"connect": {"id": video_id}},
            "sourceLang": "auto",
            "targetLang": target,
            "status": "PROCESSING",
        }
    )
    job_input = {
        "translationId": translation.id,
        "sourceLang": "auto",
        "targetLang": target,
    }
    job = await create_job(
        db,
        project_id=data.project_id,
        video_id=video_id,
        job_type="SPEECH",
        input_data=job_input,
    )
    await enqueue_bull_job(
        "speech",
        {
            "jobId": job.id,
            "projectId": data.project_id,
            "videoId": video_id,
            "userId": user_id,
            "type": "SPEECH",
            "input": job_input,
        },
    )
    return job.id, {
        "dispatch": True,
        "translation_id": translation.id,
        "target_lang": target,
    }


async def _do_speaker_style(
    db: Prisma, user_id: str, data: AssistantRequest, params: dict[str, Any]
) -> tuple[str | None, dict]:
    translation = await _resolve_translation(db, data)
    if not translation:
        raise RuntimeError("No translation found — translate the video first")

    speakers = await db.speaker.find_many(
        where={"videoId": translation.videoId},
        order={"createdAt": "asc"},
    )
    if not speakers:
        raise RuntimeError("No speakers analyzed yet")

    n = params.get("speaker_n") or 1
    speaker = speakers[min(max(n - 1, 0), len(speakers) - 1)]
    style = params.get("style") or "Young Adult"
    emotion = params.get("emotion") or "Calm"

    await db.speaker.update(
        where={"id": speaker.id},
        data={
            "style": style,
            "voicePrompt": build_voice_design_prompt(
                age_group=speaker.ageGroup or "Adult",
                style=style,
                energy=speaker.energy,
                pitch=speaker.pitch or "Medium",
                speaking_rate=speaker.speakingRate,
                emotion=emotion,
                intensity=params.get("intensity", 50),
            ),
        },
    )

    segs = await db.dialoguesegment.find_many(
        where={"translationId": translation.id, "speakerId": speaker.id}
    )
    for s in segs:
        await db.dialoguesegment.update(
            where={"id": s.id},
            data={"emotion": emotion, "emotionIntensity": params.get("intensity", 50)},
        )

    job_input = {
        "translationId": translation.id,
        "sourceLang": translation.sourceLang,
        "targetLang": translation.targetLang,
        "segmentIds": [s.id for s in segs],
        "skipChain": True,
    }
    job = await create_job(
        db,
        project_id=data.project_id,
        video_id=translation.videoId,
        job_type="VOICE_SEGMENT",
        input_data=job_input,
    )
    await enqueue_bull_job(
        "voice-segment",
        {
            "jobId": job.id,
            "projectId": data.project_id,
            "videoId": translation.videoId,
            "userId": user_id,
            "type": "VOICE_SEGMENT",
            "input": job_input,
        },
    )
    return job.id, {
        "dispatch": True,
        "speaker_id": speaker.id,
        "style": style,
        "segments": len(segs),
    }


async def _do_segment_emotion(
    db: Prisma, user_id: str, data: AssistantRequest, params: dict[str, Any]
) -> tuple[str | None, dict]:
    translation = await _resolve_translation(db, data)
    if not translation:
        raise RuntimeError("No translation found")

    segment_id = data.segment_id
    if not segment_id:
        seg = await db.dialoguesegment.find_first(
            where={"translationId": translation.id},
            order={"startMs": "asc"},
        )
        if not seg:
            raise RuntimeError("No dialogue segments")
        segment_id = seg.id

    emotion = params.get("emotion") or "Excited"
    intensity = params.get("intensity", 90)
    await db.dialoguesegment.update(
        where={"id": segment_id},
        data={"emotion": emotion, "emotionIntensity": intensity},
    )

    job_input = {
        "translationId": translation.id,
        "sourceLang": translation.sourceLang,
        "targetLang": translation.targetLang,
        "segmentIds": [segment_id],
        "skipChain": True,
    }
    job = await create_job(
        db,
        project_id=data.project_id,
        video_id=translation.videoId,
        job_type="VOICE_SEGMENT",
        input_data=job_input,
    )
    await enqueue_bull_job(
        "voice-segment",
        {
            "jobId": job.id,
            "projectId": data.project_id,
            "videoId": translation.videoId,
            "userId": user_id,
            "type": "VOICE_SEGMENT",
            "input": job_input,
        },
    )
    return job.id, {
        "dispatch": True,
        "segment_id": segment_id,
        "emotion": emotion,
        "intensity": intensity,
    }


async def _do_regenerate(
    db: Prisma, user_id: str, data: AssistantRequest, params: dict[str, Any]
) -> tuple[str | None, dict]:
    return await _do_segment_emotion(db, user_id, data, {**params, "emotion": params.get("emotion") or "Neutral"})


async def _do_same_voice(
    db: Prisma, user_id: str, data: AssistantRequest, params: dict[str, Any]
) -> tuple[str | None, dict]:
    translation = await _resolve_translation(db, data)
    if not translation:
        raise RuntimeError("No translation found")
    speakers = await db.speaker.find_many(where={"videoId": translation.videoId})
    if not speakers:
        raise RuntimeError("No speakers")
    primary = speakers[0]
    for sp in speakers[1:]:
        await db.speaker.update(
            where={"id": sp.id},
            data={
                "style": primary.style,
                "voicePrompt": primary.voicePrompt,
                "voiceId": primary.voiceId,
                "ageGroup": primary.ageGroup,
                "energy": primary.energy,
                "pitch": primary.pitch,
                "speakingRate": primary.speakingRate,
            },
        )
    segs = await db.dialoguesegment.find_many(where={"translationId": translation.id})
    job_input = {
        "translationId": translation.id,
        "sourceLang": translation.sourceLang,
        "targetLang": translation.targetLang,
        "segmentIds": [s.id for s in segs],
        "skipChain": True,
    }
    job = await create_job(
        db,
        project_id=data.project_id,
        video_id=translation.videoId,
        job_type="VOICE_SEGMENT",
        input_data=job_input,
    )
    await enqueue_bull_job(
        "voice-segment",
        {
            "jobId": job.id,
            "projectId": data.project_id,
            "videoId": translation.videoId,
            "userId": user_id,
            "type": "VOICE_SEGMENT",
            "input": job_input,
        },
    )
    return job.id, {"dispatch": True, "voice_from": primary.id, "segments": len(segs)}


async def _do_subtitles(db: Prisma, user_id: str, data: AssistantRequest) -> tuple[str | None, dict]:
    translation = await _resolve_translation(db, data)
    if not translation:
        raise RuntimeError("No translation found")
    job_input = {
        "translationId": translation.id,
        "skipChain": True,
    }
    job = await create_job(
        db,
        project_id=data.project_id,
        video_id=translation.videoId,
        job_type="SUBTITLE",
        input_data=job_input,
    )
    await enqueue_bull_job(
        "subtitle",
        {
            "jobId": job.id,
            "projectId": data.project_id,
            "videoId": translation.videoId,
            "userId": user_id,
            "type": "SUBTITLE",
            "input": job_input,
        },
    )
    return job.id, {"dispatch": True}


def _reply(intent: str | None, workflow: dict[str, Any] | None) -> str:
    if not intent:
        return (
            "I can help with dubbing: translate into a language, change speaker style, "
            "adjust emotion, regenerate a sentence, use one voice throughout, or update subtitles. "
            "Try: 'Translate this movie into Japanese' or 'Make Speaker 1 sound calmer'."
        )
    if workflow and workflow.get("dispatch"):
        return f"Done — started '{intent.replace('_', ' ')}'. Watch the jobs panel for progress."
    return f"Understood '{intent}', but nothing was dispatched. Check that a translation exists."
