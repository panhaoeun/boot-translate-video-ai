"""Translation domain models."""

from dataclasses import dataclass


@dataclass
class TranslationSegment:
    index: int
    text: str
    source_lang: str
    target_lang: str
    confidence: float | None = None


@dataclass
class TranslationResult:
    text: str
    source_lang: str
    target_lang: str
    segments: list[TranslationSegment]
    confidence: float | None = None
    processing_time_ms: float = 0.0
