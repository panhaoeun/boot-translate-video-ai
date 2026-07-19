"""Speech recognition service."""

from dataclasses import dataclass

from src.domain.speech import TranscriptionResult, TranscriptSegment
from src.infrastructure.ai.whisper.adapter import WhisperPort, get_whisper_adapter


@dataclass
class WhisperService:
    adapter_type: str = "local"

    def __post_init__(self) -> None:
        self._adapter: WhisperPort | None = None

    @property
    def adapter(self) -> WhisperPort:
        if self._adapter is None:
            self._adapter = get_whisper_adapter(self.adapter_type)
        return self._adapter

    async def transcribe(self, audio_data: bytes, language: str | None = None) -> TranscriptionResult:
        result = await self.adapter.transcribe(audio_data, language)
        return TranscriptionResult(
            text=result.text,
            language=result.language,
            segments=[
                TranscriptSegment(
                    start_sec=s.start,
                    end_sec=s.end,
                    text=s.text,
                    speaker=s.speaker,
                    confidence=s.confidence,
                )
                for s in result.segments
            ],
        )
