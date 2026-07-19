"""Standard API response and error schemas."""

from typing import Any, Generic, TypeVar

from pydantic import BaseModel

T = TypeVar("T")


class APIResponse(BaseModel, Generic[T]):
    success: bool = True
    message: str = ""
    data: T | None = None
    meta: dict[str, Any] | None = None


class APIError(BaseModel):
    success: bool = False
    message: str = ""
    errors: list[str] = []


def ok(data: T = None, message: str = "Success", meta: dict[str, Any] | None = None) -> APIResponse[T]:
    return APIResponse(success=True, message=message, data=data, meta=meta)


def fail(message: str = "Error", errors: list[str] | None = None) -> APIError:
    return APIError(success=False, message=message, errors=errors or [])


def paginated(
    items: list[T],
    total: int,
    page: int,
    page_size: int,
    message: str = "Success",
) -> APIResponse[list[T]]:
    return APIResponse(
        success=True,
        message=message,
        data=items,
        meta={
            "total": total,
            "page": page,
            "page_size": page_size,
            "total_pages": max(1, -(-total // page_size)) if page_size > 0 else 0,
        },
    )
