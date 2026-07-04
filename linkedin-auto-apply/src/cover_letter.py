"""Gera uma carta de apresentação personalizada por vaga usando Claude."""
from . import config, llm
from .linkedin_search import JobPosting

SYSTEM = (
    "Você escreve cartas de apresentação executivas, diretas e específicas para cada "
    "vaga, sem clichês genéricos. Use apenas fatos presentes no perfil do candidato — "
    "não invente números ou experiências."
)

PROMPT_TEMPLATE = """\
Escreva uma carta de apresentação (4-6 parágrafos curtos, em português, tom executivo)
para a vaga abaixo, usando o perfil do candidato como base. Conecte 2-3 conquistas
quantificadas do candidato diretamente aos requisitos da vaga. Termine com uma chamada
para uma conversa.

PERFIL:
Nome: {name}
Resumo: {summary}
Conquistas: {achievements}
Experiência recente: {experience}

VAGA:
Título: {title}
Empresa: {company}
Descrição: {description}
"""


def generate(profile: dict, job: JobPosting) -> str:
    experience = "; ".join(
        f"{e.get('title')} @ {e.get('company')} ({e.get('period')})"
        for e in profile.get("experience", [])[:3]
    )
    prompt = PROMPT_TEMPLATE.format(
        name=profile.get("name", ""),
        summary=profile.get("summary", ""),
        achievements="; ".join(profile.get("achievements_for_pitch", [])),
        experience=experience,
        title=job.title,
        company=job.company,
        description=job.description[:4000],
    )
    letter = llm.ask(prompt, system=SYSTEM, max_tokens=1200)
    _save(job, letter)
    return letter


def _save(job: JobPosting, letter: str) -> None:
    config.ensure_data_dirs()
    safe_name = f"{job.job_id}_{job.company}".replace("/", "_").replace(" ", "_")
    path = config.APPLICATIONS_DIR / f"{safe_name}_carta.txt"
    path.write_text(letter, encoding="utf-8")
