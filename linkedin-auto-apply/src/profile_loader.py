"""Lê o currículo + perfil do LinkedIn e monta um perfil estruturado via Claude."""
import json
from pathlib import Path

from . import config, llm

SYSTEM = (
    "Você extrai dados de currículos e perfis profissionais e devolve um perfil "
    "estruturado, fiel ao conteúdo fornecido (não invente experiências, empresas ou "
    "números que não estejam no texto)."
)

PROMPT_TEMPLATE = """\
Monte um perfil profissional estruturado a partir do currículo e do perfil do LinkedIn
abaixo. Use JSON com este formato:

{{
  "name": "",
  "headline": "",
  "location": "",
  "contact": {{"email": "", "phone": "", "linkedin": ""}},
  "target_roles": ["..."],
  "years_experience": 0,
  "summary": "",
  "core_skills": ["..."],
  "experience": [
    {{"company": "", "title": "", "period": "", "highlights": ["..."]}}
  ],
  "education": ["..."],
  "languages": ["..."],
  "achievements_for_pitch": ["..."]
}}

`achievements_for_pitch` deve ter 4-6 conquistas quantificadas (números/percentuais)
prontas para serem citadas em cartas de apresentação.

=== CURRÍCULO ===
{resume}

=== PERFIL LINKEDIN ===
{linkedin}
"""


def _read_text_file(path: Path) -> str:
    suffix = path.suffix.lower()
    if suffix == ".docx":
        import docx

        doc = docx.Document(str(path))
        parts = [p.text for p in doc.paragraphs if p.text.strip()]
        for table in doc.tables:
            for row in table.rows:
                parts.append(" | ".join(c.text for c in row.cells))
        return "\n".join(parts)
    if suffix == ".pdf":
        from pypdf import PdfReader

        reader = PdfReader(str(path))
        return "\n".join(page.extract_text() or "" for page in reader.pages)
    return path.read_text(encoding="utf-8")


def find_resume_file() -> Path:
    for name in ("resume.docx", "resume.pdf", "resume.txt"):
        candidate = config.DATA_DIR / name
        if candidate.exists():
            return candidate
    raise FileNotFoundError(
        f"Coloque seu currículo em {config.DATA_DIR}/resume.docx (ou .pdf/.txt)."
    )


def build_profile() -> dict:
    config.ensure_data_dirs()
    resume_text = _read_text_file(find_resume_file())

    linkedin_path = config.DATA_DIR / "linkedin_profile.txt"
    linkedin_text = (
        linkedin_path.read_text(encoding="utf-8")
        if linkedin_path.exists()
        else "(não fornecido — use apenas o currículo)"
    )

    prompt = PROMPT_TEMPLATE.format(resume=resume_text, linkedin=linkedin_text)
    profile = llm.ask_json(prompt, system=SYSTEM, max_tokens=3000)

    config.PROFILE_JSON.write_text(json.dumps(profile, indent=2, ensure_ascii=False), encoding="utf-8")
    return profile


if __name__ == "__main__":
    profile = build_profile()
    print(f"Perfil salvo em {config.PROFILE_JSON}")
    print(json.dumps(profile, indent=2, ensure_ascii=False))
