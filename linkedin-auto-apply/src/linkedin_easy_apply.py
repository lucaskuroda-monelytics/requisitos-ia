"""Preenche o modal 'Easy Apply' do LinkedIn.

Fluxo: abre o modal, percorre os steps preenchendo campos de texto reconhecidos a
partir do perfil (telefone, anos de experiência, etc.), anexa o currículo quando
pedido, e para no step de revisão. Em modo dry-run, salva um screenshot do estado
final e NÃO clica em enviar. Com --auto-submit, clica em enviar.
"""
import time

from playwright.sync_api import Page

from . import config
from .linkedin_search import JobPosting

FIELD_HINTS = {
    "telefone": "phone",
    "phone": "phone",
    "email": "email",
    "anos de experiência": "years_experience",
    "years of experience": "years_experience",
}


def apply(page: Page, job: JobPosting, profile: dict, cover_letter: str, auto_submit: bool) -> str:
    page.goto(job.linkedin_url, wait_until="domcontentloaded")
    time.sleep(1.5)

    # SELETOR: botão que abre o modal de candidatura simplificada
    apply_button = page.locator("button.jobs-apply-button").first
    if not apply_button.count():
        return "manual_review"
    apply_button.click()
    time.sleep(1.5)

    resume_path = config.DATA_DIR / "resume.docx"
    _maybe_upload_resume(page, resume_path)
    _fill_text_steps(page, profile, cover_letter)

    screenshot_path = config.APPLICATIONS_DIR / f"{job.job_id}_easyapply.png"
    page.screenshot(path=str(screenshot_path))

    if not auto_submit:
        _close_without_submitting(page)
        return "draft"

    return _submit(page)


def _maybe_upload_resume(page: Page, resume_path) -> None:
    if not resume_path.exists():
        return
    file_input = page.locator("input[type='file']").first
    if file_input.count():
        file_input.set_input_files(str(resume_path))
        time.sleep(1)


def _fill_text_steps(page: Page, profile: dict, cover_letter: str) -> None:
    """Percorre até 5 steps do modal, preenchendo campos reconhecíveis e avançando."""
    for _ in range(5):
        # Campo de texto livre tipo "carta de apresentação" / mensagem ao recrutador
        textarea = page.locator("textarea").first
        if textarea.count() and not (textarea.input_value() or "").strip():
            textarea.fill(cover_letter[:1400])

        for label_text, profile_key in FIELD_HINTS.items():
            inputs = page.get_by_label(label_text, exact=False)
            if inputs.count():
                value = str(profile.get(profile_key, profile.get("contact", {}).get(profile_key, "")))
                if value:
                    inputs.first.fill(value)

        next_button = page.locator(
            "button[aria-label='Continue to next step'], button[aria-label='Review your application']"
        ).first
        if not next_button.count():
            break
        next_button.click()
        time.sleep(1.2)


def _close_without_submitting(page: Page) -> None:
    close_button = page.locator("button[aria-label='Dismiss']").first
    if close_button.count():
        close_button.click()
        time.sleep(0.5)
        save_button = page.locator("button[data-control-name='save_application_btn']").first
        if save_button.count():
            save_button.click()


def _submit(page: Page) -> str:
    submit_button = page.locator("button[aria-label='Submit application']").first
    if submit_button.count():
        submit_button.click()
        time.sleep(1.5)
        return "applied"
    return "manual_review"
