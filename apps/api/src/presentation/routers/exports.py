"""Export / render API for dubbed videos and subtitle packs."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends
from prisma import Json, Prisma
from pydantic import BaseModel, Field

from src.core.deps import CurrentUser, get_db
from src.core.exceptions import NotFoundError
from src.infrastructure.ai.subtitle.generator import (
    SubtitleSegment,
    segments_to_ass,
    segments_to_srt,
    segments_to_vtt,
)
from src.infrastructure.jobs import create_job
from src.infrastructure.redis_client import enqueue_bull_job
from src.infrastructure.storage import get_storage

router = APIRouter(prefix="/exports", tags=["Exports"])


class ExportOptions(BaseModel):
    preserve_bgm: bool = True
    preserve_ambient: bool = True
    replace_dialogue_only: bool = True
    normalize_loudness: bool = True
    remove_clipping: bool = True
    lip_sync: bool = False
    resolution: str = "1080p"
    video_codec: str = "h264"
    container: str = "mp4"


class CreateExportRequest(BaseModel):
    project_id: str
    video_id: str
    translation_id: str | None = None
    formats: list[str] = Field(default_factory=lambda: ["mp4", "srt"])
    options: ExportOptions = Field(default_factory=ExportOptions)


@router.post("", status_code=201)
async def create_export(
    data: CreateExportRequest,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> dict:
    project = await db.project.find_unique(where={"id": data.project_id})
    if not project:
        raise NotFoundError("Project")
    video = await db.video.find_unique(where={"id": data.video_id})
    if not video or video.projectId != data.project_id:
        raise NotFoundError("Video")

    formats = [f.lower() for f in data.formats]
    primary = "mp4" if "mp4" in formats else formats[0]
    export = await db.export.create(
        data={
            "project": {"connect": {"id": data.project_id}},
            "videoId": data.video_id,
            "format": primary,
            "status": "QUEUED",
            "progress": 0,
            "metadata": Json(
                {
                    "formats": formats,
                    "translationId": data.translation_id,
                    "options": data.options.model_dump(),
                }
            ),
        }
    )

    results: dict[str, Any] = {"export_id": export.id, "downloads": {}}

    # Subtitle formats can be produced immediately from dialogue segments.
    translation_id = data.translation_id
    if not translation_id:
        latest_t = await db.translation.find_first(
            where={"videoId": data.video_id},
            order={"createdAt": "desc"},
        )
        translation_id = latest_t.id if latest_t else None

    if translation_id and any(f in formats for f in ("srt", "vtt", "ass")):
        segments = await db.dialoguesegment.find_many(
            where={"translationId": translation_id},
            order={"startMs": "asc"},
        )
        cues = [
            SubtitleSegment(
                index=i + 1,
                start=s.startMs / 1000.0,
                end=s.endMs / 1000.0,
                text=s.translatedText or s.originalText,
            )
            for i, s in enumerate(segments)
        ]
        storage = get_storage()
        for fmt, generator in (
            ("srt", segments_to_srt),
            ("vtt", segments_to_vtt),
            ("ass", segments_to_ass),
        ):
            if fmt not in formats:
                continue
            content = generator(cues)
            key = storage.compose_key("exports", export.id, f"subtitles.{fmt}")
            uploaded = storage.upload_bytes(key, content.encode("utf-8"), f"text/{fmt}")
            results["downloads"][fmt] = uploaded.get("secure_url") or storage.generate_download_url(
                key, f"text/{fmt}"
            )

    # Video / audio export via worker
    if any(f in formats for f in ("mp4", "mov", "webm", "wav", "mp3", "aac")):
        job_input = {
            "exportId": export.id,
            "translationId": translation_id,
            "formats": formats,
            "normalizeLoudness": data.options.normalize_loudness,
            "preserveBgm": data.options.preserve_bgm,
            "lipSync": data.options.lip_sync,
            "skipChain": True,
        }
        job = await create_job(
            db,
            project_id=data.project_id,
            video_id=data.video_id,
            job_type="EXPORT",
            input_data=job_input,
        )
        await enqueue_bull_job(
            "export",
            {
                "jobId": job.id,
                "projectId": data.project_id,
                "videoId": data.video_id,
                "userId": user.id,
                "type": "EXPORT",
                "input": job_input,
            },
        )
        results["job_id"] = job.id
    else:
        await db.export.update(
            where={"id": export.id},
            data={"status": "COMPLETED", "progress": 100, "metadata": Json(results)},
        )

    return results


@router.get("/{export_id}")
async def get_export(
    export_id: str,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> dict:
    export = await db.export.find_unique(where={"id": export_id})
    if not export:
        raise NotFoundError("Export")

    download_url = None
    if export.assetKey:
        storage = get_storage()
        download_url = storage.generate_download_url(export.assetKey, "video/mp4")

    return {
        "id": export.id,
        "project_id": export.projectId,
        "video_id": export.videoId,
        "format": export.format,
        "status": export.status,
        "progress": export.progress,
        "asset_key": export.assetKey,
        "download_url": download_url,
        "metadata": export.metadata,
        "error": export.error,
        "created_at": export.createdAt,
    }


@router.get("")
async def list_exports(
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
    project_id: str | None = None,
) -> list[dict]:
    where: dict[str, Any] = {}
    if project_id:
        where["projectId"] = project_id
    rows = await db.export.find_many(where=where, order={"createdAt": "desc"}, take=50)
    return [
        {
            "id": e.id,
            "project_id": e.projectId,
            "video_id": e.videoId,
            "format": e.format,
            "status": e.status,
            "progress": e.progress,
            "asset_key": e.assetKey,
            "created_at": e.createdAt,
        }
        for e in rows
    ]
