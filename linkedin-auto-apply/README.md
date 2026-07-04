# LinkedIn Auto-Apply

Sistema simples para: (1) ler seu currículo + perfil do LinkedIn, (2) buscar vagas no
LinkedIn Jobs aderentes ao seu perfil, (3) gerar uma carta de apresentação personalizada
por vaga com a Claude API, e (4) preencher automaticamente a candidatura — seja o
"Easy Apply" nativo do LinkedIn, seja um formulário da Gupy para onde a vaga redireciona.

> Projeto isolado dentro deste repositório (ver nota em `../README.md`). Não tem relação
> com o projeto de documentação de requisitos de agentes de IA.

## Aviso importante (leia antes de rodar)

- **Automatizar ações no LinkedIn viola os Termos de Uso da plataforma** (proíbem bots e
  scraping). Isso pode levar à suspensão da sua conta. Use por sua conta e risco, com
  volume baixo e no seu próprio perfil.
- LinkedIn e Gupy têm proteções anti-automação (captcha, 2FA, detecção de comportamento).
  Este projeto **não tenta contornar captcha/2FA** — quando aparecerem, o script pausa e
  pede para você resolver manualmente na janela do navegador.
- Por padrão o sistema roda em **modo `dry-run`**: ele navega, identifica a vaga, preenche
  o formulário e gera a carta de apresentação, mas **não clica em "Enviar"**. Você revisa
  o rascunho em `data/applications/` e decide se aplica. Para enviar de fato, use
  `--auto-submit` (por sua conta e risco).
- Seus dados pessoais (CV, perfil, sessão de login, cartas geradas, log de candidaturas)
  ficam todos em `data/`, que está no `.gitignore` — nada disso é versionado no git.

## Como funciona

```
CV + perfil LinkedIn ──▶ profile_loader.py ──▶ data/profile.json (perfil estruturado)
                                                        │
                                                        ▼
                                  linkedin_search.py (Playwright, sessão logada)
                                                        │
                                                        ▼
                                   matcher.py (Claude API: score de aderência 0-100)
                                                        │
                                     filtra vagas acima do score mínimo
                                                        ▼
                              cover_letter.py (Claude API: carta personalizada por vaga)
                                                        │
                                                        ▼
                       apply_router.py detecta destino: LinkedIn Easy Apply | Gupy | outro
                                       │                              │
                          linkedin_easy_apply.py              gupy_apply.py
                                       │                              │
                                       └──────────────┬───────────────┘
                                                       ▼
                                    tracker.py (data/applications.csv, evita duplicar)
```

Vagas que caem em "outro" (site interno desconhecido) são registradas no tracker com
status `manual_review` — o formulário é aberto no navegador para você preencher, mas o
script não tenta adivinhar um formulário que nunca viu.

## Setup

```bash
cd linkedin-auto-apply
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
playwright install chromium

cp .env.example .env            # preencha ANTHROPIC_API_KEY
cp config/profile.example.json config/profile.json   # ajuste filtros de busca
```

Coloque seu currículo (docx/pdf/txt) em `data/resume.docx` e um export em texto do seu
perfil do LinkedIn (copiar e colar a página "Sobre/Experiência" é suficiente) em
`data/linkedin_profile.txt`. Nenhum dos dois é versionado.

## Uso

```bash
# 1) Gera o perfil estruturado a partir do CV + LinkedIn (uma vez, ou quando mudar o CV)
python -m src.profile_loader

# 2) Login manual no LinkedIn (abre um Chromium; você faz login normalmente, inclusive 2FA).
#    A sessão fica salva em data/session/ e é reaproveitada nas próximas execuções.
python -m src.browser --login

# 3) Roda o pipeline completo em modo seguro (dry-run): busca, pontua, gera cartas,
#    preenche formulários mas não envia.
python -m src.main --keywords "Head of Data" "Head of Analytics" --location "Brazil" --max-results 20

# 4) Depois de revisar os rascunhos em data/applications/, envie de fato as aprovadas:
python -m src.main --auto-submit --only-reviewed
```

Flags úteis de `src/main.py`:

| Flag | Padrão | Descrição |
|---|---|---|
| `--keywords` | do `config/profile.json` | termos de busca de vaga |
| `--location` | do `config/profile.json` | localização/remoto |
| `--max-results` | 20 | quantas vagas processar por execução |
| `--min-score` | 70 | score mínimo (0-100) de aderência para seguir com a candidatura |
| `--auto-submit` | desligado | envia de fato (sem isso, fica tudo em rascunho) |
| `--only-reviewed` | desligado | só envia candidaturas marcadas como `approved` em `data/applications.csv` |

## Estrutura

```
linkedin-auto-apply/
├── config/profile.example.json   # filtros de busca (cargo, senioridade, localização)
├── data/                          # gitignored: CV, sessão, perfil, cartas, log
├── src/
│   ├── config.py                  # variáveis de ambiente / caminhos
│   ├── llm.py                     # wrapper fino para a Claude API
│   ├── profile_loader.py          # CV + LinkedIn -> perfil estruturado (JSON)
│   ├── browser.py                 # sessão Playwright persistente + login manual
│   ├── linkedin_search.py         # busca e extrai vagas do LinkedIn Jobs
│   ├── matcher.py                 # score de aderência vaga x perfil (Claude)
│   ├── cover_letter.py             # carta de apresentação personalizada (Claude)
│   ├── apply_router.py            # detecta destino: LinkedIn | Gupy | outro
│   ├── linkedin_easy_apply.py     # preenche o modal "Easy Apply"
│   ├── gupy_apply.py              # preenche formulário padrão da Gupy
│   ├── tracker.py                 # data/applications.csv (evita duplicar candidatura)
│   └── main.py                    # orquestra o pipeline (CLI)
└── requirements.txt
```

## Limitações conhecidas

- Os seletores de `linkedin_easy_apply.py` e `gupy_apply.py` seguem o layout atual dessas
  páginas; ambos os sites mudam o HTML com frequência, então pode ser necessário ajustar
  seletores de tempos em tempos.
- Perguntas de formulário fora do padrão (ex.: "Por que você quer trabalhar aqui?") são
  respondidas com uma chamada à Claude API usando seu perfil como contexto; sempre revise
  antes de enviar em modo `--auto-submit`.
- Vagas em site interno desconhecido (nem LinkedIn nem Gupy) não são preenchidas
  automaticamente — ficam marcadas para revisão manual.
