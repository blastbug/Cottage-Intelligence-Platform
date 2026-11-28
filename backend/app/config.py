"""Runtime configuration, read from environment variables / the repo-root .env file."""

from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path

from dotenv import load_dotenv
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT_DIR = Path(__file__).resolve().parents[2]
BACKEND_DIR = Path(__file__).resolve().parents[1]

load_dotenv(ROOT_DIR / ".env")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(extra="ignore")

    # Project defaults
    our_domain: str = "myowncottage.ca"
    our_brand: str = "My Own Cottage"

    # Storage
    database_url: str = f"sqlite:///{(BACKEND_DIR / 'data' / 'cottage.db').as_posix()}"

    # AI reasoning (Claude API)
    anthropic_model: str = "claude-opus-5-5"
    ai_enabled: bool | None = None  # None = auto-detect from credentials in the environment

    # Licensed SERP / keyword data (optional)
    dataforseo_login: str = ""
    dataforseo_password: str = ""

    # Crawler
    crawler_user_agent: str = "CottageGrowthBot/0.1 (competitive research prototype)"
    crawler_concurrency: int = 4
    crawler_delay_seconds: float = 0.3
    crawler_timeout_seconds: float = 15.0

    # API
    cors_origins: str = "http://localhost:3001,http://127.0.0.1:3001,http://localhost:3000,http://127.0.0.1:3000"

    @property
    def ai_available(self) -> bool:
        if self.ai_enabled is not None:
            return self.ai_enabled
        return bool(os.environ.get("ANTHROPIC_API_KEY") or os.environ.get("ANTHROPIC_AUTH_TOKEN"))

    @property
    def dataforseo_available(self) -> bool:
        return bool(self.dataforseo_login and self.dataforseo_password)

    @property
    def serp_provider(self) -> str:
        if self.dataforseo_available:
            return "dataforseo"
        if self.ai_available:
            return "claude_web_search"
        return "none"


@lru_cache
def get_settings() -> Settings:
    return Settings()
