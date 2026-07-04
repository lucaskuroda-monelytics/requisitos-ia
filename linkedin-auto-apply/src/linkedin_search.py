"""Busca vagas no LinkedIn Jobs e extrai os dados necessários para o pipeline.

Os seletores CSS abaixo seguem o layout do LinkedIn Jobs no momento em que este
projeto foi escrito. O LinkedIn muda o HTML com frequência — se a extração parar
de funcionar, inspecione a página (DevTools) e ajuste os seletores marcados com
`# SELETOR:`.
"""
import time
import urllib.parse
from dataclasses import dataclass, field

from playwright.sync_api import Page

SEARCH_DELAY_SECONDS = 2.5  # espaçamento entre ações para reduzir risco de detecção


@dataclass
class JobPosting:
    job_id: str
    title: str
    company: str
    location: str
    linkedin_url: str
    description: str = ""
    apply_url: str = ""
    is_easy_apply: bool = False


def build_search_url(keywords: str, location: str) -> str:
    params = {"keywords": keywords, "location": location, "f_TPR": "r604800"}  # última semana
    return "https://www.linkedin.com/jobs/search/?" + urllib.parse.urlencode(params)


def search_jobs(page: Page, keywords: list[str], location: str, max_results: int) -> list[JobPosting]:
    postings: dict[str, JobPosting] = {}

    for kw in keywords:
        if len(postings) >= max_results:
            break
        url = build_search_url(kw, location)
        page.goto(url, wait_until="domcontentloaded")
        time.sleep(SEARCH_DELAY_SECONDS)

        # SELETOR: cada card de vaga na lista de resultados
        cards = page.locator("li.jobs-search-results__list-item, div.job-card-container")
        count = min(cards.count(), max_results * 2)

        for i in range(count):
            if len(postings) >= max_results:
                break
            card = cards.nth(i)
            try:
                link = card.locator("a.job-card-list__title, a.job-card-container__link").first
                href = link.get_attribute("href") or ""
                job_id = _extract_job_id(href)
                if not job_id or job_id in postings:
                    continue
                title = (link.inner_text() or "").strip()
                company = (card.locator("span.job-card-container__primary-description, .job-card-container__company-name").first.inner_text() or "").strip()
                loc = (card.locator("li.job-card-container__metadata-item").first.inner_text() or "").strip()
                postings[job_id] = JobPosting(
                    job_id=job_id,
                    title=title,
                    company=company,
                    location=loc,
                    linkedin_url=f"https://www.linkedin.com/jobs/view/{job_id}/",
                )
            except Exception:
                continue  # card com layout inesperado — ignora e segue

    return list(postings.values())[:max_results]


def _extract_job_id(href: str) -> str:
    for part in href.split("/"):
        if part.isdigit():
            return part
    return ""


def enrich_job_details(page: Page, job: JobPosting) -> JobPosting:
    """Abre a página da vaga para pegar descrição completa e detectar Easy Apply."""
    page.goto(job.linkedin_url, wait_until="domcontentloaded")
    time.sleep(SEARCH_DELAY_SECONDS)

    # SELETOR: corpo da descrição da vaga
    desc_locator = page.locator("div.jobs-description__content, div.jobs-box__html-content").first
    job.description = (desc_locator.inner_text() if desc_locator.count() else "").strip()

    # SELETOR: botão principal de candidatura
    apply_button = page.locator("button.jobs-apply-button").first
    if apply_button.count():
        label = (apply_button.inner_text() or "").lower()
        job.is_easy_apply = "candidatura simplificada" in label or "easy apply" in label
        if not job.is_easy_apply:
            # Vaga externa: o botão normalmente abre uma nova aba com o site de destino
            job.apply_url = apply_button.get_attribute("href") or ""

    return job
