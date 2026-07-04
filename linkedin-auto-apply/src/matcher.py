"""Pontua a aderência entre uma vaga e o perfil do candidato usando Claude."""
from . import llm
from .linkedin_search import JobPosting

SYSTEM = (
    "Você é um recrutador sênior avaliando o quão aderente uma vaga é ao perfil de um "
    "candidato. Seja criterioso: um perfil executivo (Head/Diretor) não é aderente a "
    "vagas júnior/pleno, e vice-versa."
)

PROMPT_TEMPLATE = """\
PERFIL DO CANDIDATO:
{profile_summary}

VAGA:
Título: {title}
Empresa: {company}
Descrição: {description}

Avalie a aderência de 0 a 100 e responda em JSON:
{{"score": 0, "reasoning": "", "seniority_match": true}}
"""


def score_job(profile: dict, job: JobPosting) -> dict:
    profile_summary = (
        f"Cargo-alvo: {', '.join(profile.get('target_roles', []))}\n"
        f"Resumo: {profile.get('summary', '')}\n"
        f"Skills: {', '.join(profile.get('core_skills', []))}\n"
        f"Anos de experiência: {profile.get('years_experience', '')}"
    )
    prompt = PROMPT_TEMPLATE.format(
        profile_summary=profile_summary,
        title=job.title,
        company=job.company,
        description=job.description[:4000],
    )
    return llm.ask_json(prompt, system=SYSTEM, max_tokens=500)


def rank_jobs(profile: dict, jobs: list[JobPosting], min_score: int) -> list[tuple[JobPosting, dict]]:
    scored = []
    for job in jobs:
        try:
            result = score_job(profile, job)
        except Exception as exc:
            result = {"score": 0, "reasoning": f"erro ao avaliar: {exc}", "seniority_match": False}
        if result.get("score", 0) >= min_score:
            scored.append((job, result))
    scored.sort(key=lambda pair: pair[1].get("score", 0), reverse=True)
    return scored
