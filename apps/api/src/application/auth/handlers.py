"""Auth command handlers."""

from datetime import UTC, datetime, timedelta

from prisma import Prisma
from prisma.models import User

from src.application.auth.dto import LoginRequest, RegisterRequest, TokenResponse, UserResponse
from src.core.config import get_settings
from src.core.exceptions import ConflictError, UnauthorizedError
from src.core.security import (
    create_access_token,
    create_refresh_token,
    hash_password,
    verify_password,
)


def user_to_response(user: User) -> UserResponse:
    return UserResponse(
        id=user.id,
        email=user.email,
        name=user.name,
        avatar_url=user.avatarUrl,
        role=user.role,
    )


async def register_user(db: Prisma, data: RegisterRequest) -> TokenResponse:
    existing = await db.user.find_unique(where={"email": data.email})
    if existing:
        raise ConflictError("Email already registered")

    user = await db.user.create(
        data={
            "email": data.email,
            "passwordHash": hash_password(data.password),
            "name": data.name,
        }
    )

    return await _create_session(db, user)


async def login_user(db: Prisma, data: LoginRequest) -> TokenResponse:
    user = await db.user.find_unique(where={"email": data.email})
    if not user or not verify_password(data.password, user.passwordHash):
        raise UnauthorizedError("Invalid email or password")

    if not user.isActive:
        raise UnauthorizedError("Account is inactive")

    return await _create_session(db, user)


async def refresh_tokens(db: Prisma, refresh_token: str) -> TokenResponse:
    session = await db.session.find_unique(where={"refreshToken": refresh_token})
    if not session:
        raise UnauthorizedError("Invalid refresh token")

    expires_at = session.expiresAt
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=UTC)
    else:
        expires_at = expires_at.astimezone(UTC)

    if expires_at < datetime.now(UTC):
        await db.session.delete_many(where={"id": session.id})
        raise UnauthorizedError("Refresh token expired")

    user = await db.user.find_unique(where={"id": session.userId})
    if not user or not user.isActive:
        raise UnauthorizedError("User not found")

    # Rotate refresh token; ignore if another request already deleted this session.
    await db.session.delete_many(where={"id": session.id})
    return await _create_session(db, user)


async def logout_user(db: Prisma, refresh_token: str) -> None:
    await db.session.delete_many(where={"refreshToken": refresh_token})


async def _create_session(db: Prisma, user: User) -> TokenResponse:
    settings = get_settings()
    refresh = create_refresh_token()
    expires_at = datetime.now(UTC) + timedelta(days=settings.jwt_refresh_expire_days)

    await db.session.create(
        data={
            "userId": user.id,
            "refreshToken": refresh,
            "expiresAt": expires_at,
        }
    )

    access = create_access_token(user.id, {"email": user.email, "role": user.role})
    return TokenResponse(access_token=access, refresh_token=refresh)
