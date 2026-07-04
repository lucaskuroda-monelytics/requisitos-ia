from anthropic import Anthropic

from . import config

_client = None


def client() -> Anthropic:
    global _client
    if _client is None:
        if not config.ANTHROPIC_API_KEY:
            raise RuntimeError("ANTHROPIC_API_KEY não definido. Configure o arquivo .env.")
        _client = Anthropic(api_key=config.ANTHROPIC_API_KEY)
    return _client


def ask(prompt: str, system: str = "", max_tokens: int = 2000) -> str:
    response = client().messages.create(
        model=config.ANTHROPIC_MODEL,
        max_tokens=max_tokens,
        system=system or "You are a helpful assistant.",
        messages=[{"role": "user", "content": prompt}],
    )
    return "".join(block.text for block in response.content if block.type == "text").strip()


def ask_json(prompt: str, system: str = "", max_tokens: int = 2000) -> dict:
    import json
    import re

    raw = ask(prompt + "\n\nResponda APENAS com JSON válido, sem texto extra.", system, max_tokens)
    match = re.search(r"\{.*\}", raw, re.DOTALL)
    if not match:
        raise ValueError(f"Resposta do modelo não contém JSON: {raw[:200]}")
    return json.loads(match.group(0))
