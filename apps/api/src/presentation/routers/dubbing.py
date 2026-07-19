"""Speaker + dialogue segment APIs for the AI dubbing studio."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends
from prisma import Json, Prisma
from pydantic import BaseModel, Field

from src.core.deps import CurrentUser, get_db
from src.core.exceptions import NotFoundError
from src.domain.dubbing import (
    EMOTION_OPTIONS,
    VOICE_STYLE_PRESETS,
    build_timeline_from_segments,
    build_voice_design_prompt,
    segment_to_dict,
    speaker_to_dict,
)
from src.infrastructure.jobs import create_job
from src.infrastructure.redis_client import enqueue_bull_job
from src.infrastructure.timelines import create_timeline_version

router = APIRouter(tags=["Dubbing"])


class PatchSpeakerRequest(BaseModel):
    label: str | None = None
    age_group: str | None = None
    style: str | None = None
    energy: float | None = Field(default=None, ge=0, le=1)
    pitch: str | None = None
    speaking_rate: float | None = Field(default=None, ge=0.5, le=2.0)
    language: str | None = None
    accent: str | None = None
    voice_id: str | None = None
    voice_prompt: str | None = None
    preserve_identity: bool | None = None
    reference_audio_key: str | None = None


class PatchSegmentRequest(BaseModel):
    original_text: str | None = None
    translated_text: str | None = None
    emotion: str | None = None
    emotion_intensity: int | None = Field(default=None, ge=0, le=100)
    playback_speed: float | None = Field(default=None, ge=0.5, le=2.0)
    pitch: float | None = None
    pause_ms: int | None = Field(default=None, ge=0, le=5000)
    pronunciation: dict[str, Any] | None = None
    start_ms: int | None = None
    end_ms: int | None = None
    speaker_id: str | None = None


class RegenerateRequest(BaseModel):
    segment_ids: list[str] | None = None
    speaker_id: str | None = None


@router.get("/videos/{video_id}/speakers")
async def list_speakers(
    video_id: str,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> list[dict]:
    video = await db.video.find_unique(where={"id": video_id})
    if not video:
        raise NotFoundError("Video")
    speakers = await db.speaker.find_many(where={"videoId": video_id}, order={"createdAt": "asc"})
    return [speaker_to_dict(s) for s in speakers]


@router.patch("/speakers/{speaker_id}")
async def patch_speaker(
    speaker_id: str,
    data: PatchSpeakerRequest,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> dict:
    speaker = await db.speaker.find_unique(where={"id": speaker_id})
    if not speaker:
        raise NotFoundError("Speaker")

    updates: dict[str, Any] = {}
    mapping = {
        "label": "label",
        "age_group": "ageGroup",
        "style": "style",
        "energy": "energy",
        "pitch": "pitch",
        "speaking_rate": "speakingRate",
        "language": "language",
        "accent": "accent",
        "voice_id": "voiceId",
        "voice_prompt": "voicePrompt",
        "preserve_identity": "preserveIdentity",
        "reference_audio_key": "referenceAudioKey",
    }
    payload = data.model_dump(exclude_unset=True)
    for k, v in payload.items():
        updates[mapping[k]] = v

    # Refresh voice prompt when style/age/energy change without explicit prompt
    if updates and "voicePrompt" not in updates:
        style = updates.get("style", speaker.style) or "Young Adult"
        age = updates.get("ageGroup", speaker.ageGroup) or "Adult"
        energy = updates.get("energy", speaker.energy)
        pitch = updates.get("pitch", speaker.pitch) or "Medium"
        rate = updates.get("speakingRate", speaker.speakingRate)
        updates["voicePrompt"] = build_voice_design_prompt(
            age_group=age,
            style=style,
            energy=energy,
            pitch=pitch,
            speaking_rate=rate,
            custom_prompt=None,
        )

    updated = await db.speaker.update(where={"id": speaker_id}, data=updates)
    return speaker_to_dict(updated)


@router.get("/videos/{video_id}/dialogue-segments")
async def list_segments(
    video_id: str,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
    translation_id: str | None = None,
) -> list[dict]:
    video = await db.video.find_unique(where={"id": video_id})
    if not video:
        raise NotFoundError("Video")
    where: dict[str, Any] = {"videoId": video_id}
    if translation_id:
        where["translationId"] = translation_id
    segments = await db.dialoguesegment.find_many(where=where, order={"startMs": "asc"})
    return [segment_to_dict(s) for s in segments]


@router.patch("/dialogue-segments/{segment_id}")
async def patch_segment(
    segment_id: str,
    data: PatchSegmentRequest,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> dict:
    segment = await db.dialoguesegment.find_unique(where={"id": segment_id})
    if not segment:
        raise NotFoundError("DialogueSegment")

    mapping = {
        "original_text": "originalText",
        "translated_text": "translatedText",
        "emotion": "emotion",
        "emotion_intensity": "emotionIntensity",
        "playback_speed": "playbackSpeed",
        "pitch": "pitch",
        "pause_ms": "pauseMs",
        "pronunciation": "pronunciation",
        "start_ms": "startMs",
        "end_ms": "endMs",
        "speaker_id": "speakerId",
    }
    updates: dict[str, Any] = {}
    for k, v in data.model_dump(exclude_unset=True).items():
        field = mapping[k]
        updates[field] = Json(v) if field == "pronunciation" and v is not None else v

    updated = await db.dialoguesegment.update(where={"id": segment_id}, data=updates)
    return segment_to_dict(updated)


@router.post("/translations/{translation_id}/regenerate")
async def regenerate_segments(
    translation_id: str,
    data: RegenerateRequest,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> dict:
    translation = await db.translation.find_unique(where={"id": translation_id})
    if not translation:
        raise NotFoundError("Translation")

    segment_ids = list(data.segment_ids or [])
    if data.speaker_id:
        segs = await db.dialoguesegment.find_many(
            where={"translationId": translation_id, "speakerId": data.speaker_id}
        )
        segment_ids = [s.id for s in segs]

    job_input = {
        "translationId": translation_id,
        "sourceLang": translation.sourceLang,
        "targetLang": translation.targetLang,
        "voiceId": translation.voiceId,
        "segmentIds": segment_ids or None,
        "skipChain": True,
    }
    job = await create_job(
        db,
        project_id=translation.projectId,
        video_id=translation.videoId,
        job_type="VOICE_SEGMENT",
        input_data=job_input,
    )
    await enqueue_bull_job(
        "voice-segment",
        {
            "jobId": job.id,
            "projectId": translation.projectId,
            "videoId": translation.videoId,
            "userId": user.id,
            "type": "VOICE_SEGMENT",
            "input": job_input,
        },
    )
    return {"job_id": job.id, "segment_ids": segment_ids, "status": "QUEUED"}


@router.post("/translations/{translation_id}/sync-timeline")
async def sync_timeline(
    translation_id: str,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> dict:
    translation = await db.translation.find_unique(where={"id": translation_id})
    if not translation:
        raise NotFoundError("Translation")
    video = await db.video.find_unique(where={"id": translation.videoId})
    speakers = await db.speaker.find_many(where={"videoId": translation.videoId})
    segments = await db.dialoguesegment.find_many(
        where={"translationId": translation_id},
        order={"startMs": "asc"},
    )
    duration = video.duration if video and video.duration else 60.0
    data = build_timeline_from_segments(
        duration_sec=duration,
        video_id=translation.videoId,
        translation_id=translation_id,
        source_lang=translation.sourceLang,
        target_lang=translation.targetLang,
        speakers=speakers,
        segments=segments,
    )
    latest = await db.timeline.find_first(
        where={"projectId": translation.projectId},
        order={"version": "desc"},
    )
    version = (latest.version if latest else 0) + 1
    timeline = await create_timeline_version(
        db,
        project_id=translation.projectId,
        payload=data,
        version=version,
    )
    return {"timeline_id": timeline.id, "version": timeline.version}


@router.get("/dubbing/meta")
async def dubbing_meta(user: CurrentUser) -> dict:
    return {
        "emotions": EMOTION_OPTIONS,
        "voice_styles": list(VOICE_STYLE_PRESETS.keys()),
        "style_presets": VOICE_STYLE_PRESETS,
    }
