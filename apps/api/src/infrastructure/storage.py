"""Cloudinary object storage client."""

import io
from typing import Any

import cloudinary
import cloudinary.api
import cloudinary.uploader
import cloudinary.utils
import httpx

from src.core.config import get_settings


class StorageService:
    def __init__(self) -> None:
        settings = get_settings()
        cloudinary.config(
            cloud_name=settings.cloudinary_cloud_name,
            api_key=settings.cloudinary_api_key,
            api_secret=settings.cloudinary_api_secret,
            secure=True,
        )
        self.cloud_name = settings.cloudinary_cloud_name

    @property
    def bucket(self) -> str:
        return self.cloud_name

    def generate_upload_url(self, key: str, content_type: str, expires: int = 3600) -> str:
        url, _ = cloudinary.utils.cloudinary_url(
            key, type="upload", resource_type="auto", secure=True
        )
        return url

    def generate_download_url(self, key: str, expires: int = 3600) -> str:
        url, _ = cloudinary.utils.cloudinary_url(
            key, type="upload", resource_type="auto", secure=True
        )
        return url

    def upload_bytes(self, key: str, data: bytes, content_type: str) -> dict[str, Any]:
        result = cloudinary.uploader.upload(
            io.BytesIO(data),
            public_id=key,
            resource_type="auto",
        )
        return {"key": key, "bucket": self.cloud_name, "size": len(data)}

    def download_bytes(self, key: str) -> bytes:
        url, _ = cloudinary.utils.cloudinary_url(
            key, type="upload", resource_type="auto", secure=True
        )
        response = httpx.get(url, follow_redirects=True)
        response.raise_for_status()
        return response.content

    def delete_object(self, key: str) -> None:
        cloudinary.uploader.destroy(key)

    def compose_key(self, *parts: str) -> str:
        return "/".join(p.strip("/") for p in parts if p)


_storage: StorageService | None = None


def get_storage() -> StorageService:
    global _storage
    if _storage is None:
        _storage = StorageService()
    return _storage
