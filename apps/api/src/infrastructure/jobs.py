"""Job creation helpers for Prisma."""

from typing import Any

from prisma import Json, Prisma


async def create_job(
    db: Prisma,
    *,
    project_id: str,
    job_type: str,
    video_id: str | None = None,
    status: str = "QUEUED",
    input_data: dict[str, Any] | None = None,
) -> Any:
    """Create a job record with Prisma-compatible JSON input."""
    data: dict[str, Any] = {
        "type": job_type,
        "status": status,
        "project": {"connect": {"id": project_id}},
    }
    if video_id:
        data["video"] = {"connect": {"id": video_id}}
    if input_data is not None:
        data["input"] = Json(input_data)

    return await db.job.create(data=data)
