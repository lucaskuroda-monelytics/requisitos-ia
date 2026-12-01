# Doc de Requisitos — Agentes de IA (Monelytics)

Questionário interativo para levantar requisitos, escopo e árvore de decisão de um agente de IA
durante a call com o lead/cliente. Ao final, gera um **documento de requisitos em Markdown** pronto
para orientar a construção do agente (hoje em n8n). Cada resposta é salva automaticamente no Supabase
enquanto você preenche.

## Como rodar localmente

É um app estático (HTML/CSS/JS puro, sem build). Só precisa de um servidor estático simples porque
`index.html` usa módulos ES (`type="module"`), que o navegador bloqueia em `file://`.

```bash
cd doc-req-agentes-ia
python3 -m http.server 8000
# abra http://localhost:8000
```

(ou `npx serve .`, `php -S localhost:8000`, etc.)

**Login:** use seu e-mail/senha da conta Monelytics já existente no Supabase (o mesmo login
`lucas.kuroda@monelytics.io`). Não há cadastro pela tela — contas são criadas direto no Supabase Auth
do projeto "Monelytics Playground".

## Como usar na call

1. Login → clica em **"+ Novo atendimento"** (ou continua o rascunho anterior, se a aba não foi fechada).
2. Vai preenchendo as 13 seções na barra lateral enquanto o cliente fala — não precisa ser em ordem.
3. Autosave: 1,2s depois de parar de digitar, salva sozinho no Supabase (assim que o **nome do
   contato** estiver preenchido). O indicador no rodapé da sidebar mostra o status. Também salva
   uma cópia no `localStorage` do navegador a cada alteração, então um refresh acidental não perde nada.
4. **"Abrir atendimentos salvos"** lista os últimos 50 atendimentos (de qualquer membro da equipe) pra
   retomar um em andamento.
5. Quando fizer sentido (durante ou depois da call), clica em **"Gerar Documento"** — monta o
   Documento de Requisitos em Markdown a partir de tudo que foi preenchido até ali. Dá pra gerar
   quantas vezes quiser (ele recalcula). No painel dá pra **copiar**, **baixar `.md`** ou
   **marcar como concluído** (isso só muda o status salvo, não trava o conteúdo).

### Seções do questionário

Dados do Cliente → Visão Geral do Projeto → Público-Alvo & Canais → **Escopo do Agente** (dentro/fora
do escopo + ações permitidas) → Personalidade & Tom de Voz → **Árvore de Decisão / Fluxos de
Conversa** (o coração do doc: cada fluxo tem gatilho, resposta base, ramificações condicionais e
regra de escalonamento) → Integrações & Sistemas → Base de Conhecimento → Regras de Negócio &
Compliance → Escalonamento Humano → Métricas de Sucesso → Prazo & Comercial → Observações Finais.

Para adicionar/mudar uma pergunta, edite `assets/schema.js` — a tela é gerada automaticamente a
partir dali (não precisa mexer em `app.js` nem HTML pra isso).

## Estrutura

```
index.html            shell da página (login + app)
assets/styles.css      design (variáveis de cor no topo — troque quando plugar o design system oficial)
assets/config.js       URL + chave pública do Supabase
assets/schema.js        seções/perguntas do questionário + gerador do Markdown final
assets/app.js           lógica: auth, render dos formulários, autosave, painel do documento
assets/vendor/supabase.js  cliente Supabase (bundle UMD vendorizado — sem depender de CDN externo)
```

## Supabase

- Projeto: **Monelytics Playground** (`vndnnjcsymdpllamuacq`)
- Tabela: `public.requisitos_ia`
  - `respostas jsonb` — todas as respostas, organizadas por seção (mesmo formato do formulário).
    Flexível de propósito: dá pra evoluir o questionário sem migration.
  - `documento_markdown text` — último documento gerado.
  - Colunas soltas (`cliente_nome`, `cliente_empresa`, `status`, `canais`, etc.) — espelham os campos
    principais só pra facilitar filtro/busca direto no SQL/dashboard.
  - RLS habilitado, só permite acesso a usuários **autenticados** (`to authenticated`, sem
    restrição por dono — qualquer pessoa da equipe loga e vê/edita os atendimentos de todos).

### Segurança — importante antes de publicar no site (Manus)

A chave usada no `config.js` é a chave pública (`anon`/`publishable`) — ela é segura de expor no
código porque toda operação na tabela exige login. **Mas hoje o app não tem tela de "criar conta"**,
então só funciona pra quem já tem usuário no Supabase Auth desse projeto. Antes de publicar essa
página no site público:
- Decida quem pode logar (times de vendas? só você?) e crie os usuários no Supabase.
- Se quiser deixar mais restrito, dá pra trocar a policy `authenticated_full_access` por uma
  baseada em `has_role(auth.uid(), 'admin')`, que já existe nesse projeto e é usada em outras tabelas.

Aproveitando: o advisor de segurança do Supabase apontou que duas tabelas **não relacionadas a este
projeto** estão com RLS desabilitado — `public.cloneai_knowledge` e `public.n8n_chat_histories_lamart`
(estão totalmente expostas pra chave anon). Não mexi nelas porque não fazem parte deste pedido, mas
vale revisar quando puder.

## Próximos passos sugeridos (não implementados agora)

- Plugar no site (Manus): embedar via iframe apontando pro `index.html` hospedado, ou copiar os 3
  arquivos de `assets/` + `index.html` pra dentro do site.
- Migração futura de n8n: o `documento_markdown` já fica estruturado o bastante pra virar prompt/base
  de construção do agente em outra ferramenta — não há nada aqui acoplado ao n8n especificamente.
- Design: usei uma paleta neutra (indigo/navy) porque não consegui acessar sua skill
  `monelytics-design` neste ambiente (ela depende de um login interativo do Claude Design que não
  está disponível aqui). Está tudo em variáveis CSS no topo de `assets/styles.css` — é trocar os
  valores (`--accent`, `--sidebar-bg`, fontes, etc.) para aplicar a identidade oficial depois.

## V2 (versão oficial, na raiz do site)

A V2 está no link principal. A V1 continua disponível em `/v1/` e `/v2/` redireciona para a raiz.

Mesmo login, mesma tabela e mesmas 13 seções da V1; muda o jeito de usar.

- **Ao vivo:** roteiro com as 13 seções em chips (status de cada uma, perguntas e o que já se sabe) + campo único de notas. Enter salva; `#escopo`, `#fluxos`, `#comercial`… marca a seção; sem marcação a IA decide. "Próxima lacuna" pula para a seção mais vazia.
- **Várias reuniões por atendimento:** seletor "Reunião N" no topo. Cada reunião guarda suas notas e, opcionalmente, uma transcrição.
- **Revisar:** "Organizar com IA" (função `organizar-doc-requisitos`) lê notas e transcrições ainda não processadas junto com o documento atual. Campos vazios são preenchidos direto (marcados "IA · revisar"); mudanças em campos já preenchidos viram sugestões para aceitar/descartar. Filtros: Tudo, Lacunas, Revisar IA.
- **Documento:** mesmo Markdown da V1 + pauta da próxima reunião (perguntas da IA + lacunas).

Dados extras da V2 ficam em `respostas._v2`; a V1 ignora e preserva essa chave, então as duas versões abrem os mesmos atendimentos.

### Gestão e importação (v2.1)

- **Tela inicial:** guia rápido de uso, contadores (em andamento, concluídos, arquivados) e lista de atendimentos recolhida por padrão.
- **Ações de cada atendimento** (menu ⋯ na lista e no cabeçalho): editar dados do cliente, duplicar, marcar como concluído/reabrir, arquivar/desarquivar e excluir (pede confirmação). Arquivar usa a coluna `tags` (`arquivado`), sem mudar o banco. Salvar é automático; Ctrl/⌘+S força o salvamento.
- **Importar documento:** botão "⇪ Importar" no cabeçalho, ⇪ na barra de notas e na aba Revisar. Aceita Word (.docx), PDF, .txt e .md (arrastar e soltar). Leitura no navegador com `assets/vendor/mammoth.browser.min.js` e `assets/vendor/pdf.min.mjs`.
- **Seletor de seção:** ao digitar `#` na barra de notas, abre a lista das 13 seções (filtra enquanto digita, ↑↓ e Enter).
- Excluir uma nota mostra "Desfazer"; o PDF do documento sai com cabeçalho Monelytics.
