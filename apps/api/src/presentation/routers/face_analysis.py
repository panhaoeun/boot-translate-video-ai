"""Face Analysis router — detect faces, track, predict age/gender/emotion."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from prisma import Prisma
from pydantic import BaseModel, Field

from src.application.face_analysis.service import FaceAnalysisService
from src.core.config import get_settings
from src.core.deps import CurrentUser, get_db
from src.presentation.response.schemas import APIResponse, fail, ok

router = APIRouter(prefix="/videos/{video_id}/face-analysis", tags=["Face Analysis"])


class FaceAnalysisRequest(BaseModel):
    video_path: str = Field(default="", description="Storage path to the video file")
    project_id: str = Field(default="", description="Project ID for persistence")
    frame_sample_rate: float = Field(default=0.5, ge=0.1, le=10.0, description="Frames per second to sample")


class FaceTrackResponse(BaseModel):
    track_id: str
    face_id: str
    dominant_gender: str | None = None
    dominant_age_group: str | None = None
    dominant_emotion: str | None = None
    appearance_start_sec: float | None = None
    appearance_end_sec: float | None = None


class FaceAnalysisData(BaseModel):
    total_faces: int
    total_tracks: int
    tracks: list[FaceTrackResponse]
    duration_analyzed_sec: float


@router.post("", response_model=APIResponse[FaceAnalysisData])
async def analyze_video_faces(
    video_id: str,
    data: FaceAnalysisRequest,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> APIResponse[FaceAnalysisData]:
    settings = get_settings()
    service = FaceAnalysisService(db=db, adapter_type=settings.face_analysis_adapter)

    video_path = data.video_path
    if not video_path:
        asset = await db.asset.find_first(
            where={"videoId": video_id, "type": "ORIGINAL"},
            order={"createdAt": "desc"},
        )
        if not asset or not asset.key:
            raise HTTPException(status_code=400, detail="No video asset found")
        video_path = asset.key

    project_id = data.project_id or video_id
    result = await service.analyze_video(
        video_id=video_id,
        project_id=project_id,
        video_path=video_path,
        frame_sample_rate=data.frame_sample_rate,
    )

    tracks = [
        FaceTrackResponse(
            track_id=t.track_id,
            face_id=t.face_id,
            dominant_gender=t.dominant_gender.value if t.dominant_gender else None,
            dominant_age_group=t.dominant_age_group.value if t.dominant_age_group else None,
            dominant_emotion=t.dominant_emotion.value if t.dominant_emotion else None,
            appearance_start_sec=t.appearance_start_sec,
            appearance_end_sec=t.appearance_end_sec,
        )
        for t in result.tracks
    ]

    return ok(
        data=FaceAnalysisData(
            total_faces=result.total_faces,
            total_tracks=result.total_tracks,
            tracks=tracks,
            duration_analyzed_sec=result.duration_analyzed_sec,
        ),
        message=f"Face analysis complete: {result.total_tracks} track(s), {result.total_faces} detection(s)",
    )


@router.get("/tracks", response_model=APIResponse[list[FaceTrackResponse]])
async def get_face_tracks(
    video_id: str,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> APIResponse[list[FaceTrackResponse]]:
    service = FaceAnalysisService(db=db)
    records = await db.facetrack.find_many(
        where={"videoId": video_id},
        order={"createdAt": "asc"},
    )
    tracks = [
        FaceTrackResponse(
            track_id=r.trackId,
            face_id=r.faceId,
            dominant_gender=r.dominantGender,
            dominant_age_group=r.dominantAgeGroup,
            dominant_emotion=r.dominantEmotion,
            appearance_start_sec=r.appearanceStart,
            appearance_end_sec=r.appearanceEnd,
        )
        for r in records
    ]
    return ok(data=tracks, message=f"Found {len(tracks)} face track(s)")
