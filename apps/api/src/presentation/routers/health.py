"""Health and metrics routes."""

from fastapi import APIRouter
from fastapi.responses import Response
from prometheus_client import CONTENT_TYPE_LATEST, generate_latest

from src.presentation.response.schemas import ok

router = APIRouter(tags=["Health"])


@router.get("/health")
async def health():
    return ok(data={"status": "healthy", "service": "voxstudio-api"})


@router.get("/metrics")
async def metrics() -> Response:
    return Response(content=generate_latest(), media_type=CONTENT_TYPE_LATEST)
