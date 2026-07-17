"""Admin routes."""

from typing import Annotated

from fastapi import APIRouter, Depends
from prisma import Prisma
from pydantic import BaseModel

from src.core.deps import CurrentUser, get_db
from src.core.exceptions import ForbiddenError

router = APIRouter(prefix="/admin", tags=["Admin"])


class AuditLogResponse(BaseModel):
    id: str
    action: str
    resource: str
    resource_id: str | None
    user_id: str | None
    created_at: str


def _require_admin(user: CurrentUser) -> None:
    if user.role != "ADMIN":
        raise ForbiddenError("Admin access required")


@router.get("/users")
async def list_users(
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> list[dict]:
    _require_admin(user)
    users = await db.user.find_many(take=100)
    return [
        {"id": u.id, "email": u.email, "name": u.name, "role": u.role, "is_active": u.isActive}
        for u in users
    ]


@router.get("/audit-logs", response_model=list[AuditLogResponse])
async def list_audit_logs(
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> list[AuditLogResponse]:
    _require_admin(user)
    logs = await db.auditlog.find_many(order={"createdAt": "desc"}, take=100)
    return [
        AuditLogResponse(
            id=log.id,
            action=log.action,
            resource=log.resource,
            resource_id=log.resourceId,
            user_id=log.userId,
            created_at=log.createdAt.isoformat(),
        )
        for log in logs
    ]


@router.get("/stats")
async def admin_stats(
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> dict:
    _require_admin(user)
    return {
        "users": await db.user.count(),
        "organizations": await db.organization.count(),
        "projects": await db.project.count(),
        "videos": await db.video.count(),
        "jobs": await db.job.count(),
    }
