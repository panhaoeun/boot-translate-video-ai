"""Project CRUD routes."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends
from prisma import Prisma
from pydantic import BaseModel, Field

from src.core.deps import CurrentUser, get_db
from src.core.exceptions import ForbiddenError, NotFoundError

router = APIRouter(prefix="/projects", tags=["Projects"])


class CreateProjectRequest(BaseModel):
    workspace_id: str
    name: str = Field(min_length=1, max_length=255)
    description: str | None = None


class UpdateProjectRequest(BaseModel):
    name: str | None = None
    description: str | None = None


class ProjectResponse(BaseModel):
    id: str
    workspace_id: str
    name: str
    description: str | None
    created_at: Any


async def _check_workspace_access(db: Prisma, workspace_id: str, user_id: str) -> None:
    ws = await db.workspace.find_unique(
        where={"id": workspace_id}, include={"organization": True}
    )
    if not ws:
        raise NotFoundError("Workspace")
    if ws.organization.ownerId != user_id:
        member = await db.projectmember.find_first(
            where={"userId": user_id, "project": {"workspaceId": workspace_id}}
        )
        if not member:
            raise ForbiddenError()


@router.post("", response_model=ProjectResponse, status_code=201)
async def create_project(
    data: CreateProjectRequest,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> ProjectResponse:
    await _check_workspace_access(db, data.workspace_id, user.id)
    project = await db.project.create(
        data={
            "workspaceId": data.workspace_id,
            "name": data.name,
            "description": data.description,
            "members": {"create": {"userId": user.id, "role": "OWNER"}},
        }
    )
    return ProjectResponse(
        id=project.id,
        workspace_id=project.workspaceId,
        name=project.name,
        description=project.description,
        created_at=project.createdAt,
    )


@router.get("", response_model=list[ProjectResponse])
async def list_projects(
    workspace_id: str,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> list[ProjectResponse]:
    await _check_workspace_access(db, workspace_id, user.id)
    projects = await db.project.find_many(
        where={"workspaceId": workspace_id},
        order={"createdAt": "desc"},
    )
    return [
        ProjectResponse(
            id=p.id,
            workspace_id=p.workspaceId,
            name=p.name,
            description=p.description,
            created_at=p.createdAt,
        )
        for p in projects
    ]


@router.get("/{project_id}", response_model=ProjectResponse)
async def get_project(
    project_id: str,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> ProjectResponse:
    project = await db.project.find_unique(where={"id": project_id})
    if not project:
        raise NotFoundError("Project")
    await _check_workspace_access(db, project.workspaceId, user.id)
    return ProjectResponse(
        id=project.id,
        workspace_id=project.workspaceId,
        name=project.name,
        description=project.description,
        created_at=project.createdAt,
    )


@router.patch("/{project_id}", response_model=ProjectResponse)
async def update_project(
    project_id: str,
    data: UpdateProjectRequest,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> ProjectResponse:
    project = await db.project.find_unique(where={"id": project_id})
    if not project:
        raise NotFoundError("Project")
    await _check_workspace_access(db, project.workspaceId, user.id)

    update_data: dict = {}
    if data.name is not None:
        update_data["name"] = data.name
    if data.description is not None:
        update_data["description"] = data.description

    updated = await db.project.update(where={"id": project_id}, data=update_data)
    return ProjectResponse(
        id=updated.id,
        workspace_id=updated.workspaceId,
        name=updated.name,
        description=updated.description,
        created_at=updated.createdAt,
    )


@router.delete("/{project_id}", status_code=204)
async def delete_project(
    project_id: str,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> None:
    project = await db.project.find_unique(where={"id": project_id})
    if not project:
        raise NotFoundError("Project")
    await _check_workspace_access(db, project.workspaceId, user.id)
    await db.project.delete(where={"id": project_id})
