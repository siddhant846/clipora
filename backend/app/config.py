from __future__ import annotations

from pathlib import Path
from typing import List

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application configuration loaded from environment variables or .env."""

    APP_NAME: str = "Clipora"
    ENV: str = "development"
    HOST: str = "0.0.0.0"
    PORT: int = 8000

    ALLOWED_ORIGINS: str = (
        "http://localhost:5173,http://127.0.0.1:5173,"
        "http://localhost:5174,http://127.0.0.1:5174,"
        "https://clipora-studio-live.web.app,https://clipora-studio-live.firebaseapp.com"
    )

    MAX_FILE_SIZE_MB: int = 500
    MAX_VIDEO_DURATION_SECONDS: int = 3600
    MAX_CONCURRENT_JOBS: int = 3
    PROCESS_TIMEOUT_SECONDS: int = 300
    TEMP_RETENTION_SECONDS: int = 1800

    RATE_LIMIT_REQUESTS: int = 30
    RATE_LIMIT_WINDOW_SECONDS: int = 60

    WHISPER_MODEL: str = "base"

    BASE_DIR: Path = Path(__file__).resolve().parent.parent
    TEMP_DIR: Path = BASE_DIR / "app" / "temp"

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def allowed_origins_list(self) -> List[str]:
        return [o.strip() for o in self.ALLOWED_ORIGINS.split(",") if o.strip()]

    @property
    def max_file_size_bytes(self) -> int:
        return self.MAX_FILE_SIZE_MB * 1024 * 1024


settings = Settings()
settings.TEMP_DIR.mkdir(parents=True, exist_ok=True)

