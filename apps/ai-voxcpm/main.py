"""Official OpenBMB VoxCPM2 TTS service (Voice Design + cloning).

Follows https://github.com/OpenBMB/VoxCPM Python API:
  model = VoxCPM.from_pretrained("openbmb/VoxCPM2", load_denoiser=False)
  wav = model.generate(text="(voice description)Hello...", cfg_value=2.0, ...)

Set:
  VOXCPM_MODEL_ID=openbmb/VoxCPM2   # or a local ./pretrained_models/VoxCPM2 path
  VOXCPM_DEVICE=auto|cpu|mps|cuda
  VOXCPM_PORT=8100
"""

from __future__ import annotations

import asyncio
import base64
import logging
import os
import tempfile
import threading
from functools import lru_cache
from io import BytesIO
from pathlib import Path
from typing import Any

import numpy as np
import soundfile as sf
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from pydantic import BaseModel, Field

logger = logging.getLogger("ai-voxcpm")
logging.basicConfig(level=logging.INFO)

app = FastAPI(title="VoxCPM2 Bot", version="2.0.0")

# Persona → Voice Design control strings (VoxCPM2: put description in parentheses).
PERSONA_PROMPTS: dict[str, str] = {
    "emotional-girl": "A young adult human girl, warm and expressive, natural emotional delivery, soft breath and lively inflection",
    "emotional-boy": "A young adult human boy, energetic and clear, natural emotional delivery, confident tone and human warmth",
    "emotional-children": "A human child voice, playful and curious, bright emotional delivery with gentle clarity for storytelling",
    "girl": "A young woman, gentle and sweet voice",
    "boy": "A young man, clear and natural voice",
    "children": "A lively child voice, playful and bright",
    "british-female": "An elegant British female voice",
    "cinematic-male-narrator": "A deep cinematic male narrator voice, authoritative",
    "podcast-host": "A warm conversational podcast host voice",
}

EMOTION_HINTS: dict[str, str] = {
    "expressive": "expressive and emotional",
    "warm": "warm and gentle",
    "energetic": "energetic and lively",
    "calm": "calm and soothing",
    "playful": "playful and cheerful",
    "dramatic": "dramatic and intense",
    "friendly": "friendly and conversational",
}


class TTSRequest(BaseModel):
    text: str = Field(min_length=1)
    voice_id: str = "emotional-girl"
    lang: str = "en"
    emotion: str | None = None
    voice_prompt: str | None = None
    cfg_value: float = 2.0
    inference_timesteps: int = 10
    seed: int | None = 42


class VoiceTransferRequest(BaseModel):
    text: str
    reference_audio_b64: str
    lang: str = "en"
    style: str | None = None
    reference_text: str | None = None
    cfg_value: float = 2.0
    inference_timesteps: int = 10


class DesignRequest(BaseModel):
    text: str
    control: str = Field(min_length=1, description="Natural-language voice description")
    cfg_value: float = 2.0
    inference_timesteps: int = 10
    seed: int | None = 42


_model_lock = threading.Lock()
_model: Any = None
_load_error: str | None = None


def _resolve_model_source() -> str:
    local = os.environ.get("VOXCPM_LOCAL_DIR", "").strip()
    if local and Path(local).exists():
        return local
    default_local = Path(__file__).resolve().parent / "pretrained_models" / "VoxCPM2"
    if default_local.exists() and any(default_local.iterdir()):
        return str(default_local)
    return os.environ.get("VOXCPM_MODEL_ID", "openbmb/VoxCPM2")


def _resolve_device() -> str | None:
    device = os.environ.get("VOXCPM_DEVICE", "auto").strip().lower()
    if device in {"", "auto"}:
        return None  # let VoxCPM pick MPS/CUDA/CPU
    if device == "gpu":
        return "cuda"
    return device


def get_model():
    global _model, _load_error
    if _model is not None:
        return _model
    with _model_lock:
        if _model is not None:
            return _model
        try:
            from voxcpm import VoxCPM

            source = _resolve_model_source()
            device = _resolve_device()
            logger.info("Loading VoxCPM from %s (device=%s)", source, device or "auto")
            kwargs: dict[str, Any] = {"load_denoiser": False}
            if device:
                kwargs["device"] = device
            _model = VoxCPM.from_pretrained(source, **kwargs)
            _load_error = None
            logger.info("VoxCPM ready (sample_rate=%s)", getattr(_model.tts_model, "sample_rate", "?"))
            return _model
        except Exception as exc:  # noqa: BLE001
            _load_error = str(exc)
            logger.exception("Failed to load VoxCPM")
            raise


def build_voice_design_text(
    text: str,
    *,
    voice_id: str | None = None,
    emotion: str | None = None,
    voice_prompt: str | None = None,
) -> str:
    """Build VoxCPM2 Voice Design input: '(description)utterance'."""
    clean = text.strip()
    # Strip a leading (emotion) tag if the API already prepended one.
    if clean.startswith("(") and ")" in clean[:64]:
        maybe = clean[1 : clean.index(")")]
        if len(maybe.split()) <= 3 and maybe.lower() in EMOTION_HINTS:
            emotion = emotion or maybe.lower()
            clean = clean[clean.index(")") + 1 :].strip()

    control = (voice_prompt or "").strip()
    if not control:
        control = PERSONA_PROMPTS.get((voice_id or "").lower(), "")
    if not control and voice_id:
        # Fall back to free-text voice id / prompt-like ids.
        control = voice_id.replace("-", " ").replace("_", " ")

    emo = EMOTION_HINTS.get((emotion or "").lower(), "")
    if emo and control:
        control = f"{control}, {emo}"
    elif emo and not control:
        control = f"A natural human voice, {emo}"

    if control:
        return f"({control}){clean}"
    return clean


def _wav_bytes(audio: np.ndarray, sample_rate: int) -> bytes:
    buf = BytesIO()
    sf.write(buf, audio, sample_rate, format="WAV", subtype="PCM_16")
    return buf.getvalue()


def _synthesize_sync(
    text: str,
    *,
    cfg_value: float = 2.0,
    inference_timesteps: int = 10,
    seed: int | None = 42,
    reference_wav_path: str | None = None,
    prompt_wav_path: str | None = None,
    prompt_text: str | None = None,
) -> tuple[bytes, float, int]:
    model = get_model()
    kwargs: dict[str, Any] = {
        "text": text,
        "cfg_value": cfg_value,
        "inference_timesteps": inference_timesteps,
    }
    if seed is not None:
        # Some versions accept seed via kwargs on generate; ignore if unsupported.
        try:
            import inspect

            if "seed" in inspect.signature(model._generate).parameters:
                kwargs["seed"] = seed
        except Exception:
            pass
    if reference_wav_path:
        kwargs["reference_wav_path"] = reference_wav_path
    if prompt_wav_path and prompt_text:
        kwargs["prompt_wav_path"] = prompt_wav_path
        kwargs["prompt_text"] = prompt_text

    audio = model.generate(**kwargs)
    if not isinstance(audio, np.ndarray):
        audio = np.asarray(audio, dtype=np.float32)
    sr = int(getattr(model.tts_model, "sample_rate", 48000))
    duration = float(len(audio) / sr) if sr else 0.0
    return _wav_bytes(audio, sr), duration, sr


@app.get("/health")
async def health():
    source = _resolve_model_source()
    local_ready = Path(source).exists() if not source.startswith("openbmb/") else False
    # Also treat HF id as "configured"; actual load happens on first request.
    ready = _model is not None
    return {
        "status": "healthy" if ready else ("configured" if local_ready or source else "starting"),
        "adapter": "pytorch",
        "model": "VoxCPM2",
        "model_source": source,
        "device": _resolve_device() or "auto",
        "ready": ready,
        "load_error": _load_error,
        "message": None
        if ready
        else (
            "Model will load on first TTS request. "
            "If HuggingFace is blocked, download via ModelScope into apps/ai-voxcpm/pretrained_models/VoxCPM2"
        ),
    }


@app.post("/v1/warmup")
async def warmup():
    try:
        await asyncio.to_thread(get_model)
        return {"ok": True, "ready": True}
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.post("/v1/tts")
async def text_to_speech(req: TTSRequest):
    designed = build_voice_design_text(
        req.text,
        voice_id=req.voice_id,
        emotion=req.emotion,
        voice_prompt=req.voice_prompt,
    )
    try:
        wav, duration, sr = await asyncio.to_thread(
            _synthesize_sync,
            designed,
            cfg_value=req.cfg_value,
            inference_timesteps=req.inference_timesteps,
            seed=req.seed,
        )
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=503, detail=f"VoxCPM synthesis failed: {exc}") from exc

    return {
        "duration": duration,
        "sample_rate": sr,
        "audio_hex": wav.hex(),
        "designed_text": designed,
        "adapter": "pytorch",
    }


@app.post("/v1/design")
async def voice_design(req: DesignRequest):
    designed = f"({req.control.strip()}){req.text.strip()}"
    try:
        wav, duration, sr = await asyncio.to_thread(
            _synthesize_sync,
            designed,
            cfg_value=req.cfg_value,
            inference_timesteps=req.inference_timesteps,
            seed=req.seed,
        )
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    return {"duration": duration, "sample_rate": sr, "audio_hex": wav.hex(), "designed_text": designed}


@app.post("/v1/voice-transfer")
async def voice_transfer(req: VoiceTransferRequest):
    ref = base64.b64decode(req.reference_audio_b64)
    text = f"({req.style}){req.text}" if req.style else req.text
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
        tmp.write(ref)
        ref_path = tmp.name
    try:
        wav, duration, sr = await asyncio.to_thread(
            _synthesize_sync,
            text,
            cfg_value=req.cfg_value,
            inference_timesteps=req.inference_timesteps,
            reference_wav_path=ref_path,
            prompt_wav_path=ref_path if req.reference_text else None,
            prompt_text=req.reference_text,
        )
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    finally:
        Path(ref_path).unlink(missing_ok=True)

    return {"duration": duration, "sample_rate": sr, "audio_hex": wav.hex(), "adapter": "pytorch"}


@app.post("/v1/clone")
async def clone_voice(
    name: str = Form(...),
    ref_text: str = Form(""),
    file: UploadFile = File(...),
):
    sample = await file.read()
    return {
        "id": name.lower().replace(" ", "-"),
        "name": name,
        "description": f"Cloned voice ({len(sample)} bytes)",
        "prompt_text": ref_text,
    }


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("VOXCPM_PORT", "8100")))
