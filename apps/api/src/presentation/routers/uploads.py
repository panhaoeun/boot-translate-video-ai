"""Chunked upload routes."""

import math
from datetime import UTC, datetime, timedelta
from typing import Annotated, Any

from fastapi import APIRouter, Depends, UploadFile
from prisma import Prisma
from pydantic import BaseModel, Field

from src.core.deps import CurrentUser, get_db
from src.core.exceptions import AppError, NotFoundError
from src.infrastructure.jobs import create_job
from src.infrastructure.redis_client import enqueue_bull_job, publish_job_event
from src.infrastructure.storage import get_storage

router = APIRouter(tags=["Upload"])

CHUNK_SIZE = 5 * 1024 * 1024  # 5MB


class InitUploadRequest(BaseModel):
    file_name: str = Field(min_length=1)
    file_size: int = Field(gt=0)
    mime_type: str = "video/mp4"


class InitUploadResponse(BaseModel):
    upload_id: str
    video_id: str
    chunk_size: int
    total_chunks: int
    storage_key: str


class ChunkUploadResponse(BaseModel):
    upload_id: str
    uploaded_chunks: list[int]
    complete: bool


class ImportUrlRequest(BaseModel):
    url: str = Field(min_length=1)
    title: str | None = None


class ImportUrlResponse(BaseModel):
    video_id: str
    job_id: str
    status: str


@router.post("/projects/{project_id}/uploads/init", response_model=InitUploadResponse)
async def init_upload(
    project_id: str,
    data: InitUploadRequest,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> InitUploadResponse:
    project = await db.project.find_unique(where={"id": project_id})
    if not project:
        raise NotFoundError("Project")

    storage = get_storage()
    storage_key = storage.compose_key("projects", project_id, "originals", data.file_name)
    total_chunks = math.ceil(data.file_size / CHUNK_SIZE)

    video = await db.video.create(
        data={
            "projectId": project_id,
            "title": data.file_name,
            "status": "UPLOADING",
            "fileSize": data.file_size,
        }
    )

    session = await db.uploadsession.create(
        data={
            "projectId": project_id,
            "videoId": video.id,
            "fileName": data.file_name,
            "fileSize": data.file_size,
            "mimeType": data.mime_type,
            "chunkSize": CHUNK_SIZE,
            "totalChunks": total_chunks,
            "uploadedChunks": [],
            "storageKey": storage_key,
            "expiresAt": datetime.now(UTC) + timedelta(hours=24),
        }
    )

    return InitUploadResponse(
        upload_id=session.id,
        video_id=video.id,
        chunk_size=CHUNK_SIZE,
        total_chunks=total_chunks,
        storage_key=storage_key,
    )


@router.put("/uploads/{upload_id}/chunks/{chunk_index}", response_model=ChunkUploadResponse)
async def upload_chunk(
    upload_id: str,
    chunk_index: int,
    file: UploadFile,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> ChunkUploadResponse:
    session = await db.uploadsession.find_unique(where={"id": upload_id})
    if not session:
        raise NotFoundError("Upload session")

    storage = get_storage()
    chunk_key = f"{session.storageKey}.part.{chunk_index}"
    content = await file.read()
    storage.upload_bytes(chunk_key, content, session.mimeType)

    uploaded = list(session.uploadedChunks)
    if chunk_index not in uploaded:
        uploaded.append(chunk_index)
        uploaded.sort()

    await db.uploadsession.update(
        where={"id": upload_id},
        data={"uploadedChunks": uploaded},
    )

    complete = len(uploaded) >= session.totalChunks
    if complete:
        await _finalize_upload(db, session, storage)

    return ChunkUploadResponse(
        upload_id=upload_id,
        uploaded_chunks=uploaded,
        complete=complete,
    )


@router.post("/projects/{project_id}/import", response_model=ImportUrlResponse)
async def import_url(
    project_id: str,
    data: ImportUrlRequest,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> ImportUrlResponse:
    project = await db.project.find_unique(where={"id": project_id})
    if not project:
        raise NotFoundError("Project")

    platform = _detect_platform(data.url)
    title = data.title or _title_from_url(data.url)
    video = await db.video.create(
        data={
            "projectId": project_id,
            "title": title,
            "status": "PROCESSING",
            "sourceUrl": data.url,
            "sourcePlatform": platform,
        }
    )

    job_input = {"url": data.url, "platform": platform, "title": title}
    job = await create_job(
        db,
        project_id=project_id,
        video_id=video.id,
        job_type="DOWNLOAD",
        input_data=job_input,
    )

    try:
        await enqueue_bull_job("download", {
            "jobId": job.id,
            "projectId": project_id,
            "videoId": video.id,
            "userId": user.id,
            "type": "DOWNLOAD",
            "input": job_input,
        })
    except RuntimeError as exc:
        await db.job.update(
            where={"id": job.id},
            data={"status": "FAILED", "error": str(exc)},
        )
        await db.video.update(where={"id": video.id}, data={"status": "FAILED"})
        raise AppError(str(exc), 503) from exc

    await publish_job_event(project_id, {
        "type": "import_started",
        "videoId": video.id,
        "jobId": job.id,
        "platform": platform,
    })

    return ImportUrlResponse(video_id=video.id, job_id=job.id, status="queued")


async def _finalize_upload(db: Prisma, session: Any, storage: Any) -> None:
    """Merge chunks and enqueue processing jobs."""
    parts = []
    for i in range(session.totalChunks):
        chunk_key = f"{session.storageKey}.part.{i}"
        parts.append(storage.download_bytes(chunk_key))
        storage.delete_object(chunk_key)

    merged = b"".join(parts)
    storage.upload_bytes(session.storageKey, merged, session.mimeType)

    await db.asset.create(
        data={
            "videoId": session.videoId,
            "projectId": session.projectId,
            "type": "ORIGINAL",
            "key": session.storageKey,
            "bucket": storage.bucket,
            "mimeType": session.mimeType,
            "fileSize": len(merged),
        }
    )

    await db.video.update(
        where={"id": session.videoId},
        data={"status": "PROCESSING", "fileSize": len(merged)},
    )

    job_types = ["METADATA", "THUMBNAIL", "PROXY", "SPEECH_EXTRACT"]
    for job_type in job_types:
        job_input = {"storageKey": session.storageKey}
        job = await create_job(
            db,
            project_id=session.projectId,
            video_id=session.videoId,
            job_type=job_type,
            input_data=job_input,
        )
        queue_map = {
            "METADATA": "metadata",
            "THUMBNAIL": "thumbnail",
            "PROXY": "proxy",
            "SPEECH_EXTRACT": "speech-extract",
        }
        await enqueue_bull_job(queue_map[job_type], {
            "jobId": job.id,
            "projectId": session.projectId,
            "videoId": session.videoId,
            "type": job_type,
            "input": job_input,
        })

    await publish_job_event(session.projectId, {
        "type": "upload_complete",
        "videoId": session.videoId,
    })


def _detect_platform(url: str) -> str:
    url_lower = url.lower()
    platforms = {
        "youtube.com": "youtube",
        "youtu.be": "youtube",
        "tiktok.com": "tiktok",
        "facebook.com": "facebook",
        "instagram.com": "instagram",
        "vimeo.com": "vimeo",
        "twitch.tv": "twitch",
        "twitter.com": "x",
        "x.com": "x",
    }
    for pattern, name in platforms.items():
        if pattern in url_lower:
            return name
    if url_lower.endswith((".mp4", ".webm", ".mov")):
        return "direct"
    if ".m3u8" in url_lower:
        return "hls"
    return "unknown"


def _title_from_url(url: str) -> str:
    from urllib.parse import unquote, urlparse

    path = urlparse(url).path
    name = path.rsplit("/", 1)[-1] or "Imported Video"
    return unquote(name).rsplit(".", 1)[0] or "Imported Video"
