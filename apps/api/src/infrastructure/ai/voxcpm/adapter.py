"""VoxCPM adapter port and implementations."""

from __future__ import annotations

import asyncio
import logging
import struct
import wave
from dataclasses import dataclass
from io import BytesIO
from typing import Protocol
from uuid import uuid4

import httpx

from src.core.config import Settings, get_settings

logger = logging.getLogger(__name__)


@dataclass
class AudioResult:
    data: bytes
    mime_type: str
    duration: float
    sample_rate: int = 48000


@dataclass
class VoiceProfile:
    id: str
    name: str
    description: str | None = None


class VoxCPMPort(Protocol):
    async def text_to_speech(
        self,
        text: str,
        voice_id: str,
        lang: str,
        *,
        reference_audio: bytes | None = None,
        reference_text: str | None = None,
        emotion: str | None = None,
        voice_prompt: str | None = None,
    ) -> AudioResult: ...

    async def voice_transfer(
        self, text: str, reference_audio: bytes, lang: str, style: str | None = None
    ) -> AudioResult: ...

    async def clone_voice(self, sample: bytes, name: str) -> VoiceProfile: ...
    async def voice_design(self, prompt: str) -> VoiceProfile: ...
    async def get_status(self) -> dict: ...


class VoxCPMStubAdapter:
    """Deterministic stub for development and testing.

    Generates audible persona-colored tones so voice preview is not silent
    when real VoxCPM models are unavailable.
    """

    async def text_to_speech(
        self,
        text: str,
        voice_id: str,
        lang: str,
        *,
        reference_audio: bytes | None = None,
        reference_text: str | None = None,
        emotion: str | None = None,
        voice_prompt: str | None = None,
    ) -> AudioResult:
        await asyncio.sleep(0.2)
        clean = text
        resolved_emotion = emotion or "expressive"
        if text.startswith("(") and ")" in text[:40]:
            resolved_emotion = text[1 : text.index(")")].strip().lower() or resolved_emotion
            clean = text[text.index(")") + 1 :].strip() or text
        duration = max(1.2, min(8.0, len(clean) * 0.055))
        return AudioResult(
            data=_generate_persona_wav(clean, voice_id, resolved_emotion, duration),
            mime_type="audio/wav",
            duration=duration,
        )

    async def voice_transfer(
        self, text: str, reference_audio: bytes, lang: str, style: str | None = None
    ) -> AudioResult:
        await asyncio.sleep(0.3)
        duration = max(1.2, min(8.0, len(text) * 0.055))
        return AudioResult(
            data=_generate_persona_wav(text, "stub", style or "expressive", duration),
            mime_type="audio/wav",
            duration=duration,
        )

    async def clone_voice(self, sample: bytes, name: str) -> VoiceProfile:
        await asyncio.sleep(0.2)
        return VoiceProfile(id=str(uuid4()), name=name, description="Cloned voice (stub)")

    async def voice_design(self, prompt: str) -> VoiceProfile:
        await asyncio.sleep(0.2)
        return VoiceProfile(
            id=str(uuid4()),
            name=prompt[:50],
            description=f"Designed: {prompt}",
        )

    async def get_status(self) -> dict:
        return {
            "adapter": "stub",
            "ready": True,
            "active_device": "cpu",
            "message": "Stub adapter — preview plays persona tones until VoxCPM models are installed",
        }


class VoxCPMOnnxAdapter:
    """In-process VoxCPM2 ONNX Runtime adapter with CPU/GPU switching."""

    def __init__(self, settings: Settings) -> None:
        from src.infrastructure.ai.voxcpm.onnx_engine import get_onnx_engine

        self.settings = settings
        self.engine = get_onnx_engine(
            models_dir=settings.voxcpm_models_dir,
            pytorch_model_dir=settings.voxcpm_pytorch_model_dir,
            device=settings.voxcpm_device,
            device_id=settings.voxcpm_device_id,
            max_decode_len=settings.voxcpm_max_decode_len,
            cfg_scale=settings.voxcpm_cfg_scale,
        )
        self._reference_cache: dict[str, bytes] = {}

    def cache_reference(self, voice_id: str, sample: bytes) -> None:
        self._reference_cache[voice_id] = sample

    async def text_to_speech(
        self,
        text: str,
        voice_id: str,
        lang: str,
        *,
        reference_audio: bytes | None = None,
        reference_text: str | None = None,
        emotion: str | None = None,
        voice_prompt: str | None = None,
    ) -> AudioResult:
        ref = reference_audio or self._reference_cache.get(voice_id)
        styled = f"({emotion}){text}" if emotion else text
        return await self._synthesize(styled, ref, reference_text or text[:120])

    async def voice_transfer(
        self, text: str, reference_audio: bytes, lang: str, style: str | None = None
    ) -> AudioResult:
        styled = f"({style}){text}" if style else text
        return await self._synthesize(styled, reference_audio, reference_text=text[:120])

    async def clone_voice(self, sample: bytes, name: str) -> VoiceProfile:
        profile = await asyncio.to_thread(self.engine.clone_voice_profile, sample, name)
        self._reference_cache[profile["id"]] = sample
        return VoiceProfile(
            id=profile["id"],
            name=profile["name"],
            description=profile.get("description"),
        )

    async def voice_design(self, prompt: str) -> VoiceProfile:
        profile = await asyncio.to_thread(self.engine.design_voice_profile, prompt)
        return VoiceProfile(
            id=profile["id"],
            name=profile["name"],
            description=profile.get("description"),
        )

    async def get_status(self) -> dict:
        status = await asyncio.to_thread(self.engine.status)
        return {
            "adapter": status.adapter,
            "ready": status.ready,
            "requested_device": status.requested_device,
            "active_device": status.active_device,
            "providers": status.providers,
            "cuda_available": status.cuda_available,
            "models_dir": status.models_dir,
            "pytorch_model_dir": status.pytorch_model_dir,
            "missing_models": status.missing_models,
            "message": status.message,
        }

    async def set_device(self, device: str) -> dict:
        from src.infrastructure.ai.voxcpm.onnx_engine import reset_onnx_engine

        await asyncio.to_thread(reset_onnx_engine, device)
        return await self.get_status()

    async def _synthesize(
        self,
        text: str,
        reference_audio: bytes | None,
        reference_text: str | None,
    ) -> AudioResult:
        from src.infrastructure.ai.voxcpm.onnx_engine import SAMPLE_RATE, waveform_to_wav_bytes

        try:
            audio, duration = await asyncio.to_thread(
                self.engine.synthesize,
                text,
                reference_audio=reference_audio,
                reference_text=reference_text,
            )
            return AudioResult(
                data=waveform_to_wav_bytes(audio, SAMPLE_RATE),
                mime_type="audio/wav",
                duration=duration,
                sample_rate=SAMPLE_RATE,
            )
        except FileNotFoundError as exc:
            logger.warning("VoxCPM ONNX unavailable, falling back to stub: %s", exc)
            duration = max(1.0, len(text) * 0.05)
            return AudioResult(
                data=_generate_silent_wav(duration, SAMPLE_RATE),
                mime_type="audio/wav",
                duration=duration,
                sample_rate=SAMPLE_RATE,
            )


class VoxCPMRemoteAdapter:
    """HTTP client for standalone apps/ai-voxcpm (official VoxCPM2 PyTorch)."""

    def __init__(self, service_url: str) -> None:
        self.service_url = service_url.rstrip("/")

    async def text_to_speech(
        self,
        text: str,
        voice_id: str,
        lang: str,
        *,
        reference_audio: bytes | None = None,
        reference_text: str | None = None,
        emotion: str | None = None,
        voice_prompt: str | None = None,
    ) -> AudioResult:
        clean = text
        resolved_emotion = emotion
        if text.startswith("(") and ")" in text[:64]:
            tag = text[1 : text.index(")")].strip()
            # Short emotion tags only — long Voice Design controls stay in text.
            if len(tag.split()) <= 3:
                resolved_emotion = resolved_emotion or tag.lower()
                clean = text[text.index(")") + 1 :].strip() or text

        # Prefer Voice Design path; cloning only when a sample is provided.
        if reference_audio:
            return await self.voice_transfer(
                clean,
                reference_audio,
                lang,
                style=voice_prompt or resolved_emotion,
            )

        async with httpx.AsyncClient(timeout=600.0) as client:
            response = await client.post(
                f"{self.service_url}/v1/tts",
                json={
                    "text": clean,
                    "voice_id": voice_id,
                    "lang": lang,
                    "emotion": resolved_emotion,
                    "voice_prompt": voice_prompt,
                    "cfg_value": 2.0,
                    "inference_timesteps": 10,
                    "seed": 42,
                },
            )
            response.raise_for_status()
            payload = response.json()
            return AudioResult(
                data=bytes.fromhex(payload["audio_hex"]),
                mime_type="audio/wav",
                duration=payload.get("duration", 1.0),
                sample_rate=int(payload.get("sample_rate") or 48000),
            )

    async def voice_transfer(
        self, text: str, reference_audio: bytes, lang: str, style: str | None = None
    ) -> AudioResult:
        import base64

        async with httpx.AsyncClient(timeout=600.0) as client:
            response = await client.post(
                f"{self.service_url}/v1/voice-transfer",
                json={
                    "text": text,
                    "reference_audio_b64": base64.b64encode(reference_audio).decode(),
                    "lang": lang,
                    "style": style,
                },
            )
            response.raise_for_status()
            payload = response.json()
            return AudioResult(
                data=bytes.fromhex(payload["audio_hex"]),
                mime_type="audio/wav",
                duration=payload.get("duration", 1.0),
                sample_rate=int(payload.get("sample_rate") or 48000),
            )

    async def clone_voice(self, sample: bytes, name: str) -> VoiceProfile:
        raise NotImplementedError("Remote clone not implemented")

    async def voice_design(self, prompt: str) -> VoiceProfile:
        return VoiceProfile(id=str(uuid4()), name=prompt[:50], description=prompt)

    async def get_status(self) -> dict:
        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.get(f"{self.service_url}/health")
            response.raise_for_status()
            return response.json()


def _generate_silent_wav(duration: float, sample_rate: int = 48000) -> bytes:
    num_samples = int(duration * sample_rate)
    buffer = BytesIO()
    with wave.open(buffer, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(struct.pack("<" + "h" * num_samples, *([0] * num_samples)))
    return buffer.getvalue()


def _persona_pitch(voice_id: str) -> float:
    vid = (voice_id or "").lower()
    if "children" in vid or "child" in vid or "kid" in vid:
        return 330.0
    if "girl" in vid or "female" in vid or "woman" in vid:
        return 240.0
    if "boy" in vid or "male" in vid or "man" in vid:
        return 130.0
    return 180.0


def _emotion_mods(emotion: str) -> tuple[float, float, float]:
    """Return (vibrato_hz, brightness, energy)."""
    e = (emotion or "expressive").lower()
    table = {
        "expressive": (5.5, 1.35, 0.85),
        "warm": (3.2, 0.95, 0.7),
        "energetic": (7.5, 1.55, 0.95),
        "calm": (2.0, 0.8, 0.55),
        "playful": (6.5, 1.45, 0.9),
    }
    return table.get(e, table["expressive"])


def _generate_persona_wav(
    text: str,
    voice_id: str,
    emotion: str,
    duration: float,
    sample_rate: int = 24000,
) -> bytes:
    """Audible formant-ish stub so preview is not silent without real TTS models."""
    import math

    base = _persona_pitch(voice_id)
    vibrato_hz, brightness, energy = _emotion_mods(emotion)
    words = [w for w in (text or "hello").split() if w] or ["hello"]
    num_samples = max(1, int(duration * sample_rate))
    samples: list[int] = []

    for i in range(num_samples):
        t = i / sample_rate
        # Syllable pulse from word cadence.
        word_idx = min(len(words) - 1, int((t / duration) * len(words)))
        syllable = 0.55 + 0.45 * abs(math.sin(math.pi * (t * max(2.0, len(words) / duration))))
        # Soft vibrato + rising/falling contour per word.
        contour = 1.0 + 0.04 * math.sin(2 * math.pi * (word_idx + 1) * t / max(duration, 0.1))
        vib = 1.0 + 0.015 * math.sin(2 * math.pi * vibrato_hz * t)
        freq = base * contour * vib

        # Additive harmonics (voice-like buzz, not a flat beep).
        signal = math.sin(2 * math.pi * freq * t)
        signal += brightness * 0.45 * math.sin(2 * math.pi * freq * 2 * t)
        signal += brightness * 0.22 * math.sin(2 * math.pi * freq * 3 * t)
        signal += 0.08 * math.sin(2 * math.pi * freq * 4.2 * t)

        # Attack/release envelope.
        fade = min(1.0, t * 8.0, (duration - t) * 6.0)
        fade = max(0.0, fade)
        amp = energy * syllable * fade * 0.28
        sample = int(max(-32767, min(32767, signal * amp * 32767)))
        samples.append(sample)

    buffer = BytesIO()
    with wave.open(buffer, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(struct.pack("<" + "h" * len(samples), *samples))
    return buffer.getvalue()


_adapter_singleton: VoxCPMPort | None = None


def get_voxcpm_adapter(adapter_type: str | None = None) -> VoxCPMPort:
    global _adapter_singleton
    settings = get_settings()
    chosen = (adapter_type or settings.voxcpm_adapter).lower()

    if chosen == "onnx":
        if _adapter_singleton is None or not isinstance(_adapter_singleton, VoxCPMOnnxAdapter):
            _adapter_singleton = VoxCPMOnnxAdapter(settings)
        return _adapter_singleton

    if chosen in {"local", "remote"}:
        return VoxCPMRemoteAdapter(settings.voxcpm_service_url)

    return VoxCPMStubAdapter()
