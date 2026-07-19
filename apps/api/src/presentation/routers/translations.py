"""Translation pipeline routes — starts ordered dubbing DAG at SPEECH."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends
from prisma import Prisma
from pydantic import BaseModel, Field

from src.core.deps import CurrentUser, get_db
from src.core.exceptions import NotFoundError
from src.infrastructure.jobs import create_job
from src.infrastructure.redis_client import enqueue_bull_job, publish_job_event

router = APIRouter(tags=["Translation"])

PIPELINE_TYPES = [
    "SPEECH",
    "SPEAKER_ANALYSIS",
    "TRANSLATION",
    "VOICE_SEGMENT",
    "SUBTITLE",
    "AUDIO_MIX",
    "RENDER",
]


class CreateTranslationRequest(BaseModel):
    video_id: str
    source_lang: str = Field(default="auto")
    target_lang: str = Field(min_length=2, max_length=10)
    voice_id: str | None = None
    emotion: str | None = Field(default=None, max_length=64)


class TranslationResponse(BaseModel):
    id: str
    project_id: str
    video_id: str
    source_lang: str
    target_lang: str
    voice_id: str | None
    status: str
    transcript: Any
    translated_text: Any
    jobs: list[dict] = []
    created_at: Any


@router.post("/projects/{project_id}/translations", response_model=TranslationResponse, status_code=201)
async def create_translation(
    project_id: str,
    data: CreateTranslationRequest,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> TranslationResponse:
    video = await db.video.find_unique(where={"id": data.video_id})
    if not video or video.projectId != project_id:
        raise NotFoundError("Video")

    if data.voice_id:
        voice = await db.voice.find_unique(where={"id": data.voice_id})
        if not voice:
            raise NotFoundError("Voice")

    translation_data: dict[str, Any] = {
        "project": {"connect": {"id": project_id}},
        "video": {"connect": {"id": data.video_id}},
        "sourceLang": data.source_lang,
        "targetLang": data.target_lang,
        "status": "PROCESSING",
    }
    if data.voice_id:
        translation_data["voice"] = {"connect": {"id": data.voice_id}}

    translation = await db.translation.create(data=translation_data)

    # Ordered pipeline: enqueue SPEECH only; workers chain the rest.
    job_input = {
        "translationId": translation.id,
        "sourceLang": data.source_lang,
        "targetLang": data.target_lang,
        "voiceId": data.voice_id,
        "emotion": data.emotion,
    }
    job = await create_job(
        db,
        project_id=project_id,
        video_id=data.video_id,
        job_type="SPEECH",
        input_data=job_input,
    )
    await enqueue_bull_job(
        "speech",
        {
            "jobId": job.id,
            "projectId": project_id,
            "videoId": data.video_id,
            "userId": user.id,
            "type": "SPEECH",
            "input": job_input,
        },
    )
    jobs = [{"id": job.id, "type": "SPEECH", "status": "QUEUED"}]

    await publish_job_event(
        project_id,
        {"type": "translation_started", "translationId": translation.id},
    )

    return TranslationResponse(
        id=translation.id,
        project_id=translation.projectId,
        video_id=translation.videoId,
        source_lang=translation.sourceLang,
        target_lang=translation.targetLang,
        voice_id=translation.voiceId,
        status=translation.status,
        transcript=translation.transcript,
        translated_text=translation.translatedText,
        jobs=jobs,
        created_at=translation.createdAt,
    )


@router.get("/translations", response_model=list[TranslationResponse])
async def list_translations_by_video(
    video_id: str,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> list[TranslationResponse]:
    translations = await db.translation.find_many(
        where={"videoId": video_id},
        order={"createdAt": "desc"},
    )
    return [
        TranslationResponse(
            id=t.id,
            project_id=t.projectId,
            video_id=t.videoId,
            source_lang=t.sourceLang,
            target_lang=t.targetLang,
            voice_id=t.voiceId,
            status=t.status,
            transcript=t.transcript,
            translated_text=t.translatedText,
            created_at=t.createdAt,
        )
        for t in translations
    ]


@router.get("/translations/{translation_id}", response_model=TranslationResponse)
async def get_translation(
    translation_id: str,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> TranslationResponse:
    translation = await db.translation.find_unique(where={"id": translation_id})
    if not translation:
        raise NotFoundError("Translation")

    candidates = await db.job.find_many(
        where={
            "projectId": translation.projectId,
            "videoId": translation.videoId,
            "type": {"in": PIPELINE_TYPES},
        },
        order={"createdAt": "desc"},
        take=80,
    )

    jobs = [
        j
        for j in candidates
        if isinstance(j.input, dict) and j.input.get("translationId") == translation_id
    ]
    if not jobs:
        jobs = [j for j in candidates if j.type in PIPELINE_TYPES][:7]

    type_order = {name: idx for idx, name in enumerate(PIPELINE_TYPES)}
    jobs.sort(key=lambda j: (type_order.get(j.type, 99), j.createdAt))

    return TranslationResponse(
        id=translation.id,
        project_id=translation.projectId,
        video_id=translation.videoId,
        source_lang=translation.sourceLang,
        target_lang=translation.targetLang,
        voice_id=translation.voiceId,
        status=translation.status,
        transcript=translation.transcript,
        translated_text=translation.translatedText,
        jobs=[
            {"id": j.id, "type": j.type, "status": j.status, "progress": j.progress}
            for j in jobs
        ],
        created_at=translation.createdAt,
    )


@router.get("/projects/{project_id}/translations", response_model=list[TranslationResponse])
async def list_translations(
    project_id: str,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> list[TranslationResponse]:
    translations = await db.translation.find_many(
        where={"projectId": project_id},
        order={"createdAt": "desc"},
    )
    return [
        TranslationResponse(
            id=t.id,
            project_id=t.projectId,
            video_id=t.videoId,
            source_lang=t.sourceLang,
            target_lang=t.targetLang,
            voice_id=t.voiceId,
            status=t.status,
            transcript=t.transcript,
            translated_text=t.translatedText,
            created_at=t.createdAt,
        )
        for t in translations
    ]
