"""Preenche formulários de candidatura da Gupy (destino comum de vagas do LinkedIn).

As páginas da Gupy têm formulário próprio por empresa, mas os campos-base
(nome, email, telefone, upload de currículo, carta/mensagem) seguem padrões
parecidos entre clientes da plataforma. Perguntas fora desse padrão caem no
fallback via LLM (respondidas com base no perfil e sinalizadas para revisão).
"""
import time

from playwright.sync_api import Page

from . import config, llm
from .linkedin_search import JobPosting

LABEL_TO_PROFILE = {
    "nome completo": "name",
    "nome": "name",
    "e-mail": "email",
    "email": "email",
    "telefone": "phone",
    "celular": "phone",
    "linkedin": "linkedin",
}


def apply(page: Page, job: JobPosting, profile: dict, cover_letter: str, auto_submit: bool) -> str:
    if not job.apply_url:
        return "manual_review"

    page.goto(job.apply_url, wait_until="domcontentloaded")
    time.sleep(2)

    contact = profile.get("contact", {})
    flat_profile = {**contact, "name": profile.get("name", "")}

    _fill_known_fields(page, flat_profile)
    _fill_cover_letter_field(page, cover_letter)
    _fill_unknown_questions(page, profile)
    _maybe_upload_resume(page)

    screenshot_path = config.APPLICATIONS_DIR / f"{job.job_id}_gupy.png"
    page.screenshot(path=str(screenshot_path))

    if not auto_submit:
        return "draft"

    submit_button = page.get_by_role("button", name="Enviar candidatura")
    if submit_button.count():
        submit_button.first.click()
        time.sleep(1.5)
        return "applied"
    return "manual_review"


def _fill_known_fields(page: Page, flat_profile: dict) -> None:
    for label, key in LABEL_TO_PROFILE.items():
        value = flat_profile.get(key, "")
        if not value:
            continue
        field = page.get_by_label(label, exact=False)
        if field.count():
            field.first.fill(value)


def _fill_cover_letter_field(page: Page, cover_letter: str) -> None:
    for label in ("carta de apresentação", "mensagem", "por que você"):
        field = page.get_by_label(label, exact=False)
        if field.count():
            field.first.fill(cover_letter[:2000])
            return


def _fill_unknown_questions(page: Page, profile: dict) -> None:
    """Perguntas abertas fora do padrão: responde com Claude, usando o perfil como contexto."""
    open_questions = page.locator("textarea:not([aria-label])")
    for i in range(min(open_questions.count(), 5)):
        field = open_questions.nth(i)
        if (field.input_value() or "").strip():
            continue
        label = field.get_attribute("placeholder") or ""
        if not label:
            continue
        answer = llm.ask(
            f"Pergunta do formulário de candidatura: '{label}'.\n"
            f"Responda em até 3 frases, em português, com base neste perfil: {profile.get('summary', '')}",
            max_tokens=300,
        )
        field.fill(answer)


def _maybe_upload_resume(page: Page) -> None:
    resume_path = config.DATA_DIR / "resume.docx"
    if not resume_path.exists():
        return
    file_input = page.locator("input[type='file']").first
    if file_input.count():
        file_input.set_input_files(str(resume_path))
        time.sleep(1)
