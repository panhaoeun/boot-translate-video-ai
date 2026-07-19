"""Speech recognition domain models."""

from dataclasses import dataclass


@dataclass
class TranscriptSegment:
    start_sec: float
    end_sec: float
    text: str
    speaker: str | None = None
    confidence: float | None = None


@dataclass
class TranscriptionResult:
    text: str
    language: str
    segments: list[TranscriptSegment]
    processing_time_ms: float = 0.0
