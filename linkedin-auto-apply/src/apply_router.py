"""Decide para qual handler de candidatura mandar a vaga."""
from enum import Enum

from .linkedin_search import JobPosting


class ApplyTarget(Enum):
    LINKEDIN_EASY_APPLY = "linkedin_easy_apply"
    GUPY = "gupy"
    MANUAL_REVIEW = "manual_review"


def route(job: JobPosting) -> ApplyTarget:
    if job.is_easy_apply:
        return ApplyTarget.LINKEDIN_EASY_APPLY
    if "gupy.io" in (job.apply_url or ""):
        return ApplyTarget.GUPY
    return ApplyTarget.MANUAL_REVIEW
