"""Timeline persistence helpers for Prisma."""

from typing import Any

from prisma import Json, Prisma


def to_prisma_json(value: Any) -> Json:
    """Convert Python data to a Prisma-compatible JSON field."""
    if isinstance(value, Json):
        return value
    if hasattr(value, "model_dump"):
        return Json(value.model_dump(mode="json"))
    return Json(value)


async def create_timeline_version(
    db: Prisma,
    *,
    project_id: str,
    payload: dict[str, Any],
    version: int,
) -> Any:
    """Create a timeline version row with Prisma-compatible JSON."""
    return await db.timeline.create(
        data={
            "projectId": project_id,
            "version": version,
            "data": to_prisma_json(payload),
        }
    )
