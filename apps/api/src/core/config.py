"""Application configuration."""

from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict

from src.core.env import find_root_env, load_project_env

load_project_env()

_env_files: list[str] = []
root_env = find_root_env()
if root_env:
    _env_files.append(str(root_env))
_env_files.append(".env")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=_env_files,
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "VoxStudio AI"
    app_url: str = "http://localhost:3000"
    api_url: str = "http://localhost:8000"
    debug: bool = False

    database_url: str = "postgresql://voxstudio:voxstudio@localhost:5433/voxstudio?schema=public"
    redis_url: str = "redis://localhost:6380"

    jwt_secret: str = "change-me-in-production"
    jwt_access_expire_minutes: int = 60
    jwt_refresh_expire_days: int = 7
    jwt_algorithm: str = "HS256"

    cloudinary_url: str = ""
    cloudinary_cloud_name: str = ""
    cloudinary_api_key: str = ""
    cloudinary_api_secret: str = ""
    cloudinary_folder: str = "voxstudio"

    cors_origins: str = "http://localhost:3000"

    otel_enabled: bool = False
    otel_service_name: str = "voxstudio-api"

    voxcpm_adapter: str = "stub"
    voxcpm_device: str = "auto"  # auto | cpu | cuda
    voxcpm_device_id: int = 0
    voxcpm_models_dir: str = "./models/voxcpm2-onnx"
    voxcpm_pytorch_model_dir: str = ""
    voxcpm_service_url: str = "http://localhost:8100"
    voxcpm_max_decode_len: int = 300
    voxcpm_cfg_scale: float = 2.0
    whisper_adapter: str = "stub"
    translation_adapter: str = "stub"
    face_analysis_adapter: str = "stub"
    face_analysis_enabled: bool = True

    worker_concurrency: int = 2
    worker_enqueue_url: str = "http://localhost:8101"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    settings = Settings()
    # Prisma query engine reads DATABASE_URL from the environment directly.
    import os

    os.environ.setdefault("DATABASE_URL", settings.database_url)
    return settings
