"""Voice library routes."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, UploadFile
from prisma import Prisma
from pydantic import BaseModel, Field

from src.core.config import get_settings
from src.core.deps import CurrentUser, get_db
from src.core.exceptions import NotFoundError
from src.infrastructure.ai.voxcpm.adapter import VoxCPMOnnxAdapter, get_voxcpm_adapter
from src.infrastructure.storage import get_storage

router = APIRouter(prefix="/voices", tags=["Voices"])


class VoiceResponse(BaseModel):
    id: str
    name: str
    description: str | None
    type: str
    prompt: str | None
    language: str | None
    is_public: bool
    metadata: Any | None = None


class CreateVoiceRequest(BaseModel):
    name: str = Field(min_length=1)
    description: str | None = None
    type: str = "PRESET"


class VoiceDesignRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=500)


class TTSPreviewRequest(BaseModel):
    text: str = Field(min_length=1, max_length=1000)
    lang: str = "en"
    emotion: str | None = Field(default=None, max_length=64)


@router.get("", response_model=list[VoiceResponse])
async def list_voices(
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> list[VoiceResponse]:
    voices = await db.voice.find_many(order={"createdAt": "desc"})
    return [_voice_response(v) for v in voices]


@router.get("/{voice_id}", response_model=VoiceResponse)
async def get_voice(
    voice_id: str,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> VoiceResponse:
    voice = await db.voice.find_unique(where={"id": voice_id})
    if not voice:
        raise NotFoundError("Voice")
    return _voice_response(voice)


@router.post("", response_model=VoiceResponse, status_code=201)
async def create_voice(
    data: CreateVoiceRequest,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> VoiceResponse:
    voice = await db.voice.create(
        data={
            "name": data.name,
            "description": data.description,
            "type": data.type,
        }
    )
    return _voice_response(voice)


@router.post("/design", response_model=VoiceResponse, status_code=201)
async def design_voice(
    data: VoiceDesignRequest,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> VoiceResponse:
    settings = get_settings()
    adapter = get_voxcpm_adapter(settings.voxcpm_adapter)
    profile = await adapter.voice_design(data.prompt)

    voice = await db.voice.create(
        data={
            "name": profile.name,
            "description": profile.description,
            "type": "DESIGNED",
            "prompt": data.prompt,
        }
    )
    return _voice_response(voice)


@router.post("/clone", response_model=VoiceResponse, status_code=201)
async def clone_voice(
    name: str,
    file: UploadFile,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> VoiceResponse:
    settings = get_settings()
    adapter = get_voxcpm_adapter(settings.voxcpm_adapter)
    sample = await file.read()
    profile = await adapter.clone_voice(sample, name)

    if isinstance(adapter, VoxCPMOnnxAdapter):
        adapter.cache_reference(profile.id, sample)

    storage = get_storage()
    key = storage.compose_key("voices", profile.id, "sample.wav")
    storage.upload_bytes(key, sample, file.content_type or "audio/wav")

    voice = await db.voice.create(
        data={
            "id": profile.id,
            "name": profile.name,
            "description": profile.description,
            "type": "CLONED",
            "sampleKey": key,
        }
    )
    return _voice_response(voice)


@router.post("/{voice_id}/preview")
async def preview_tts(
    voice_id: str,
    data: TTSPreviewRequest,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> dict:
    voice = await db.voice.find_unique(where={"id": voice_id})
    if not voice:
        raise NotFoundError("Voice")

    settings = get_settings()
    adapter = get_voxcpm_adapter(settings.voxcpm_adapter)

    reference_audio: bytes | None = None
    reference_text = voice.prompt or voice.name
    if voice.sampleKey:
        storage = get_storage()
        reference_audio = storage.download_bytes(voice.sampleKey)

    meta = voice.metadata if isinstance(voice.metadata, dict) else {}
    persona = str(meta.get("persona") or "").strip().lower()
    emotion = data.emotion or (str(meta.get("emotion")).strip() if meta.get("emotion") else None)
    # Prefer seeded natural-language Voice Design prompt (OpenBMB VoxCPM2).
    voice_prompt = (voice.prompt or voice.description or "").strip() or None
    # Map persona → adapter voice_id aliases used by ai-voxcpm PERSONA_PROMPTS.
    design_voice_id = f"emotional-{persona}" if persona in {"girl", "boy", "children"} else (
        persona or voice_id
    )

    result = await adapter.text_to_speech(
        data.text,
        design_voice_id,
        data.lang,
        reference_audio=reference_audio,
        reference_text=reference_text,
        emotion=emotion,
        voice_prompt=voice_prompt,
    )

    storage = get_storage()
    key = storage.compose_key("voices", voice_id, "preview.wav")
    uploaded = storage.upload_bytes(key, result.data, result.mime_type)
    url = uploaded.get("secure_url") or storage.generate_download_url(key, result.mime_type)

    status = await adapter.get_status()
    return {
        "download_url": url,
        "duration": result.duration,
        "adapter": status.get("adapter", settings.voxcpm_adapter),
        "message": status.get("message"),
    }


def _voice_response(voice: Any) -> VoiceResponse:
    return VoiceResponse(
        id=voice.id,
        name=voice.name,
        description=voice.description,
        type=voice.type,
        prompt=voice.prompt,
        language=voice.language,
        is_public=voice.isPublic,
        metadata=voice.metadata,
    )
