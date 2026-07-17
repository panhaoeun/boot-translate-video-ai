"""Billing and credits routes (Phase 5 scaffold)."""

from typing import Annotated

from fastapi import APIRouter, Depends
from prisma import Prisma
from pydantic import BaseModel

from src.core.deps import CurrentUser, get_db

router = APIRouter(prefix="/billing", tags=["Billing"])


class CreditBalanceResponse(BaseModel):
    balance: int
    user_id: str


class CreditTransactionResponse(BaseModel):
    id: str
    amount: int
    type: str
    description: str | None


@router.get("/credits", response_model=CreditBalanceResponse)
async def get_credits(
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> CreditBalanceResponse:
    transactions = await db.creditledger.find_many(where={"userId": user.id})
    balance = sum(t.amount for t in transactions)
    return CreditBalanceResponse(balance=balance, user_id=user.id)


@router.get("/credits/history", response_model=list[CreditTransactionResponse])
async def credit_history(
    user: CurrentUser,
    db: Annotated[Prisma, Depends(get_db)],
) -> list[CreditTransactionResponse]:
    transactions = await db.creditledger.find_many(
        where={"userId": user.id},
        order={"createdAt": "desc"},
        take=50,
    )
    return [
        CreditTransactionResponse(
            id=t.id, amount=t.amount, type=t.type, description=t.description
        )
        for t in transactions
    ]


@router.post("/checkout")
async def create_checkout(user: CurrentUser) -> dict:
    """Stripe checkout placeholder for Phase 5."""
    return {
        "status": "not_configured",
        "message": "Configure STRIPE_SECRET_KEY to enable billing",
    }
