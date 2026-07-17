"""Video routes."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends
from prisma import Prisma
from pydantic import BaseModel

from src.core.deps import CurrentUser, get_db
from src.core.exceptions import NotFoundError

router = APIRouter(tags=["Videos"])


class AssetResponse(BaseModel):
    id: str
    type: str
    key: str
    mime_type: str
    file_size: int | None
    download_url: str | None = None


class JobResponse(BaseModel):
    id: str
    type: str
    status: str
    progress: int
    error: str | None
    created_at: Any


class VideoResponse(BaseModel):
    id: str
    project_id: str
    title: str
    status: str
    duration: float | None
    width: int | None
    height: int | None
    codec: str | None
    source_url: str | None
    source_platform: str | None
    metadata: Any
    assets: list[AssetResponse] = []
    jobs: list[JobResponse] = []


@router.get("/projects/{project_id}/videos", response_model=list[VideoResponse])
async def list_videos(
    project_id: str,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> list[VideoResponse]:
    videos = await db.video.find_many(
        where={"projectId": project_id},
        order={"createdAt": "desc"},
    )
    return [_video_to_response(v) for v in videos]


@router.get("/videos/{video_id}", response_model=VideoResponse)
async def get_video(
    video_id: str,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> VideoResponse:
    video = await db.video.find_unique(
        where={"id": video_id},
        include={"assets": True, "jobs": {"orderBy": {"createdAt": "desc"}}},
    )
    if not video:
        raise NotFoundError("Video")

    from src.infrastructure.storage import get_storage

    storage = get_storage()
    assets = []
    for a in video.assets or []:
        url = storage.generate_download_url(a.key) if a.key else None
        assets.append(
            AssetResponse(
                id=a.id,
                type=a.type,
                key=a.key,
                mime_type=a.mimeType,
                file_size=int(a.fileSize) if a.fileSize else None,
                download_url=url,
            )
        )

    jobs = [
        JobResponse(
            id=j.id,
            type=j.type,
            status=j.status,
            progress=j.progress,
            error=j.error,
            created_at=j.createdAt,
        )
        for j in (video.jobs or [])
    ]

    resp = _video_to_response(video)
    resp.assets = assets
    resp.jobs = jobs
    return resp


def _video_to_response(video: Any) -> VideoResponse:
    return VideoResponse(
        id=video.id,
        project_id=video.projectId,
        title=video.title,
        status=video.status,
        duration=video.duration,
        width=video.width,
        height=video.height,
        codec=video.codec,
        source_url=video.sourceUrl,
        source_platform=video.sourcePlatform,
        metadata=video.metadata,
    )
