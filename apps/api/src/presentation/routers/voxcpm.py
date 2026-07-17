"""VoxCPM management routes (device switch, status)."""

from typing import Annotated, Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from src.core.config import Settings, get_settings
from src.core.deps import CurrentUser
from src.infrastructure.ai.voxcpm.adapter import VoxCPMOnnxAdapter, get_voxcpm_adapter

router = APIRouter(prefix="/voxcpm", tags=["VoxCPM"])


class DeviceSwitchRequest(BaseModel):
    device: Literal["auto", "cpu", "cuda", "gpu"] = Field(
        description="Execution device: auto picks CUDA when available, else CPU"
    )


@router.get("/status")
async def voxcpm_status(
    user: CurrentUser,
    settings: Annotated[Settings, Depends(get_settings)],
) -> dict:
    adapter = get_voxcpm_adapter(settings.voxcpm_adapter)
    status = await adapter.get_status()
    return {
        **status,
        "configured_adapter": settings.voxcpm_adapter,
        "configured_device": settings.voxcpm_device,
        "models_dir": settings.voxcpm_models_dir,
    }


@router.post("/device")
async def switch_voxcpm_device(
    body: DeviceSwitchRequest,
    user: CurrentUser,
    settings: Annotated[Settings, Depends(get_settings)],
) -> dict:
    if settings.voxcpm_adapter != "onnx":
        return {
            "error": f"Device switch only applies to VOXCPM_ADAPTER=onnx (current: {settings.voxcpm_adapter})",
            "hint": "Set VOXCPM_ADAPTER=onnx in .env and restart the API",
        }

    adapter = get_voxcpm_adapter("onnx")
    if not isinstance(adapter, VoxCPMOnnxAdapter):
        return {"error": "ONNX adapter not active"}

    status = await adapter.set_device(body.device)
    return {"message": f"Switched to {status.get('active_device')}", **status}
