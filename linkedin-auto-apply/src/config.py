import json
import os
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
SESSION_DIR = DATA_DIR / "session"
APPLICATIONS_DIR = DATA_DIR / "applications"
PROFILE_JSON = DATA_DIR / "profile.json"
APPLICATIONS_CSV = DATA_DIR / "applications.csv"

load_dotenv(ROOT / ".env")

ANTHROPIC_API_KEY = os.environ.get("ANTHROPIC_API_KEY", "")
ANTHROPIC_MODEL = os.environ.get("ANTHROPIC_MODEL", "claude-sonnet-5")


def load_search_config() -> dict:
    config_path = ROOT / "config" / "profile.json"
    if not config_path.exists():
        config_path = ROOT / "config" / "profile.example.json"
    with open(config_path, encoding="utf-8") as f:
        return json.load(f)


def ensure_data_dirs() -> None:
    for d in (DATA_DIR, SESSION_DIR, APPLICATIONS_DIR):
        d.mkdir(parents=True, exist_ok=True)
