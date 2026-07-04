"""Orquestra o pipeline: busca -> matching -> carta -> candidatura -> log."""
import argparse
import json
import sys
import time

from playwright.sync_api import sync_playwright

from . import apply_router, config, cover_letter, gupy_apply, linkedin_easy_apply, linkedin_search, matcher, tracker
from .apply_router import ApplyTarget
from .browser import is_logged_in, launch_context

HANDLERS = {
    ApplyTarget.LINKEDIN_EASY_APPLY: linkedin_easy_apply.apply,
    ApplyTarget.GUPY: gupy_apply.apply,
}


def parse_args() -> argparse.Namespace:
    search_cfg = config.load_search_config()
    parser = argparse.ArgumentParser(description="Pipeline de candidatura automática a vagas")
    parser.add_argument("--keywords", nargs="+", default=search_cfg.get("keywords", []))
    parser.add_argument("--location", default=search_cfg.get("location", "Brazil"))
    parser.add_argument("--max-results", type=int, default=search_cfg.get("max_results_per_run", 20))
    parser.add_argument("--min-score", type=int, default=search_cfg.get("min_match_score", 70))
    parser.add_argument("--auto-submit", action="store_true", help="Envia de fato as candidaturas (padrão: só rascunho)")
    parser.add_argument("--only-reviewed", action="store_true", help="Só envia vagas marcadas 'approved' no tracker")
    return parser.parse_args()


def load_profile() -> dict:
    if not config.PROFILE_JSON.exists():
        sys.exit("Perfil não encontrado. Rode antes: python -m src.profile_loader")
    return json.loads(config.PROFILE_JSON.read_text(encoding="utf-8"))


def run(args: argparse.Namespace) -> None:
    profile = load_profile()
    config.ensure_data_dirs()

    with sync_playwright() as p:
        context = launch_context(p, headless=False)
        if not is_logged_in(context):
            sys.exit("Sessão do LinkedIn não encontrada/expirada. Rode: python -m src.browser --login")

        page = context.new_page()
        print(f"Buscando vagas: {args.keywords} em {args.location}...")
        jobs = linkedin_search.search_jobs(page, args.keywords, args.location, args.max_results)
        print(f"{len(jobs)} vagas encontradas. Avaliando aderência...")

        for job in jobs:
            if tracker.already_processed(job.job_id):
                print(f"[skip] {job.title} @ {job.company} já processada antes.")
                continue

            if args.only_reviewed and tracker.status_of(job.job_id) != "approved":
                continue

            linkedin_search.enrich_job_details(page, job)
            score_result = matcher.score_job(profile, job)
            score = score_result.get("score", 0)

            if score < args.min_score:
                tracker.record(job.job_id, job.title, job.company, job.linkedin_url, score, "below_threshold")
                print(f"[descartada] {job.title} @ {job.company} — score {score}")
                continue

            print(f"[match {score}] {job.title} @ {job.company} — gerando carta...")
            letter = cover_letter.generate(profile, job)

            target = apply_router.route(job)
            handler = HANDLERS.get(target)
            if handler is None:
                tracker.record(job.job_id, job.title, job.company, job.linkedin_url, score, "manual_review")
                print(f"  destino desconhecido (não é LinkedIn Easy Apply nem Gupy) -> revisão manual")
                continue

            status = handler(page, job, profile, letter, auto_submit=args.auto_submit)
            tracker.record(job.job_id, job.title, job.company, job.linkedin_url, score, status)
            print(f"  -> {status}")
            time.sleep(3)  # espaçamento entre candidaturas

        context.close()

    print(f"\nLog completo em {config.APPLICATIONS_CSV}")
    print(f"Rascunhos e cartas em {config.APPLICATIONS_DIR}")


if __name__ == "__main__":
    run(parse_args())
