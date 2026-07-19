"""Face analysis domain models."""

from dataclasses import dataclass, field
from enum import Enum


class Gender(str, Enum):
    MALE = "Male"
    FEMALE = "Female"


class AgeGroup(str, Enum):
    CHILD = "Child"
    TEEN = "Teen"
    YOUNG_ADULT = "Young Adult"
    ADULT = "Adult"
    SENIOR = "Senior"


class Emotion(str, Enum):
    HAPPY = "Happy"
    NEUTRAL = "Neutral"
    SAD = "Sad"
    ANGRY = "Angry"
    FEAR = "Fear"
    SURPRISE = "Surprise"
    DISGUST = "Disgust"
    TIRED = "Tired"
    LAUGHING = "Laughing"
    CRYING = "Crying"
    EXCITED = "Excited"


@dataclass
class BoundingBox:
    x: float
    y: float
    width: float
    height: float
    confidence: float


@dataclass
class FaceDetection:
    face_id: str
    timestamp_sec: float
    bbox: BoundingBox
    confidence: float
    gender: Gender | None = None
    gender_confidence: float | None = None
    age_group: AgeGroup | None = None
    age_confidence: float | None = None
    emotion: Emotion | None = None
    emotion_confidence: float | None = None
    landmarks: list[tuple[float, float]] | None = None


@dataclass
class FaceTrack:
    track_id: str
    face_id: str
    detections: list[FaceDetection] = field(default_factory=list)
    dominant_gender: Gender | None = None
    dominant_age_group: AgeGroup | None = None
    dominant_emotion: Emotion | None = None
    appearance_start_sec: float | None = None
    appearance_end_sec: float | None = None


@dataclass
class FaceAnalysisResult:
    total_faces: int
    total_tracks: int
    tracks: list[FaceTrack]
    detections: list[FaceDetection]
    duration_analyzed_sec: float
    processing_time_ms: float = 0.0
