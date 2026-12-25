from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

APP_VERSION = "1.0.0"
BASE_DIR = Path(__file__).resolve().parent
DEFAULT_DB_PATH = BASE_DIR / "data" / "aura_twin.db"
DEFAULT_SEED = 20261220
FRONTEND_DIST = BASE_DIR.parent / "frontend" / "dist"

DEFAULT_LLM_BASE_URL = "https://api.openai.com/v1"
DEFAULT_LLM_MODEL = "gpt-4o-mini"


@dataclass(frozen=True)
class Settings:
    db_path: Path
    seed_on_start: bool
    llm_api_key: str | None
    llm_base_url: str
    llm_model: str


def get_settings(db_path: str | os.PathLike[str] | None = None) -> Settings:
    resolved_db = Path(db_path) if db_path is not None else Path(os.environ.get("AURA_DB_PATH", str(DEFAULT_DB_PATH)))
    seed_flag = os.environ.get("AURA_SEED", "1").strip().lower()
    return Settings(
        db_path=resolved_db,
        seed_on_start=seed_flag not in {"0", "false", "no", "off"},
        llm_api_key=os.environ.get("AURA_LLM_API_KEY") or None,
        llm_base_url=os.environ.get("AURA_LLM_BASE_URL", DEFAULT_LLM_BASE_URL).rstrip("/"),
        llm_model=os.environ.get("AURA_LLM_MODEL", DEFAULT_LLM_MODEL),
    )
