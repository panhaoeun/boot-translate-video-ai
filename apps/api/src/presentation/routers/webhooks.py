"""Webhook management routes."""

from typing import Annotated

from fastapi import APIRouter, Depends
from prisma import Prisma
from pydantic import BaseModel, Field
from uuid import uuid4
import secrets

from src.core.deps import CurrentUser, get_db

router = APIRouter(prefix="/webhooks", tags=["Webhooks"])


class CreateWebhookRequest(BaseModel):
    url: str = Field(min_length=1)
    events: list[str] = Field(min_length=1)


class WebhookResponse(BaseModel):
    id: str
    url: str
    events: list[str]
    is_active: bool
    secret: str | None = None


@router.post("", response_model=WebhookResponse, status_code=201)
async def create_webhook(
    data: CreateWebhookRequest,
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> WebhookResponse:
    secret = secrets.token_urlsafe(32)
    webhook = await db.webhook.create(
        data={"url": data.url, "events": data.events, "secret": secret}
    )
    return WebhookResponse(
        id=webhook.id,
        url=webhook.url,
        events=webhook.events,
        is_active=webhook.isActive,
        secret=secret,
    )


@router.get("", response_model=list[WebhookResponse])
async def list_webhooks(
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> list[WebhookResponse]:
    webhooks = await db.webhook.find_many()
    return [
        WebhookResponse(
            id=w.id, url=w.url, events=w.events, is_active=w.isActive
        )
        for w in webhooks
    ]
