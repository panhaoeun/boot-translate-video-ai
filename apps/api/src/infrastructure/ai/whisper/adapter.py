"""Whisper ASR adapter."""

import asyncio
from dataclasses import dataclass
from typing import Protocol


@dataclass
class TranscriptSegment:
    start: float
    end: float
    text: str
    speaker: str | None = None


@dataclass
class TranscriptResult:
    text: str
    language: str
    segments: list[TranscriptSegment]


class WhisperPort(Protocol):
    async def transcribe(self, audio_data: bytes, language: str | None = None) -> TranscriptResult: ...


class WhisperStubAdapter:
    async def transcribe(self, audio_data: bytes, language: str | None = None) -> TranscriptResult:
        await asyncio.sleep(0.4)
        segments = [
            TranscriptSegment(0.0, 2.5, "Hello, welcome to VoxStudio AI.", "speaker_0"),
            TranscriptSegment(2.5, 5.0, "This is a demonstration transcript.", "speaker_0"),
            TranscriptSegment(5.0, 8.0, "Translation will process this text.", "speaker_0"),
        ]
        return TranscriptResult(
            text=" ".join(s.text for s in segments),
            language=language or "en",
            segments=segments,
        )


class WhisperLocalAdapter:
    """Uses faster-whisper when available."""

    async def transcribe(self, audio_data: bytes, language: str | None = None) -> TranscriptResult:
        raise NotImplementedError("Install faster-whisper for local ASR")


def get_whisper_adapter(adapter_type: str = "stub") -> WhisperPort:
    if adapter_type == "local":
        return WhisperLocalAdapter()
    return WhisperStubAdapter()
