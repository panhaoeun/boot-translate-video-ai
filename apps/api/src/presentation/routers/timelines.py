"""Timeline editor routes."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends
from prisma import Prisma
from pydantic import BaseModel, Field

from src.core.deps import CurrentUser, get_db
from src.core.exceptions import NotFoundError
from src.infrastructure.timelines import create_timeline_version

router = APIRouter(tags=["Timeline"])

DEFAULT_TIMELINE: dict[str, Any] = {
    "duration": 0,
    "tracks": [
        {"id": "video-1", "type": "video", "clips": []},
        {"id": "audio-1", "type": "audio", "clips": []},
        {"id": "subtitle-1", "type": "subtitle", "clips": []},
    ],
    "playhead": 0,
}


class TimelineResponse(BaseModel):
    id: str
    project_id: str
    version: int
    data: Any


class SaveTimelineRequest(BaseModel):
    data: dict[str, Any] = Field(...)
    version: int | None = None


async def _require_project(db: Prisma, project_id: str) -> None:
    project = await db.project.find_unique(where={"id": project_id})
    if not project:
        raise NotFoundError("Project")


@router.get("/projects/{project_id}/timeline", response_model=TimelineResponse, name="get_timeline")
@router.get("/projects/{project_id}/timelines/latest", response_model=TimelineResponse, include_in_schema=False)
async def get_timeline(
    project_id: str,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> TimelineResponse:
    await _require_project(db, project_id)

    timeline = await db.timeline.find_first(
        where={"projectId": project_id},
        order={"version": "desc"},
    )
    if not timeline:
        timeline = await create_timeline_version(
            db,
            project_id=project_id,
            payload=DEFAULT_TIMELINE,
            version=1,
        )
    return TimelineResponse(
        id=timeline.id,
        project_id=timeline.projectId,
        version=timeline.version,
        data=timeline.data,
    )


@router.put("/projects/{project_id}/timeline", response_model=TimelineResponse)
async def save_timeline(
    project_id: str,
    body: SaveTimelineRequest,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> TimelineResponse:
    await _require_project(db, project_id)

    latest = await db.timeline.find_first(
        where={"projectId": project_id},
        order={"version": "desc"},
    )
    next_version = (latest.version + 1) if latest else 1

    timeline = await create_timeline_version(
        db,
        project_id=project_id,
        payload=body.data,
        version=next_version,
    )
    return TimelineResponse(
        id=timeline.id,
        project_id=timeline.projectId,
        version=timeline.version,
        data=timeline.data,
    )


@router.get("/projects/{project_id}/timeline/versions", response_model=list[TimelineResponse])
async def list_timeline_versions(
    project_id: str,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> list[TimelineResponse]:
    await _require_project(db, project_id)

    timelines = await db.timeline.find_many(
        where={"projectId": project_id},
        order={"version": "desc"},
        take=20,
    )
    return [
        TimelineResponse(id=t.id, project_id=t.projectId, version=t.version, data=t.data)
        for t in timelines
    ]
