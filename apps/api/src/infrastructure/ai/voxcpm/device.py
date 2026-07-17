"""ONNX Runtime device / execution provider resolution."""

from __future__ import annotations

import logging
import os
from dataclasses import dataclass

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class DeviceConfig:
    requested: str
    active: str
    providers: list[str]
    device_type: str
    device_id: int
    cuda_available: bool


def _get_ort():
    import onnxruntime as ort

    return ort


def get_available_providers() -> list[str]:
    try:
        return _get_ort().get_available_providers()
    except ImportError:
        return []


def resolve_device(
    requested: str = "auto",
    *,
    device_id: int = 0,
) -> DeviceConfig:
    """Resolve ONNX Runtime providers for cpu, cuda, or auto."""
    requested = (requested or "auto").lower().strip()
    available = get_available_providers()
    cuda_available = "CUDAExecutionProvider" in available

    if requested in {"cuda", "gpu"}:
        if cuda_available:
            return DeviceConfig(
                requested=requested,
                active="cuda",
                providers=["CUDAExecutionProvider", "CPUExecutionProvider"],
                device_type="cuda",
                device_id=device_id,
                cuda_available=True,
            )
        logger.warning("CUDA requested but CUDAExecutionProvider unavailable; using CPU")
        return DeviceConfig(
            requested=requested,
            active="cpu",
            providers=["CPUExecutionProvider"],
            device_type="cpu",
            device_id=0,
            cuda_available=False,
        )

    if requested == "auto":
        if cuda_available:
            return DeviceConfig(
                requested=requested,
                active="cuda",
                providers=["CUDAExecutionProvider", "CPUExecutionProvider"],
                device_type="cuda",
                device_id=device_id,
                cuda_available=True,
            )
        return DeviceConfig(
            requested=requested,
            active="cpu",
            providers=["CPUExecutionProvider"],
            device_type="cpu",
            device_id=0,
            cuda_available=cuda_available,
        )

    # cpu (default explicit)
    return DeviceConfig(
        requested=requested,
        active="cpu",
        providers=["CPUExecutionProvider"],
        device_type="cpu",
        device_id=0,
        cuda_available=cuda_available,
    )


def session_options(num_threads: int | None = None) -> object:
    """Build ONNX Runtime SessionOptions."""
    ort = _get_ort()
    opts = ort.SessionOptions()
    threads = num_threads or int(os.environ.get("VOXCPM_NUM_THREADS", "0")) or None
    if threads:
        opts.intra_op_num_threads = threads
    opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
    opts.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    return opts
