"""VoxCPM ONNX inference service (optional standalone).

For most deployments, enable in-process ONNX on the main API instead:
  VOXCPM_ADAPTER=onnx
  VOXCPM_DEVICE=auto   # or cpu | cuda

This standalone service is kept for GPU-only sidecar deployments.
"""

import base64
import os
import sys
from pathlib import Path

from fastapi import FastAPI, File, Form, UploadFile
from pydantic import BaseModel, Field

# Allow importing shared engine from apps/api when run from repo root
API_SRC = Path(__file__).resolve().parents[1] / "api"
if str(API_SRC) not in sys.path:
    sys.path.insert(0, str(API_SRC))

app = FastAPI(title="VoxCPM ONNX Service", version="0.2.0")


class TTSRequest(BaseModel):
    text: str
    voice_id: str = "default"
    lang: str = "en"
    reference_text: str | None = None


class VoiceTransferRequest(BaseModel):
    text: str
    reference_audio_b64: str
    lang: str = "en"
    style: str | None = None
    reference_text: str | None = None


class DeviceRequest(BaseModel):
    device: str = Field(default="auto", pattern="^(auto|cpu|cuda|gpu)$")


def _engine():
    from src.infrastructure.ai.voxcpm.onnx_engine import get_onnx_engine

    return get_onnx_engine(
        models_dir=os.environ.get("VOXCPM_MODELS_DIR", "./models/voxcpm2-onnx"),
        pytorch_model_dir=os.environ.get("VOXCPM_PYTORCH_MODEL_DIR", ""),
        device=os.environ.get("VOXCPM_DEVICE", "auto"),
        device_id=int(os.environ.get("VOXCPM_DEVICE_ID", "0")),
    )


@app.get("/health")
async def health():
    from src.infrastructure.ai.voxcpm.onnx_engine import waveform_to_wav_bytes

    engine = _engine()
    status = engine.status()
    return {
        "status": "healthy" if status.ready or not status.missing_models else "degraded",
        "model": "VoxCPM2-ONNX",
        **status.__dict__,
    }


@app.get("/v1/device")
async def get_device():
    engine = _engine()
    cfg = engine.device_config
    return {
        "requested": cfg.requested,
        "active": cfg.active,
        "providers": cfg.providers,
        "cuda_available": cfg.cuda_available,
    }


@app.post("/v1/device")
async def set_device(req: DeviceRequest):
    from src.infrastructure.ai.voxcpm.onnx_engine import reset_onnx_engine

    engine = reset_onnx_engine(req.device)
    cfg = engine.device_config
    return {"message": f"Switched to {cfg.active}", "active": cfg.active, "providers": cfg.providers}


@app.post("/v1/tts")
async def text_to_speech(req: TTSRequest):
    from src.infrastructure.ai.voxcpm.onnx_engine import waveform_to_wav_bytes

    engine = _engine()
    audio, duration = engine.synthesize(
        req.text,
        reference_text=req.reference_text or req.text[:120],
    )
    wav = waveform_to_wav_bytes(audio)
    return {"duration": duration, "audio_hex": wav.hex(), "device": engine.device_config.active}


@app.post("/v1/voice-transfer")
async def voice_transfer(req: VoiceTransferRequest):
    from src.infrastructure.ai.voxcpm.onnx_engine import waveform_to_wav_bytes

    engine = _engine()
    ref = base64.b64decode(req.reference_audio_b64)
    text = f"({req.style}){req.text}" if req.style else req.text
    audio, duration = engine.synthesize(
        text,
        reference_audio=ref,
        reference_text=req.reference_text or req.text[:120],
    )
    wav = waveform_to_wav_bytes(audio)
    return {"duration": duration, "audio_hex": wav.hex(), "device": engine.device_config.active}


@app.post("/v1/clone")
async def clone_voice(
    name: str = Form(...),
    ref_text: str = Form(""),
    file: UploadFile = File(...),
):
    sample = await file.read()
    engine = _engine()
    profile = engine.clone_voice_profile(sample, name)
    return profile


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=int(os.environ.get("VOXCPM_PORT", "8100")))
