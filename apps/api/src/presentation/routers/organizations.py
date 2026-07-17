"""Organization and workspace DTOs and handlers."""

import re
from typing import Annotated

from fastapi import APIRouter, Depends
from prisma import Prisma
from pydantic import BaseModel, Field

from src.core.deps import CurrentUser, get_db
from src.core.exceptions import ForbiddenError, NotFoundError

router = APIRouter(prefix="/organizations", tags=["Organizations"])


class CreateOrganizationRequest(BaseModel):
    name: str = Field(min_length=1, max_length=255)


class OrganizationResponse(BaseModel):
    id: str
    name: str
    slug: str
    owner_id: str


class CreateWorkspaceRequest(BaseModel):
    name: str = Field(min_length=1, max_length=255)


class WorkspaceResponse(BaseModel):
    id: str
    name: str
    slug: str
    organization_id: str


def _slugify(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    return slug or "org"


@router.post("", response_model=OrganizationResponse, status_code=201)
async def create_organization(
    data: CreateOrganizationRequest,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> OrganizationResponse:
    slug = _slugify(data.name)
    org = await db.organization.create(
        data={"name": data.name, "slug": slug, "ownerId": user.id}
    )
    await db.workspace.create(
        data={"name": "Default", "slug": "default", "organizationId": org.id}
    )
    return OrganizationResponse(id=org.id, name=org.name, slug=org.slug, owner_id=org.ownerId)


@router.get("", response_model=list[OrganizationResponse])
async def list_organizations(
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> list[OrganizationResponse]:
    orgs = await db.organization.find_many(where={"ownerId": user.id})
    return [
        OrganizationResponse(id=o.id, name=o.name, slug=o.slug, owner_id=o.ownerId) for o in orgs
    ]


@router.post("/{org_id}/workspaces", response_model=WorkspaceResponse, status_code=201)
async def create_workspace(
    org_id: str,
    data: CreateWorkspaceRequest,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> WorkspaceResponse:
    org = await db.organization.find_unique(where={"id": org_id})
    if not org:
        raise NotFoundError("Organization")
    if org.ownerId != user.id:
        raise ForbiddenError()

    slug = _slugify(data.name)
    ws = await db.workspace.create(
        data={"name": data.name, "slug": slug, "organizationId": org_id}
    )
    return WorkspaceResponse(
        id=ws.id, name=ws.name, slug=ws.slug, organization_id=ws.organizationId
    )


@router.get("/{org_id}/workspaces", response_model=list[WorkspaceResponse])
async def list_workspaces(
    org_id: str,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> list[WorkspaceResponse]:
    org = await db.organization.find_unique(where={"id": org_id})
    if not org:
        raise NotFoundError("Organization")
    if org.ownerId != user.id:
        raise ForbiddenError()

    workspaces = await db.workspace.find_many(where={"organizationId": org_id})
    return [
        WorkspaceResponse(id=w.id, name=w.name, slug=w.slug, organization_id=w.organizationId)
        for w in workspaces
    ]
