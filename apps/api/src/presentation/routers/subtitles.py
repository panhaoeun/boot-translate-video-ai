"""Subtitle routes."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends
from prisma import Prisma
from pydantic import BaseModel, Field

from src.core.deps import CurrentUser, get_db
from src.core.exceptions import NotFoundError
from src.infrastructure.ai.subtitle.generator import segments_to_ass, segments_to_srt, segments_to_vtt
from src.infrastructure.storage import get_storage

router = APIRouter(tags=["Subtitles"])


class SubtitleResponse(BaseModel):
    id: str
    video_id: str
    format: str
    content: str
    segments: Any
    style: Any


class UpdateSubtitleRequest(BaseModel):
    segments: list[dict]
    style: dict | None = None


class ExportSubtitleRequest(BaseModel):
    format: str = Field(pattern="^(SRT|VTT|ASS)$")


@router.get("/videos/{video_id}/subtitles", response_model=list[SubtitleResponse])
async def list_subtitles(
    video_id: str,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> list[SubtitleResponse]:
    subtitles = await db.subtitle.find_many(where={"videoId": video_id})
    return [
        SubtitleResponse(
            id=s.id,
            video_id=s.videoId,
            format=s.format,
            content=s.content,
            segments=s.segments,
            style=s.style,
        )
        for s in subtitles
    ]


@router.get("/subtitles/{subtitle_id}", response_model=SubtitleResponse)
async def get_subtitle(
    subtitle_id: str,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> SubtitleResponse:
    subtitle = await db.subtitle.find_unique(where={"id": subtitle_id})
    if not subtitle:
        raise NotFoundError("Subtitle")
    return SubtitleResponse(
        id=subtitle.id,
        video_id=subtitle.videoId,
        format=subtitle.format,
        content=subtitle.content,
        segments=subtitle.segments,
        style=subtitle.style,
    )


@router.patch("/subtitles/{subtitle_id}", response_model=SubtitleResponse)
async def update_subtitle(
    subtitle_id: str,
    data: UpdateSubtitleRequest,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> SubtitleResponse:
    from src.infrastructure.ai.subtitle.generator import SubtitleSegment

    subtitle = await db.subtitle.find_unique(where={"id": subtitle_id})
    if not subtitle:
        raise NotFoundError("Subtitle")

    segs = [
        SubtitleSegment(i + 1, s["start"], s["end"], s["text"])
        for i, s in enumerate(data.segments)
    ]
    content = segments_to_srt(segs)

    updated = await db.subtitle.update(
        where={"id": subtitle_id},
        data={
            "segments": data.segments,
            "content": content,
            "style": data.style,
        },
    )
    return SubtitleResponse(
        id=updated.id,
        video_id=updated.videoId,
        format=updated.format,
        content=updated.content,
        segments=updated.segments,
        style=updated.style,
    )


@router.post("/subtitles/{subtitle_id}/export")
async def export_subtitle(
    subtitle_id: str,
    data: ExportSubtitleRequest,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> dict:
    from src.infrastructure.ai.subtitle.generator import SubtitleSegment

    subtitle = await db.subtitle.find_unique(where={"id": subtitle_id})
    if not subtitle:
        raise NotFoundError("Subtitle")

    segments_data = subtitle.segments or []
    segs = [
        SubtitleSegment(i + 1, s["start"], s["end"], s["text"])
        for i, s in enumerate(segments_data)
    ]

    formatters = {"SRT": segments_to_srt, "VTT": segments_to_vtt, "ASS": segments_to_ass}
    content = formatters[data.format](segs)

    storage = get_storage()
    key = storage.compose_key("subtitles", subtitle_id, f"export.{data.format.lower()}")
    storage.upload_bytes(key, content.encode("utf-8"), "text/plain")

    url = storage.generate_download_url(key, "text/plain")
    return {"format": data.format, "download_url": url, "key": key}
