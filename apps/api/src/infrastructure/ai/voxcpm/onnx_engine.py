"""VoxCPM2 ONNX inference engine with CPU/GPU switching."""

from __future__ import annotations

import logging
import os
import tempfile
import threading
import time
import wave
from dataclasses import dataclass, field
from io import BytesIO
from pathlib import Path
from typing import Any
from uuid import uuid4

import numpy as np

from src.infrastructure.ai.voxcpm.device import DeviceConfig, resolve_device, session_options
from src.infrastructure.ai.voxcpm.infer_loop import run_inference

logger = logging.getLogger(__name__)

SAMPLE_RATE = 48000
REQUIRED_ONNX_FILES = (
    "voxcpm2_prefill.onnx",
    "voxcpm2_decode_step.onnx",
    "audio_vae_decoder.onnx",
)


@dataclass
class EngineStatus:
    ready: bool
    adapter: str = "onnx"
    requested_device: str = "auto"
    active_device: str = "cpu"
    providers: list[str] = field(default_factory=list)
    cuda_available: bool = False
    models_dir: str = ""
    pytorch_model_dir: str = ""
    missing_models: list[str] = field(default_factory=list)
    message: str = ""


class VoxCPMOnnxEngine:
    """Lazy-loaded VoxCPM2 ONNX engine with hot device switching."""

    def __init__(
        self,
        *,
        models_dir: str,
        pytorch_model_dir: str = "",
        device: str = "auto",
        device_id: int = 0,
        max_decode_len: int = 300,
        cfg_scale: float = 2.0,
    ) -> None:
        self.models_dir = Path(models_dir)
        self.pytorch_model_dir = pytorch_model_dir
        self.device_id = device_id
        self.max_decode_len = max_decode_len
        self.cfg_scale = cfg_scale
        self._lock = threading.RLock()
        self._device_config = resolve_device(device, device_id=device_id)
        self._sessions: dict[str, Any] = {}
        self._preprocess_model: Any = None
        self._voice_profiles: dict[str, dict[str, str]] = {}

    @property
    def device_config(self) -> DeviceConfig:
        return self._device_config

    def set_device(self, device: str) -> DeviceConfig:
        with self._lock:
            self._device_config = resolve_device(device, device_id=self.device_id)
            self._unload_sessions()
        return self._device_config

    def status(self) -> EngineStatus:
        missing = [name for name in REQUIRED_ONNX_FILES if not (self.models_dir / name).exists()]
        try:
            import onnxruntime  # noqa: F401
        except ImportError:
            return EngineStatus(
                ready=False,
                requested_device=self._device_config.requested,
                active_device=self._device_config.active,
                providers=self._device_config.providers,
                cuda_available=self._device_config.cuda_available,
                models_dir=str(self.models_dir),
                pytorch_model_dir=self.pytorch_model_dir,
                missing_models=missing,
                message="Install AI extras: pip install -e '.[ai]' in apps/api",
            )

        ready = not missing and bool(self._sessions) or (not missing and self._can_load())
        message = "ONNX models loaded" if self._sessions else "Models found; load on first inference"
        if missing:
            message = f"Missing ONNX models in {self.models_dir}"
            ready = False

        return EngineStatus(
            ready=ready,
            requested_device=self._device_config.requested,
            active_device=self._device_config.active,
            providers=self._device_config.providers,
            cuda_available=self._device_config.cuda_available,
            models_dir=str(self.models_dir),
            pytorch_model_dir=self.pytorch_model_dir or self._default_pytorch_model_dir(),
            missing_models=missing,
            message=message,
        )

    def _can_load(self) -> bool:
        return all((self.models_dir / name).exists() for name in REQUIRED_ONNX_FILES)

    def _default_pytorch_model_dir(self) -> str:
        if self.pytorch_model_dir and Path(self.pytorch_model_dir).is_dir():
            return self.pytorch_model_dir
        hf_cache = Path.home() / ".cache" / "huggingface" / "hub" / "models--openbmb--VoxCPM2" / "snapshots"
        if hf_cache.is_dir():
            snaps = sorted(p for p in hf_cache.iterdir() if p.is_dir())
            if snaps:
                return str(snaps[-1])
        return ""

    def _create_session(self, model_path: Path) -> Any:
        import onnxruntime as ort

        t0 = time.time()
        sess = ort.InferenceSession(
            str(model_path),
            sess_options=session_options(),
            providers=self._device_config.providers,
        )
        logger.info(
            "Loaded %s on %s in %.1fs",
            model_path.name,
            sess.get_providers(),
            time.time() - t0,
        )
        return sess

    def _ensure_sessions(self) -> None:
        if self._sessions:
            return
        missing = [name for name in REQUIRED_ONNX_FILES if not (self.models_dir / name).exists()]
        if missing:
            raise FileNotFoundError(
                f"Missing ONNX models in {self.models_dir}: {', '.join(missing)}. "
                "Download ai4all8/VoxCPM2-ONNX or set VOXCPM_MODELS_DIR."
            )
        self._sessions = {
            "prefill": self._create_session(self.models_dir / "voxcpm2_prefill.onnx"),
            "decode": self._create_session(self.models_dir / "voxcpm2_decode_step.onnx"),
            "vae": self._create_session(self.models_dir / "audio_vae_decoder.onnx"),
        }

    def _unload_sessions(self) -> None:
        self._sessions.clear()
        self._preprocess_model = None

    def _ensure_preprocess_model(self) -> Any:
        if self._preprocess_model is not None:
            return self._preprocess_model
        model_dir = self._default_pytorch_model_dir()
        if not model_dir:
            raise FileNotFoundError(
                "VoxCPM2 PyTorch weights not found. Run: "
                "python -c \"from voxcpm import VoxCPM; VoxCPM.from_pretrained('openbmb/VoxCPM2')\""
            )
        import torch
        from voxcpm.model.voxcpm2 import VoxCPM2Model

        logger.info("Loading VoxCPM2 preprocessing model from %s", model_dir)
        model = VoxCPM2Model.from_local(model_dir, optimize=False)
        self._preprocess_model = model.to(torch.float32).cpu().eval()
        return self._preprocess_model

    def _build_prefill_inputs(
        self,
        model: Any,
        target_text: str,
        ref_wav_path: str,
        ref_text: str,
    ) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
        import torch

        cache = model.build_prompt_cache(prompt_text=ref_text, prompt_wav_path=ref_wav_path)
        if cache.get("mode", "continuation") != "continuation":
            raise ValueError(f"Unsupported cache mode: {cache.get('mode')}")

        prompt_feat = cache["audio_feat"].float()
        prompt_text_from_cache = cache.get("prompt_text", ref_text)
        full_text = prompt_text_from_cache + target_text
        text_ids = model.text_tokenizer(full_text)
        text_token = torch.LongTensor(text_ids)
        text_token = torch.cat(
            [text_token, torch.tensor([model.audio_start_token], dtype=torch.long)]
        )

        t_text = text_token.shape[0]
        t_audio = prompt_feat.shape[0]
        patches = prompt_feat.shape[1]
        dim = prompt_feat.shape[2]

        text_pad = torch.zeros(t_audio, dtype=torch.long)
        feat_pad = torch.zeros(t_text, patches, dim, dtype=torch.float32)
        combined_text = torch.cat([text_token, text_pad])
        combined_feat = torch.cat([feat_pad, prompt_feat], dim=0)
        text_mask = torch.cat(
            [torch.ones(t_text, dtype=torch.int32), torch.zeros(t_audio, dtype=torch.int32)]
        )
        feat_mask = torch.cat(
            [torch.zeros(t_text, dtype=torch.int32), torch.ones(t_audio, dtype=torch.int32)]
        )

        return (
            combined_text.unsqueeze(0).numpy().astype(np.int64),
            text_mask.unsqueeze(0).numpy().astype(np.int32),
            combined_feat.unsqueeze(0).numpy().astype(np.float32),
            feat_mask.unsqueeze(0).numpy().astype(np.int32),
        )

    def synthesize(
        self,
        text: str,
        *,
        reference_audio: bytes | None = None,
        reference_text: str | None = None,
        ref_wav_path: str | None = None,
    ) -> tuple[np.ndarray, float]:
        """Synthesize speech; returns (waveform float32 mono, duration seconds)."""
        with self._lock:
            self._ensure_sessions()
            model = self._ensure_preprocess_model()

            cleanup_path: str | None = None
            wav_path = ref_wav_path
            if not wav_path and reference_audio:
                tmp = tempfile.NamedTemporaryFile(suffix=".wav", delete=False)
                tmp.write(reference_audio)
                tmp.close()
                wav_path = tmp.name
                cleanup_path = tmp.name

            if not wav_path:
                raise ValueError("Reference audio is required for VoxCPM ONNX voice synthesis")

            ref_text = reference_text or text[:120] or "Reference speech."

            text_np, text_mask_np, feat_np, feat_mask_np = self._build_prefill_inputs(
                model, text, wav_path, ref_text
            )

            latents = run_inference(
                self._sessions["prefill"],
                self._sessions["decode"],
                text_np,
                text_mask_np,
                feat_np,
                feat_mask_np,
                max_len=self.max_decode_len,
                cfg_value=self.cfg_scale,
                device_type=self._device_config.device_type,
                device_id=self._device_config.device_id,
            )

            vae_sess = self._sessions["vae"]
            vae_in = vae_sess.get_inputs()[0].name
            vae_out = vae_sess.get_outputs()[0].name
            audio = vae_sess.run([vae_out], {vae_in: latents})[0].squeeze()

            if cleanup_path:
                try:
                    os.unlink(cleanup_path)
                except OSError:
                    pass

            duration = float(len(audio)) / SAMPLE_RATE
            return audio.astype(np.float32), duration

    def register_voice_profile(self, voice_id: str, name: str, ref_text: str = "") -> None:
        self._voice_profiles[voice_id] = {"name": name, "ref_text": ref_text or name}

    def clone_voice_profile(self, sample: bytes, name: str) -> dict[str, str]:
        voice_id = str(uuid4())
        self._voice_profiles[voice_id] = {"name": name, "ref_text": name, "sample": "memory"}
        return {"id": voice_id, "name": name, "description": f"Cloned voice ({self._device_config.active})"}

    def design_voice_profile(self, prompt: str) -> dict[str, str]:
        voice_id = str(uuid4())
        self._voice_profiles[voice_id] = {"name": prompt[:50], "ref_text": prompt}
        return {"id": voice_id, "name": prompt[:50], "description": f"Designed: {prompt}"}


def waveform_to_wav_bytes(audio: np.ndarray, sample_rate: int = SAMPLE_RATE) -> bytes:
    """Encode float32 mono waveform to 16-bit PCM WAV bytes."""
    clipped = np.clip(audio, -1.0, 1.0)
    pcm = (clipped * 32767.0).astype(np.int16)
    buffer = BytesIO()
    with wave.open(buffer, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm.tobytes())
    return buffer.getvalue()


_engine: VoxCPMOnnxEngine | None = None
_engine_lock = threading.Lock()


def get_onnx_engine(
    *,
    models_dir: str,
    pytorch_model_dir: str = "",
    device: str = "auto",
    device_id: int = 0,
    max_decode_len: int = 300,
    cfg_scale: float = 2.0,
    force_new: bool = False,
) -> VoxCPMOnnxEngine:
    global _engine
    with _engine_lock:
        if _engine is None or force_new:
            _engine = VoxCPMOnnxEngine(
                models_dir=models_dir,
                pytorch_model_dir=pytorch_model_dir,
                device=device,
                device_id=device_id,
                max_decode_len=max_decode_len,
                cfg_scale=cfg_scale,
            )
        return _engine


def reset_onnx_engine(device: str | None = None) -> VoxCPMOnnxEngine:
    global _engine
    with _engine_lock:
        if _engine is None:
            raise RuntimeError("VoxCPM ONNX engine is not initialized")
        if device is not None:
            _engine.set_device(device)
        else:
            _engine._unload_sessions()
        return _engine
