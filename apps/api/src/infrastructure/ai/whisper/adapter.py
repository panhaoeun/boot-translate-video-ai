"""Whisper ASR adapter — faster-whisper (large-v3) or OpenAI API."""

import os
import tempfile
from dataclasses import dataclass
from typing import Protocol

import httpx


@dataclass
class TranscriptSegment:
    start: float
    end: float
    text: str
    speaker: str | None = None
    confidence: float | None = None


@dataclass
class TranscriptResult:
    text: str
    language: str
    segments: list[TranscriptSegment]


class WhisperPort(Protocol):
    async def transcribe(self, audio_data: bytes, language: str | None = None) -> TranscriptResult: ...


class WhisperFasterAdapter:
    def __init__(self, model_size: str = "large-v3", device: str = "auto"):
        self.model_size = model_size
        self.device = device
        self._model = None

    def _lazy_init(self):
        if self._model is not None:
            return
        from faster_whisper import WhisperModel

        device = self.device
        if device == "auto":
            import torch
            device = "cuda" if torch.cuda.is_available() else "cpu"

        compute_type = "float16" if device == "cuda" else "int8"
        self._model = WhisperModel(self.model_size, device=device, compute_type=compute_type)

    async def transcribe(self, audio_data: bytes, language: str | None = None) -> TranscriptResult:
        import asyncio

        self._lazy_init()
        with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
            tmp.write(audio_data)
            tmp_path = tmp.name
        try:
            segments_gen, info = await asyncio.get_event_loop().run_in_executor(
                None,
                lambda: self._model.transcribe(
                    tmp_path,
                    language=language,
                    beam_size=5,
                    word_timestamps=True,
                    vad_filter=True,
                ),
            )
            segments_list = list(segments_gen)
            transcript_segments = [
                TranscriptSegment(
                    start=seg.start,
                    end=seg.end,
                    text=seg.text.strip(),
                    speaker=None,
                    confidence=seg.avg_logprob if hasattr(seg, "avg_logprob") else None,
                )
                for seg in segments_list
            ]
            full_text = " ".join(s.text for s in transcript_segments)
            detected_language = info.language if info else (language or "en")
            return TranscriptResult(text=full_text, language=detected_language, segments=transcript_segments)
        finally:
            os.unlink(tmp_path)


class WhisperOpenAIAdapter:
    def __init__(self, api_key: str | None = None, base_url: str | None = None):
        self.api_key = api_key or os.environ.get("OPENAI_API_KEY", "")
        if not self.api_key:
            raise ValueError("OPENAI_API_KEY required for WhisperOpenAIAdapter")
        self.base_url = base_url or "https://api.openai.com"

    async def transcribe(self, audio_data: bytes, language: str | None = None) -> TranscriptResult:
        headers = {"Authorization": f"Bearer {self.api_key}"}
        files = {"file": ("audio.wav", audio_data, "audio/wav")}
        data = {"model": "whisper-1", "response_format": "verbose_json"}
        if language:
            data["language"] = language

        async with httpx.AsyncClient() as client:
            resp = await client.post(
                f"{self.base_url}/v1/audio/transcriptions",
                headers=headers,
                files=files,
                data=data,
            )
            resp.raise_for_status()
            result = resp.json()

        segments = [
            TranscriptSegment(
                start=seg.get("start", 0),
                end=seg.get("end", 0),
                text=seg.get("text", "").strip(),
                speaker=None,
                confidence=seg.get("confidence"),
            )
            for seg in result.get("segments", [])
        ]
        return TranscriptResult(
            text=result.get("text", ""),
            language=result.get("language", language or "en"),
            segments=segments,
        )


def get_whisper_adapter(adapter_type: str = "faster-whisper") -> WhisperPort:
    if adapter_type == "openai":
        return WhisperOpenAIAdapter()
    return WhisperFasterAdapter()
