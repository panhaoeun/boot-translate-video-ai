"""Cloudinary object storage client."""

from __future__ import annotations

import io
import os
import re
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
        # Prefer explicit credentials — CLOUDINARY_URL often drifts and causes Invalid Signature.
        if settings.cloudinary_cloud_name and settings.cloudinary_api_key and settings.cloudinary_api_secret:
            os.environ.pop("CLOUDINARY_URL", None)
            cloudinary.config(
                cloud_name=settings.cloudinary_cloud_name,
                api_key=settings.cloudinary_api_key,
                api_secret=settings.cloudinary_api_secret,
                secure=True,
            )
            self.cloud_name = settings.cloudinary_cloud_name
        elif settings.cloudinary_url:
            cloudinary.config(cloudinary_url=settings.cloudinary_url, secure=True)
            self.cloud_name = cloudinary.config().cloud_name or settings.cloudinary_cloud_name
        else:
            cloudinary.config(secure=True)
            self.cloud_name = settings.cloudinary_cloud_name

    @property
    def bucket(self) -> str:
        return self.cloud_name

    @staticmethod
    def _public_id(key: str) -> str:
        # Cloudinary public_ids should not include a file extension.
        return re.sub(r"\.[A-Za-z0-9]+$", "", key.strip("/"))

    @staticmethod
    def _resource_type(content_type: str | None = None, key: str | None = None) -> str:
        mime = (content_type or "").lower()
        path = (key or "").lower()
        if mime.startswith("image/") or path.endswith((".jpg", ".jpeg", ".png", ".gif", ".webp")):
            return "image"
        if mime.startswith("video/") or path.endswith((".mp4", ".webm", ".mov", ".mkv")):
            return "video"
        # Cloudinary stores audio under the "video" resource type.
        if mime.startswith("audio/") or path.endswith((".wav", ".mp3", ".m4a", ".aac", ".ogg")):
            return "video"
        if mime.startswith("text/") or path.endswith((".srt", ".vtt", ".txt", ".json")):
            return "raw"
        return "raw"

    def generate_upload_url(self, key: str, content_type: str, expires: int = 3600) -> str:
        url, _ = cloudinary.utils.cloudinary_url(
            self._public_id(key),
            type="upload",
            resource_type=self._resource_type(content_type, key),
            secure=True,
        )
        return url

    def generate_download_url(self, key: str, content_type: str | None = None, expires: int = 3600) -> str:
        resource_type = self._resource_type(content_type, key)
        fmt = None
        lower = key.lower()
        for ext in ("wav", "mp3", "mp4", "webm", "jpg", "jpeg", "png", "webp"):
            if lower.endswith(f".{ext}"):
                fmt = "jpg" if ext == "jpeg" else ext
                break
        url, _ = cloudinary.utils.cloudinary_url(
            self._public_id(key),
            type="upload",
            resource_type=resource_type,
            secure=True,
            format=fmt,
        )
        return url

    def upload_bytes(self, key: str, data: bytes, content_type: str) -> dict[str, Any]:
        if not data:
            raise ValueError("Refusing to upload empty file to Cloudinary")

        resource_type = self._resource_type(content_type, key)
        public_id = self._public_id(key)
        result = cloudinary.uploader.upload(
            io.BytesIO(data),
            public_id=public_id,
            resource_type=resource_type,
            overwrite=True,
        )
        return {
            "key": key,
            "public_id": result.get("public_id", public_id),
            "bucket": self.cloud_name,
            "size": len(data),
            "secure_url": result.get("secure_url") or self.generate_download_url(key, content_type),
            "resource_type": result.get("resource_type", resource_type),
            "format": result.get("format"),
        }

    def download_bytes(self, key: str, content_type: str | None = None) -> bytes:
        url = self.generate_download_url(key, content_type)
        response = httpx.get(url, follow_redirects=True, timeout=60.0)
        response.raise_for_status()
        return response.content

    def delete_object(self, key: str) -> None:
        public_id = self._public_id(key)
        for resource_type in ("image", "video", "raw"):
            try:
                cloudinary.uploader.destroy(public_id, resource_type=resource_type)
            except Exception:
                continue

    def compose_key(self, *parts: str) -> str:
        return "/".join(p.strip("/") for p in parts if p)


_storage: StorageService | None = None


def get_storage() -> StorageService:
    global _storage
    if _storage is None:
        _storage = StorageService()
    return _storage
