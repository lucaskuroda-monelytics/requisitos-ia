"""Sessão de navegador persistente (Playwright) reaproveitada entre execuções.

O login é sempre manual: abrimos o Chromium, você entra com seu usuário/senha e
resolve 2FA/captcha normalmente, e a sessão fica salva em data/session/ para as
próximas execuções não precisarem logar de novo.
"""
import argparse
import time

from playwright.sync_api import BrowserContext, sync_playwright

from . import config

LINKEDIN_LOGIN_URL = "https://www.linkedin.com/login"
LINKEDIN_FEED_URL = "https://www.linkedin.com/feed/"


def launch_context(playwright, headless: bool = False) -> BrowserContext:
    config.ensure_data_dirs()
    return playwright.chromium.launch_persistent_context(
        user_data_dir=str(config.SESSION_DIR),
        headless=headless,
        viewport={"width": 1280, "height": 900},
    )


def is_logged_in(context: BrowserContext) -> bool:
    page = context.new_page()
    try:
        page.goto(LINKEDIN_FEED_URL, wait_until="domcontentloaded", timeout=15000)
        logged_in = "/login" not in page.url and "/checkpoint" not in page.url
        return logged_in
    finally:
        page.close()


def interactive_login() -> None:
    with sync_playwright() as p:
        context = launch_context(p, headless=False)
        if is_logged_in(context):
            print("Já existe uma sessão logada salva em data/session/.")
            context.close()
            return

        page = context.new_page()
        page.goto(LINKEDIN_LOGIN_URL)
        print("Faça login manualmente na janela do navegador (inclusive 2FA se pedir).")
        print("Aguardando você chegar ao feed do LinkedIn (até 5 minutos)...")

        deadline = time.time() + 300
        while time.time() < deadline:
            if "/feed" in page.url:
                print("Login detectado. Sessão salva em data/session/.")
                break
            time.sleep(2)
        else:
            print("Tempo esgotado esperando o login. Rode novamente quando estiver pronto.")

        context.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--login", action="store_true", help="Abre o navegador para login manual")
    args = parser.parse_args()
    if args.login:
        interactive_login()
    else:
        parser.print_help()
