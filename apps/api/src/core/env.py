"""Load monorepo root .env into process environment."""

from pathlib import Path

from dotenv import load_dotenv


def find_root_env() -> Path | None:
    for parent in Path(__file__).resolve().parents:
        env_file = parent / ".env"
        if env_file.is_file():
            return env_file
    return None


def load_project_env() -> None:
    env_file = find_root_env()
    if env_file:
        load_dotenv(env_file, override=False)
