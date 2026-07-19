"""Chunked upload routes."""

import math
import re
from datetime import UTC, datetime, timedelta
from typing import Annotated, Any
from urllib.parse import parse_qs, unquote, urlparse, urlunparse

from fastapi import APIRouter, Depends, UploadFile
from prisma import Prisma
from pydantic import BaseModel, Field, field_validator

from src.core.deps import CurrentUser, get_db
from src.core.exceptions import AppError, NotFoundError
from src.infrastructure.jobs import create_job
from src.infrastructure.redis_client import enqueue_bull_job, publish_job_event
from src.infrastructure.storage import get_storage

router = APIRouter(tags=["Upload"])

CHUNK_SIZE = 5 * 1024 * 1024  # 5MB

YOUTUBE_HOSTS = {"youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be", "www.youtu.be"}
TRACKING_QUERY_KEYS = {"si", "feature", "pp", "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"}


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

    @field_validator("url")
    @classmethod
    def validate_http_url(cls, value: str) -> str:
        parsed = urlparse(value.strip())
        if parsed.scheme not in {"http", "https"} or not parsed.netloc:
            raise ValueError("URL must start with http:// or https://")
        return value.strip()


class ImportUrlResponse(BaseModel):
    video_id: str
    job_id: str
    status: str
    platform: str
    title: str
    source_url: str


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

    source_url = _normalize_import_url(data.url)
    platform = _detect_platform(source_url)
    title = (data.title or "").strip() or _title_from_url(source_url)
    video = await db.video.create(
        data={
            "projectId": project_id,
            "title": title,
            "status": "PROCESSING",
            "sourceUrl": source_url,
            "sourcePlatform": platform,
        }
    )

    job_input = {"url": source_url, "platform": platform, "title": title}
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

    return ImportUrlResponse(
        video_id=video.id,
        job_id=job.id,
        status="queued",
        platform=platform,
        title=title,
        source_url=source_url,
    )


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


def _normalize_import_url(url: str) -> str:
    """Canonicalize share links (youtu.be, tracking params) for reliable downloads."""
    parsed = urlparse(url.strip())
    host = (parsed.hostname or "").lower()

    if host in YOUTUBE_HOSTS:
        video_id = _youtube_video_id(parsed)
        if video_id:
            return f"https://www.youtube.com/watch?v={video_id}"

    query = parse_qs(parsed.query, keep_blank_values=False)
    cleaned = {k: v for k, v in query.items() if k.lower() not in TRACKING_QUERY_KEYS}
    flat = "&".join(f"{k}={v[0]}" for k, v in cleaned.items() if v)
    return urlunparse((parsed.scheme, parsed.netloc, parsed.path, "", flat, ""))


def _youtube_video_id(parsed) -> str | None:
    host = (parsed.hostname or "").lower()
    path = parsed.path or ""
    query = parse_qs(parsed.query)

    if host in {"youtu.be", "www.youtu.be"}:
        candidate = path.strip("/").split("/")[0]
        return candidate if _is_youtube_id(candidate) else None

    if "v" in query and query["v"] and _is_youtube_id(query["v"][0]):
        return query["v"][0]

    shorts = re.match(r"^/(?:shorts|embed|live)/([A-Za-z0-9_-]{6,})", path)
    if shorts:
        return shorts.group(1)
    return None


def _is_youtube_id(value: str) -> bool:
    return bool(re.fullmatch(r"[A-Za-z0-9_-]{6,}", value or ""))


def _detect_platform(url: str) -> str:
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    path = (parsed.path or "").lower()
    full = url.lower()

    if host in YOUTUBE_HOSTS or "youtube.com" in host:
        return "youtube"
    if "tiktok.com" in host:
        return "tiktok"
    if "facebook.com" in host or "fb.watch" in host:
        return "facebook"
    if "instagram.com" in host:
        return "instagram"
    if "vimeo.com" in host:
        return "vimeo"
    if "twitch.tv" in host:
        return "twitch"
    if host in {"x.com", "www.x.com", "twitter.com", "www.twitter.com"}:
        return "x"
    if path.endswith((".mp4", ".webm", ".mov")) or full.split("?", 1)[0].endswith((".mp4", ".webm", ".mov")):
        return "direct"
    if ".m3u8" in full:
        return "hls"
    return "unknown"


def _title_from_url(url: str) -> str:
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()

    if host in YOUTUBE_HOSTS or "youtube.com" in host:
        video_id = _youtube_video_id(parsed)
        if video_id:
            return f"YouTube {video_id}"

    name = unquote((parsed.path or "").rsplit("/", 1)[-1]) or "Imported Video"
    return name.rsplit(".", 1)[0] or "Imported Video"
