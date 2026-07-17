"""Auth routes."""

from typing import Annotated

from fastapi import APIRouter, Depends
from prisma import Prisma

from src.application.auth.dto import (
    LoginRequest,
    RefreshRequest,
    RegisterRequest,
    TokenResponse,
    UserResponse,
)
from src.application.auth.handlers import (
    login_user,
    logout_user,
    refresh_tokens,
    register_user,
    user_to_response,
)
from src.core.deps import CurrentUser, get_db

router = APIRouter(prefix="/auth", tags=["Auth"])


@router.post("/register", response_model=TokenResponse, status_code=201)
async def register(data: RegisterRequest, db: Annotated[Prisma, Depends(get_db)]) -> TokenResponse:
    return await register_user(db, data)


@router.post("/login", response_model=TokenResponse)
async def login(data: LoginRequest, db: Annotated[Prisma, Depends(get_db)]) -> TokenResponse:
    return await login_user(db, data)


@router.post("/refresh", response_model=TokenResponse)
async def refresh(data: RefreshRequest, db: Annotated[Prisma, Depends(get_db)]) -> TokenResponse:
    return await refresh_tokens(db, data.refresh_token)


@router.post("/logout", status_code=204)
async def logout(data: RefreshRequest, db: Annotated[Prisma, Depends(get_db)]) -> None:
    await logout_user(db, data.refresh_token)


@router.get("/me", response_model=UserResponse)
async def me(user: CurrentUser) -> UserResponse:
    return user_to_response(user)
