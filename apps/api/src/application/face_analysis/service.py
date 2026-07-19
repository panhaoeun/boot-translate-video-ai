"""Face analysis service — coordinates detection, tracking, and persistence."""

from dataclasses import dataclass

from prisma import Prisma

from src.domain.face_analysis import FaceAnalysisResult, FaceTrack
from src.infrastructure.ai.face.adapter import FaceAnalysisPort, get_face_adapter


@dataclass
class FaceAnalysisService:
    db: Prisma
    adapter_type: str = "mediapipe"

    def __post_init__(self) -> None:
        self._adapter: FaceAnalysisPort | None = None

    @property
    def adapter(self) -> FaceAnalysisPort:
        if self._adapter is None:
            self._adapter = get_face_adapter(self.adapter_type)
        return self._adapter

    async def analyze_video(
        self,
        video_id: str,
        project_id: str,
        video_path: str = "",
        frame_sample_rate: float = 0.5,
    ) -> FaceAnalysisResult:
        result = await self.adapter.analyze_video(video_path, frame_sample_rate)
        for track in result.tracks:
            await self.db.facetrack.upsert(
                where={
                    "id": f"{video_id}_{track.track_id}",
                },
                data={
                    "create": {
                        "id": f"{video_id}_{track.track_id}",
                        "videoId": video_id,
                        "projectId": project_id,
                        "trackId": track.track_id,
                        "faceId": track.face_id,
                        "dominantGender": track.dominant_gender.value if track.dominant_gender else None,
                        "dominantAgeGroup": track.dominant_age_group.value if track.dominant_age_group else None,
                        "dominantEmotion": track.dominant_emotion.value if track.dominant_emotion else None,
                        "appearanceStart": track.appearance_start_sec,
                        "appearanceEnd": track.appearance_end_sec,
                        "confidence": 0.85,
                    },
                    "update": {
                        "dominantGender": track.dominant_gender.value if track.dominant_gender else None,
                        "dominantAgeGroup": track.dominant_age_group.value if track.dominant_age_group else None,
                        "dominantEmotion": track.dominant_emotion.value if track.dominant_emotion else None,
                        "appearanceStart": track.appearance_start_sec,
                        "appearanceEnd": track.appearance_end_sec,
                    },
                },
            )
        return result

    async def get_tracks(self, video_id: str) -> list[FaceTrack]:
        records = await self.db.facetrack.find_many(
            where={"videoId": video_id},
            order={"createdAt": "asc"},
        )
        return [
            FaceTrack(
                track_id=r.trackId,
                face_id=r.faceId,
                dominant_gender=None,
                dominant_age_group=None,
                dominant_emotion=None,
                appearance_start_sec=r.appearanceStart or 0.0,
                appearance_end_sec=r.appearanceEnd or 0.0,
            )
            for r in records
        ]
