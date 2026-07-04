"""Log de candidaturas em CSV — evita reprocessar/duplicar a mesma vaga."""
import csv
from datetime import datetime, timezone

from . import config

FIELDNAMES = ["job_id", "title", "company", "url", "score", "status", "timestamp"]


def _ensure_file() -> None:
    config.ensure_data_dirs()
    if not config.APPLICATIONS_CSV.exists():
        with open(config.APPLICATIONS_CSV, "w", newline="", encoding="utf-8") as f:
            csv.DictWriter(f, fieldnames=FIELDNAMES).writeheader()


def already_processed(job_id: str) -> bool:
    _ensure_file()
    with open(config.APPLICATIONS_CSV, encoding="utf-8") as f:
        return any(row["job_id"] == job_id for row in csv.DictReader(f))


def status_of(job_id: str) -> str | None:
    _ensure_file()
    with open(config.APPLICATIONS_CSV, encoding="utf-8") as f:
        for row in csv.DictReader(f):
            if row["job_id"] == job_id:
                return row["status"]
    return None


def record(job_id: str, title: str, company: str, url: str, score: float, status: str) -> None:
    _ensure_file()
    with open(config.APPLICATIONS_CSV, "a", newline="", encoding="utf-8") as f:
        csv.DictWriter(f, fieldnames=FIELDNAMES).writerow(
            {
                "job_id": job_id,
                "title": title,
                "company": company,
                "url": url,
                "score": score,
                "status": status,
                "timestamp": datetime.now(timezone.utc).isoformat(),
            }
        )
