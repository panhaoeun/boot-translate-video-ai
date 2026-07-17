"""Analytics routes."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends
from prisma import Prisma

from src.core.deps import CurrentUser, get_db

router = APIRouter(prefix="/analytics", tags=["Analytics"])


@router.get("/projects/{project_id}")
async def project_analytics(
    project_id: str,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> dict[str, Any]:
    videos = await db.video.count(where={"projectId": project_id})
    translations = await db.translation.count(where={"projectId": project_id})
    jobs = await db.job.find_many(where={"projectId": project_id})

    completed = sum(1 for j in jobs if j.status == "COMPLETED")
    failed = sum(1 for j in jobs if j.status == "FAILED")
    processing = sum(1 for j in jobs if j.status == "PROCESSING")

    return {
        "project_id": project_id,
        "videos": videos,
        "translations": translations,
        "jobs": {
            "total": len(jobs),
            "completed": completed,
            "failed": failed,
            "processing": processing,
        },
    }


@router.get("/dashboard")
async def dashboard_analytics(
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> dict[str, Any]:
    orgs = await db.organization.find_many(where={"ownerId": user.id})
    org_ids = [o.id for o in orgs]
    workspaces = await db.workspace.find_many(where={"organizationId": {"in": org_ids}})
    ws_ids = [w.id for w in workspaces]
    projects = await db.project.find_many(where={"workspaceId": {"in": ws_ids}})

    return {
        "organizations": len(orgs),
        "workspaces": len(workspaces),
        "projects": len(projects),
    }
