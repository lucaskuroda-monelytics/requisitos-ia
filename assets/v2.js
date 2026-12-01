// Doc de Requisitos V2 — Monelytics
// Mesmo banco, mesmas 13 seções e mesmo gerador de documento da V1
// (../assets/schema.js). O que muda é o fluxo de uso:
//   Ao vivo  → roteiro + captura rápida de notas, em qualquer ordem
//   Revisar  → IA organiza notas/transcrições nas 13 seções; consultor revisa
//   Documento → markdown final + pauta da próxima reunião
// Dados extras da V2 ficam em respostas._v2 (a V1 ignora e preserva essa chave).

import { SUPABASE_URL, SUPABASE_ANON_KEY, TABLE_NAME } from './config.js';
import { SECTIONS, buildMarkdown } from './schema.js';

const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const AI_FUNCTION = 'organizar-doc-requisitos';

/* ============================== constantes ============================== */
const SHORT = {
  cliente: 'Cliente', objetivo: 'Objetivo', publico_canais: 'Público & canais', escopo: 'Escopo',
  personalidade: 'Tom de voz', fluxos: 'Fluxos', integracoes: 'Integrações', conhecimento: 'Conhecimento',
  regras_negocio: 'Regras', escalonamento: 'Humano', metricas: 'Métricas', comercial: 'Comercial',
  observacoes: 'Observações',
};
// Perguntas extras do roteiro para as seções que não têm campos simples.
const GUIDE = {
  escopo: [
    'O que o agente precisa resolver sozinho?',
    'O que ele NÃO pode fazer ou prometer?',
    'Que ações ele executa (agendar, orçar, abrir chamado)?',
  ],
  fluxos: [
    'Quais são as 3 situações que mais chegam hoje no atendimento?',
    'Em cada uma: o que o cliente pergunta e o que deveria receber de resposta?',
    'O que muda a resposta (produto, região, horário, tipo de cliente)?',
    'Em que ponto dessa conversa precisa entrar um humano?',
  ],
};
// Palavras que sugerem a seção de uma nota digitada sem #tag.
const HINTS = [
  ['comercial', /\b(or[cç]amento|pre[cç]o|valor|r\$|prazo|urg|contrato|proposta|decisor|investimento)/i],
  ['integracoes', /\b(crm|erp|api|planilha|sheets|sistema|integra|n8n|bling|tiny|omie|hubspot|rd station|agenda)/i],
  ['escalonamento', /\b(humano|atendente|transferir|transfer[eê]ncia|escalar|vendedor assume)/i],
  ['publico_canais', /\b(whats|instagram|direct|site|canal|canais|volume|mensagens por|conversas por|24h|hor[aá]rio)/i],
  ['personalidade', /\b(tom|formal|informal|descontra|linguagem|emoji|persona|se apresentar)/i],
  ['regras_negocio', /\b(lgpd|cpf|regra|pol[ií]tica|desconto|cancelamento|troca|devolu|compliance)/i],
  ['conhecimento', /\b(faq|cat[aá]logo|tabela de pre|material|pdf|drive|base de conhecimento)/i],
  ['metricas', /\b(kpi|m[eé]trica|convers[aã]o|meta|csat|nps|indicador)/i],
  ['escopo', /\b(n[aã]o (pode|deve|vai)|n[aã]o quer que|escopo|s[oó] (deve|pode))/i],
  ['fluxos', /\b(quando o cliente|se o cliente|fluxo|pergunta (sobre|de)|cliente pede)/i],
];

/* ============================== helpers ============================== */
const $ = (sel, root = document) => root.querySelector(sel);
const uid = () => Math.random().toString(36).slice(2, 10);
const today = () => new Date().toISOString().slice(0, 10);
const norm = (s) => (s || '').toString().normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const fmtDate = (iso) => (iso ? iso.split('-').reverse().slice(0, 2).join('/') : '');
const fmtTime = (ts) => new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const clone = (o) => JSON.parse(JSON.stringify(o));
const add = (parent, ...nodes) => parent.append(...nodes.flat().filter(Boolean));

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

let toastTimer;
function toast(msg, kind = '', action = null) {
  const el = $('#toast');
  el.replaceChildren(...[h('span', {}, msg), action ? h('button', { class: 'toast-act', onclick: () => { el.className = ''; action[1](); } }, action[0]) : null].filter(Boolean));
  el.className = 'show ' + kind;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.className = ''), action ? 6000 : 3200);
}

function modal(title, body, actions) {
  const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const wrap = h('div', { class: 'modal-wrap', onclick: (e) => { if (e.target === wrap) close(); } },
    h('div', { class: 'modal', role: 'dialog', 'aria-label': title },
      h('div', { class: 'modal-head' }, h('h3', {}, title), h('button', { class: 'icon-btn', 'aria-label': 'Fechar', onclick: close }, '✕')),
      h('div', { class: 'modal-body' }, body),
      actions ? h('div', { class: 'modal-foot' }, actions(close)) : null));
  document.body.append(wrap);
  const first = wrap.querySelector('input,textarea,select');
  if (first) setTimeout(() => first.focus(), 30);
  document.addEventListener('keydown', onKey);
  return close;
}

/* ============================== estado ============================== */
let user = null;
let doc = null;          // { id, status, respostas, documento_markdown }
let tab = 'live';
let meetingId = null;
let currentTag = null;
let openSection = null;
let reviewFilter = 'all';
let saveTimer = null;
let saveState = 'idle';

const V = () => (doc.respostas._v2 = doc.respostas._v2 || { reunioes: [], ia: {}, pendentes: [], perguntas: [] });
const sec = (id) => SECTIONS.find((s) => s.id === id);
const meeting = () => V().reunioes.find((m) => m.id === meetingId);

function newMeeting() {
  const list = V().reunioes;
  const m = { id: uid(), n: list.length + 1, data: today(), notas: [], transcricao: '', transcricaoP: false };
  list.push(m);
  return m;
}

/* ---------- preenchimento / cobertura ---------- */
function isFilled(v) {
  if (Array.isArray(v)) return v.some((x) => (typeof x === 'string' ? x.trim() : x));
  return v !== undefined && v !== null && String(v).trim() !== '';
}
function fieldsOf(s) {
  if (s.type === 'flow-builder') return [{ key: 'items', label: 'Fluxos de conversa' }];
  return s.fields;
}
function fieldVal(s, f) {
  const d = doc.respostas[s.id] || {};
  return d[f.key];
}
function secCount(s) {
  const fs = fieldsOf(s);
  const filled = fs.filter((f) => isFilled(fieldVal(s, f))).length;
  return { filled, total: fs.length };
}
function secStatus(s) {
  const { filled, total } = secCount(s);
  if (!filled) return 'empty';
  return filled === total ? 'ok' : 'partial';
}
function coverage() {
  let f = 0, t = 0;
  SECTIONS.forEach((s) => { const c = secCount(s); f += c.filled; t += c.total; });
  return Math.round((f / t) * 100);
}
function iaFlag(sid, key) { return !!(V().ia[sid] || {})[key]; }
function setIaFlag(sid, key, on) {
  const ia = V().ia;
  ia[sid] = ia[sid] || {};
  if (on) ia[sid][key] = true; else delete ia[sid][key];
}
function iaCount() {
  return Object.values(V().ia).reduce((n, o) => n + Object.keys(o).length, 0);
}
function pendingNotes() {
  let notes = 0, trans = 0;
  V().reunioes.forEach((m) => {
    notes += m.notas.filter((n) => !n.p).length;
    if (m.transcricao && !m.transcricaoP) trans += 1;
  });
  return { notes, trans };
}

/* ============================== persistência ============================== */
function buildRow() {
  const r = doc.respostas;
  const c = r.cliente || {};
  const o = r.objetivo || {};
  const p = r.publico_canais || {};
  return {
    status: doc.status,
    responsavel_reuniao: c.responsavel_reuniao || null,
    data_reuniao: c.data_reuniao || null,
    cliente_nome: c.cliente_nome || null,
    cliente_empresa: c.cliente_empresa || null,
    cliente_email: c.cliente_email || null,
    cliente_whatsapp: c.cliente_whatsapp || null,
    cliente_segmento: c.cliente_segmento || null,
    nome_agente: o.nome_agente || null,
    objetivo_principal: o.objetivo_principal || null,
    resumo_projeto: c.contexto_negocio || null,
    canais: p.canais || [],
    respostas: r,
    tags: doc.tags || [],
    documento_markdown: doc.documento_markdown || null,
  };
}

function backupLocal() {
  try { localStorage.setItem('docreq_v2_backup_' + (doc.id || 'novo'), JSON.stringify(doc)); } catch (_) { /* backup local é best-effort */ }
}

function changed() {
  if (!doc) return;
  backupLocal();
  setSave('pending');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 1000);
  refreshStatus();
}

async function save() {
  clearTimeout(saveTimer);
  if (!doc) return;
  setSave('saving');
  try {
    const row = buildRow();
    if (doc.id) {
      const { error } = await sb.from(TABLE_NAME).update(row).eq('id', doc.id);
      if (error) throw error;
    } else {
      row.created_by = user.id;
      const { data, error } = await sb.from(TABLE_NAME).insert(row).select('id').single();
      if (error) throw error;
      doc.id = data.id;
      history.replaceState(null, '', '#' + doc.id);
    }
    setSave('saved');
  } catch (err) {
    console.error(err);
    setSave('error');
  }
}

function setSave(kind) {
  saveState = kind;
  const el = $('#save');
  if (!el) return;
  el.className = 'save ' + kind;
  el.textContent = { idle: '', pending: 'Alterações…', saving: 'Salvando…', saved: 'Salvo', error: 'Erro ao salvar · backup local ok' }[kind];
}

window.addEventListener('beforeunload', (e) => {
  if (saveState === 'pending' || saveState === 'saving') { e.preventDefault(); e.returnValue = ''; }
});

/* ============================== login ============================== */
function renderLogin() {
  const err = h('div', { class: 'form-error' });
  const email = h('input', { type: 'email', autocomplete: 'username', required: true, placeholder: 'voce@monelytics.io' });
  const pass = h('input', { type: 'password', autocomplete: 'current-password', required: true });
  const btn = h('button', { class: 'btn primary block', type: 'submit' }, 'Entrar');
  const form = h('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      err.textContent = '';
      btn.disabled = true; btn.textContent = 'Entrando…';
      const { error } = await sb.auth.signInWithPassword({ email: email.value.trim(), password: pass.value });
      btn.disabled = false; btn.textContent = 'Entrar';
      if (error) err.textContent = 'E-mail ou senha inválidos.';
    },
  }, h('label', { class: 'lbl' }, 'E-mail', email), h('label', { class: 'lbl' }, 'Senha', pass), err, btn);
  $('#app').replaceChildren(h('div', { class: 'login' },
    h('div', { class: 'login-card' },
      h('div', { class: 'brand' }, h('span', { class: 'mark' }, 'M'), h('span', {}, 'Monelytics')),
      h('h1', {}, 'Doc de Requisitos'),
      h('p', { class: 'muted' }, 'Levantamento de agentes de IA, reunião a reunião.'),
      form)));
}

/* ============================== home ============================== */
const ARCH = 'arquivado';
const isArchived = (r) => (r.tags || []).includes(ARCH);
let homeFilter = 'ativos';
let homeOpen = false;

async function renderHome() {
  doc = null;
  history.replaceState(null, '', location.pathname);
  const list = h('div', { class: 'cards' }, h('div', { class: 'muted pad' }, 'Carregando atendimentos…'));
  const search = h('input', { class: 'search', type: 'search', placeholder: 'Buscar cliente ou empresa' });
  const segWrap = h('div', { class: 'seg' });
  const stats = h('div', { class: 'stats' });
  const countLbl = h('span', { class: 'acc-count' });
  const acc = h('details', { class: 'acc', open: homeOpen || undefined },
    h('summary', {}, h('span', { class: 'acc-title' }, 'Atendimentos'), countLbl, h('span', { class: 'spacer' }), h('span', { class: 'acc-chev', 'aria-hidden': 'true' }, '⌄')),
    h('div', { class: 'acc-body' }, h('div', { class: 'acc-tools' }, search, segWrap), list));
  acc.addEventListener('toggle', () => { homeOpen = acc.open; if (acc.open) setTimeout(() => search.focus(), 0); });

  const step = (n, t, d) => h('li', { class: 'step' }, h('span', { class: 'step-n' }, n), h('div', {}, h('strong', {}, t), h('p', {}, d)));
  $('#app').replaceChildren(h('div', { class: 'home' },
    h('header', { class: 'home-head' },
      h('div', { class: 'brand' }, h('span', { class: 'mark' }, 'M'), h('span', {}, 'Doc de Requisitos')),
      h('div', { class: 'row gap' },
        h('span', { class: 'muted small hide-sm' }, user.email),
        h('button', { class: 'btn ghost sm', onclick: () => sb.auth.signOut() }, 'Sair'))),
    h('section', { class: 'intro' },
      h('div', { class: 'intro-text' },
        h('span', { class: 'eyebrow' }, 'Levantamento de requisitos para agentes de IA'),
        h('h1', {}, 'Da primeira conversa ao documento pronto, sem perder nada.'),
        h('p', {}, 'Anote durante a reunião na ordem em que o cliente fala. A IA organiza tudo nas 13 seções do documento, e cada nova reunião ou transcrição enriquece o que já existe.'),
        h('div', { class: 'row gap wrap' },
          h('button', { class: 'btn primary', onclick: () => openNewDoc('live') }, '+ Novo atendimento'),
          h('button', { class: 'btn ghost light', onclick: () => openNewDoc('transcript') }, '⇪ Começar com um documento'))),
      h('ol', { class: 'steps' },
        step('1', 'Ao vivo', 'Durante a call, digite as notas e dê Enter. Comece com # para escolher a seção, ou deixe a IA decidir.'),
        step('2', 'Organizar com IA', 'Depois da call, a IA distribui notas e transcrições nas seções. Mudanças no que já existia viram sugestões para você aprovar.'),
        step('3', 'Documento', 'Revise as lacunas, exporte em PDF ou Markdown e leve a pauta pronta para a próxima reunião.'))),
    stats, acc));

  const { data, error } = await sb.from(TABLE_NAME)
    .select('id,cliente_nome,cliente_empresa,status,updated_at,respostas,tags')
    .order('updated_at', { ascending: false }).limit(200);
  if (error) { list.replaceChildren(h('div', { class: 'form-error pad' }, 'Erro ao carregar atendimentos.')); return; }
  const rows = data || [];
  const groups = {
    ativos: rows.filter((r) => !isArchived(r) && r.status !== 'concluido'),
    concluidos: rows.filter((r) => !isArchived(r) && r.status === 'concluido'),
    arquivados: rows.filter(isArchived),
  };
  stats.replaceChildren(
    ...[['ativos', 'Em andamento'], ['concluidos', 'Concluídos'], ['arquivados', 'Arquivados']].map(([k, l]) => h('button', {
      class: 'stat', onclick: () => { homeFilter = k; homeOpen = true; acc.open = true; drawSeg(); draw(search.value); },
    }, h('strong', {}, groups[k].length), h('span', {}, l))));
  countLbl.textContent = `${rows.length - groups.arquivados.length} ativos e concluídos`;

  const drawSeg = () => segWrap.replaceChildren(...[['ativos', 'Em andamento'], ['concluidos', 'Concluídos'], ['arquivados', 'Arquivados'], ['todos', 'Todos']].map(([k, l]) =>
    h('button', { class: homeFilter === k ? 'on' : '', onclick: () => { homeFilter = k; drawSeg(); draw(search.value); } }, l)));

  const draw = (q) => {
    const nq = norm(q);
    const base = homeFilter === 'todos' ? rows : groups[homeFilter];
    const filtered = base.filter((r) => !nq || norm(r.cliente_nome).includes(nq) || norm(r.cliente_empresa).includes(nq));
    if (!filtered.length) { list.replaceChildren(h('div', { class: 'muted pad' }, rows.length ? 'Nenhum atendimento aqui.' : 'Nenhum atendimento ainda. Comece pelo botão acima.')); return; }
    list.replaceChildren(...filtered.map((r) => homeCard(r, () => renderHome())));
  };
  drawSeg();
  search.addEventListener('input', () => draw(search.value));
  draw('');
}

function rowCoverage(r) {
  const tmp = doc; doc = { respostas: r.respostas || {} };
  const cov = coverage(); doc = tmp;
  return cov;
}

function homeCard(r, refresh) {
  const cov = rowCoverage(r);
  const v2 = r.respostas?._v2 || {};
  const nMeet = (v2.reunioes || []).length;
  const pend = (v2.pendentes || []).length;
  const arch = isArchived(r);
  const status = arch ? ['Arquivado', 'arch'] : r.status === 'concluido' ? ['Concluído', 'ok'] : ['Em andamento', ''];
  const more = h('button', { class: 'icon-btn more', 'aria-label': 'Ações', title: 'Ações' }, '⋯');
  more.addEventListener('click', (e) => { e.stopPropagation(); docActions(more, r, refresh, true); });
  return h('div', { class: 'card doc-card', role: 'button', tabindex: '0', onclick: () => openDoc(r.id), onkeydown: (e) => { if (e.key === 'Enter') openDoc(r.id); } },
    h('div', { class: 'doc-main' },
      h('div', { class: 'doc-title' }, r.cliente_empresa || r.cliente_nome || '(sem nome)'),
      h('div', { class: 'muted small' }, [r.cliente_empresa ? r.cliente_nome : null, nMeet ? `${nMeet} reuni${nMeet > 1 ? 'ões' : 'ão'}` : null, 'atualizado ' + new Date(r.updated_at).toLocaleDateString('pt-BR')].filter(Boolean).join(' · '))),
    h('div', { class: 'doc-side' },
      pend ? h('span', { class: 'badge warn', title: 'Sugestões da IA para revisar' }, `${pend} sugest${pend > 1 ? 'ões' : 'ão'}`) : null,
      h('div', { class: 'mini-bar' }, h('span', { style: `width:${cov}%` })),
      h('span', { class: 'small muted cov-n' }, cov + '%'),
      h('span', { class: 'badge ' + status[1] }, status[0]),
      more));
}

// Menu de ações de um atendimento (home e cabeçalho).
// r: linha com id, status, tags, cliente_*; inDoc=false quando chamado dentro do atendimento aberto.
function docActions(anchor, r, refresh, fromHome) {
  const arch = isArchived(r);
  const done = r.status === 'concluido';
  const items = [
    fromHome ? ['Abrir', () => openDoc(r.id)] : ['Salvar agora', async () => { await save(); toast('Salvo', 'success'); }],
    ['Editar dados do cliente', () => editClient(r, refresh)],
    !fromHome ? ['Importar documento ou transcrição', () => openTranscript()] : null,
    ['Duplicar', () => duplicateDoc(r.id)],
    [done ? 'Reabrir (em andamento)' : 'Marcar como concluído', () => updateRow(r, { status: done ? 'rascunho' : 'concluido' }, refresh, done ? 'Reaberto' : 'Marcado como concluído')],
    [arch ? 'Desarquivar' : 'Arquivar', () => updateRow(r, { tags: arch ? (r.tags || []).filter((t) => t !== ARCH) : [...(r.tags || []), ARCH] }, refresh, arch ? 'Desarquivado' : 'Arquivado. Fica na aba Arquivados da tela inicial.')],
    ['Excluir…', () => confirmDelete(r), 'danger'],
  ].filter(Boolean);
  popMenu(anchor, items);
}

function popMenu(anchor, items) {
  document.querySelector('.menu')?.remove();
  const close = () => { menu.remove(); document.removeEventListener('mousedown', outside); };
  const outside = (e) => { if (!menu.contains(e.target) && e.target !== anchor) close(); };
  const menu = h('div', { class: 'menu', role: 'menu' }, items.map(([label, fn, cls]) =>
    h('button', { class: 'menu-item ' + (cls || ''), role: 'menuitem', onclick: (e) => { e.stopPropagation(); close(); fn(); } }, label)));
  document.body.append(menu);
  const rc = anchor.getBoundingClientRect();
  const mh = menu.offsetHeight;
  menu.style.top = (rc.bottom + 6 + mh > innerHeight ? Math.max(8, rc.top - mh - 6) : rc.bottom + 6) + 'px';
  menu.style.left = Math.max(8, Math.min(rc.right - menu.offsetWidth, innerWidth - menu.offsetWidth - 8)) + 'px';
  setTimeout(() => document.addEventListener('mousedown', outside), 0);
}

async function updateRow(r, patch, refresh, msg) {
  if (doc && doc.id === r.id) {
    if (patch.status) doc.status = patch.status;
    if (patch.tags) doc.tags = patch.tags;
    await save();
  } else {
    const { error } = await sb.from(TABLE_NAME).update(patch).eq('id', r.id);
    if (error) { toast('Não consegui salvar a alteração.', 'error'); return; }
  }
  Object.assign(r, patch);
  toast(msg, 'success');
  refresh();
}

function editClient(r, refresh) {
  const c = (doc && doc.id === r.id ? doc.respostas.cliente : r.respostas?.cliente) || {};
  const f = (key, label, ph) => { const i = h('input', { value: c[key] || '', placeholder: ph || '' }); i.dataset.key = key; return h('label', { class: 'lbl' }, label, i); };
  const body = h('div', { class: 'stack' },
    f('cliente_empresa', 'Empresa'), f('cliente_nome', 'Contato'), f('cliente_email', 'E-mail'), f('cliente_whatsapp', 'WhatsApp'),
    f('cliente_segmento', 'Segmento'), f('responsavel_reuniao', 'Responsável pela reunião'));
  modal('Dados do cliente', body, (close) => [
    h('button', { class: 'btn ghost', onclick: close }, 'Cancelar'),
    h('button', {
      class: 'btn primary', onclick: async () => {
        const vals = {};
        body.querySelectorAll('input').forEach((i) => { vals[i.dataset.key] = i.value.trim(); });
        if (!vals.cliente_empresa && !vals.cliente_nome) { toast('Informe a empresa ou o contato.', 'error'); return; }
        if (doc && doc.id === r.id) {
          doc.respostas.cliente = { ...(doc.respostas.cliente || {}), ...vals };
          close(); await save(); renderDoc(); toast('Dados atualizados', 'success'); return;
        }
        const { data, error } = await sb.from(TABLE_NAME).select('respostas').eq('id', r.id).single();
        if (error) { toast('Não consegui carregar o atendimento.', 'error'); return; }
        const resp = data.respostas || {};
        resp.cliente = { ...(resp.cliente || {}), ...vals };
        const { error: e2 } = await sb.from(TABLE_NAME).update({
          respostas: resp, cliente_nome: vals.cliente_nome || null, cliente_empresa: vals.cliente_empresa || null,
          cliente_email: vals.cliente_email || null, cliente_whatsapp: vals.cliente_whatsapp || null,
          cliente_segmento: vals.cliente_segmento || null, responsavel_reuniao: vals.responsavel_reuniao || null,
        }).eq('id', r.id);
        if (e2) { toast('Não consegui salvar.', 'error'); return; }
        close(); toast('Dados atualizados', 'success'); refresh();
      },
    }, 'Salvar'),
  ]);
}

async function duplicateDoc(id) {
  if (doc && doc.id === id) await save();
  const { data, error } = await sb.from(TABLE_NAME).select('respostas').eq('id', id).single();
  if (error) { toast('Não consegui duplicar.', 'error'); return; }
  const resp = data.respostas || {};
  const c = resp.cliente || {};
  resp.cliente = { ...c, cliente_empresa: `${c.cliente_empresa || c.cliente_nome || 'Atendimento'} (cópia)`, data_reuniao: today() };
  doc = { id: null, status: 'rascunho', tags: [], documento_markdown: null, respostas: resp };
  const v = V();
  v.pendentes = [];
  v.reunioes = v.reunioes.length ? v.reunioes : [];
  await save();
  toast('Cópia criada', 'success');
  openDoc(doc.id);
}

function confirmDelete(r) {
  const name = r.cliente_empresa || r.cliente_nome || 'este atendimento';
  const inp = h('input', { placeholder: 'excluir' });
  modal('Excluir atendimento', h('div', { class: 'stack' },
    h('p', {}, 'Isso apaga ', h('b', {}, name), ' com todas as reuniões, notas e o documento. Não dá para desfazer.'),
    h('p', { class: 'muted small' }, 'Se quiser só tirar da lista, use Arquivar.'),
    h('label', { class: 'lbl' }, 'Digite "excluir" para confirmar', inp)),
  (close) => [
    h('button', { class: 'btn ghost', onclick: close }, 'Cancelar'),
    h('button', {
      class: 'btn danger', onclick: async () => {
        if (norm(inp.value) !== 'excluir') { inp.focus(); toast('Digite "excluir" para confirmar.', 'error'); return; }
        const { error } = await sb.from(TABLE_NAME).delete().eq('id', r.id);
        if (error) { toast('Não consegui excluir.', 'error'); return; }
        try { localStorage.removeItem('docreq_v2_backup_' + r.id); } catch (_) { /* opcional */ }
        close(); toast('Atendimento excluído', 'success');
        renderHome();
      },
    }, 'Excluir definitivamente'),
  ]);
}

function openNewDoc(startMode = 'live') {
  const empresa = h('input', { placeholder: 'Ex.: LaMart Distribuidora' });
  const contato = h('input', { placeholder: 'Quem está na call' });
  let resp;
  try { resp = localStorage.getItem('docreq_v2_responsavel') || ''; } catch (_) { resp = ''; }
  const responsavel = h('input', { value: resp, placeholder: 'Seu nome' });
  const err = h('div', { class: 'form-error' });
  const start = async (mode, close) => {
    if (!empresa.value.trim() && !contato.value.trim()) { err.textContent = 'Informe a empresa ou o contato.'; return; }
    try { localStorage.setItem('docreq_v2_responsavel', responsavel.value.trim()); } catch (_) { /* opcional */ }
    doc = {
      id: null, status: 'rascunho', tags: [], documento_markdown: null,
      respostas: { cliente: { cliente_empresa: empresa.value.trim(), cliente_nome: contato.value.trim(), responsavel_reuniao: responsavel.value.trim(), data_reuniao: today() } },
    };
    meetingId = newMeeting().id;
    close();
    await save();
    tab = mode === 'transcript' ? 'review' : 'live';
    renderDoc();
    if (mode === 'transcript') openTranscript();
  };
  const primary = startMode === 'transcript' ? 'transcript' : 'live';
  modal('Novo atendimento', h('div', { class: 'stack' },
    h('label', { class: 'lbl' }, 'Empresa', empresa),
    h('label', { class: 'lbl' }, 'Contato', contato),
    h('label', { class: 'lbl' }, 'Responsável pela reunião', responsavel), err),
  (close) => [
    h('button', { class: 'btn ' + (primary === 'transcript' ? 'primary' : 'ghost'), onclick: () => start('transcript', close) }, 'Começar com um documento'),
    h('button', { class: 'btn ' + (primary === 'live' ? 'primary' : 'ghost'), onclick: () => start('live', close) }, 'Começar reunião ao vivo'),
  ]);
}

async function openDoc(id) {
  const { data, error } = await sb.from(TABLE_NAME).select('id,status,tags,respostas,documento_markdown').eq('id', id).single();
  if (error || !data) { toast('Não consegui abrir esse atendimento.', 'error'); renderHome(); return; }
  doc = { id: data.id, status: data.status, tags: data.tags || [], respostas: data.respostas || {}, documento_markdown: data.documento_markdown };
  const v = V();
  if (!v.reunioes.length) {
    // atendimento criado na V1: vira a "Reunião 1" com a data registrada
    const m = newMeeting();
    m.data = doc.respostas.cliente?.data_reuniao || today();
  }
  meetingId = v.reunioes[v.reunioes.length - 1].id;
  history.replaceState(null, '', '#' + doc.id);
  tab = 'live'; openSection = null; currentTag = null;
  renderDoc();
}

/* ============================== tela do atendimento ============================== */
function renderDoc() {
  const c = doc.respostas.cliente || {};
  const title = c.cliente_empresa || c.cliente_nome || 'Novo atendimento';
  const tabs = [['live', 'Ao vivo'], ['review', 'Revisar'], ['doc', 'Documento']];
  const header = h('header', { class: 'top' },
    h('div', { class: 'top-row' },
      h('button', { class: 'icon-btn', 'aria-label': 'Voltar aos atendimentos', title: 'Atendimentos', onclick: () => { save(); renderHome(); } }, '←'),
      h('div', { class: 'top-title' },
        h('div', { class: 'name' }, title),
        h('div', { class: 'sub' }, meetingPicker(), h('span', { id: 'save', class: 'save' }))),
      h('div', { class: 'cov-pill', title: 'Campos preenchidos no documento' }, h('span', { id: 'cov-num' }, coverage() + '%')),
      h('button', { class: 'top-btn', title: 'Importar documento ou transcrição', onclick: () => openTranscript() }, h('span', { 'aria-hidden': 'true' }, '⇪'), h('span', { class: 'hide-sm' }, 'Importar')),
      h('button', { class: 'icon-btn', id: 'doc-more', 'aria-label': 'Mais ações', title: 'Mais ações', onclick: (e) => docActions(e.currentTarget, docRowRef(), () => renderDoc(), false) }, '⋯')),
    h('nav', { class: 'tabs', role: 'tablist' }, tabs.map(([id, label]) => h('button', {
      role: 'tab', class: 'tab' + (tab === id ? ' on' : ''), 'aria-selected': tab === id ? 'true' : 'false',
      onclick: () => { tab = id; renderDoc(); },
    }, label, h('span', { class: 'tab-badge', id: 'badge-' + id })))));
  const main = h('main', { class: 'main ' + tab });
  $('#app').replaceChildren(h('div', { class: 'shell' }, header, main));
  if (tab === 'live') renderLive(main);
  else if (tab === 'review') renderReview(main);
  else renderDocument(main);
  setSave(saveState === 'idle' && doc.id ? 'saved' : saveState);
  refreshStatus();
}

function docRowRef() {
  const c = doc.respostas.cliente || {};
  return { id: doc.id, status: doc.status, tags: doc.tags || [], cliente_nome: c.cliente_nome, cliente_empresa: c.cliente_empresa, respostas: doc.respostas };
}

function meetingPicker() {
  const v = V();
  const sel = h('select', { class: 'meet-select', 'aria-label': 'Reunião' },
    v.reunioes.map((m) => h('option', { value: m.id, selected: m.id === meetingId }, `Reunião ${m.n} · ${fmtDate(m.data)}`)),
    h('option', { value: '__new' }, '+ Nova reunião hoje'));
  sel.addEventListener('change', () => {
    openSection = null; currentTag = null;
    if (sel.value === '__new') { meetingId = newMeeting().id; changed(); toast(`Reunião ${meeting().n} iniciada`, 'success'); }
    else meetingId = sel.value;
    renderDoc();
  });
  return sel;
}

function refreshStatus() {
  if (!doc) return;
  const cov = $('#cov-num'); if (cov) cov.textContent = coverage() + '%';
  const pn = pendingNotes();
  const rb = $('#badge-review');
  if (rb) {
    const n = V().pendentes.length + (pn.notes || pn.trans ? 1 : 0);
    rb.textContent = n ? '•' : '';
    rb.title = n ? 'Há material para organizar ou sugestões para revisar' : '';
  }
  SECTIONS.forEach((s) => {
    const st = secStatus(s);
    document.querySelectorAll(`[data-st="${s.id}"]`).forEach((el) => { el.dataset.status = st; });
    document.querySelectorAll(`[data-cnt="${s.id}"]`).forEach((el) => { const c = secCount(s); el.textContent = `${c.filled}/${c.total}`; });
  });
}

/* ============================== AO VIVO ============================== */
function renderLive(main) {
  const m = meeting();
  const v = V();
  const last = v.reunioes[v.reunioes.length - 1];
  const banner = (m === last && m.data !== today() && (m.notas.length || m.transcricao))
    ? h('div', { class: 'banner' },
      h('span', {}, `Esta é a Reunião ${m.n}, de ${fmtDate(m.data)}. Vai falar com o cliente hoje?`),
      h('button', { class: 'btn primary sm', onclick: () => { meetingId = newMeeting().id; openSection = null; currentTag = null; changed(); renderDoc(); } }, `Iniciar Reunião ${m.n + 1}`))
    : null;

  const chips = h('div', { class: 'chips' }, SECTIONS.map((s) => {
    const notes = m.notas.filter((n) => n.tag === s.id).length;
    return h('button', {
      class: 'chip' + (openSection === s.id ? ' on' : ''), 'data-st': s.id, 'data-status': secStatus(s),
      onclick: () => { openSection = openSection === s.id ? null : s.id; currentTag = openSection; renderDoc(); },
    }, h('span', { class: 'dot' }), SHORT[s.id], notes ? h('span', { class: 'chip-n' }, notes) : null);
  }));

  const nextGap = () => {
    const order = SECTIONS.filter((s) => s.id !== 'cliente' && s.id !== 'observacoes');
    const start = openSection ? order.findIndex((s) => s.id === openSection) + 1 : 0;
    const rot = [...order.slice(start), ...order.slice(0, start)];
    const target = rot.find((s) => secStatus(s) === 'empty') || rot.find((s) => secStatus(s) === 'partial');
    if (!target) { toast('Todas as seções têm informação. Revise as lacunas na aba Revisar.'); return; }
    openSection = target.id; currentTag = target.id; renderDoc();
  };

  const roteiro = openSection ? renderGuide(sec(openSection)) : h('p', { class: 'muted small guide-empty' },
    'Toque numa seção para ver as perguntas e o que já se sabe. Anote em qualquer ordem: a IA organiza depois.');

  const feed = h('div', { class: 'feed', id: 'feed' });
  drawFeed(feed);

  add(main,
    banner,
    h('section', { class: 'panel' },
      h('div', { class: 'panel-head' },
        h('h2', {}, 'Roteiro'),
        h('button', { class: 'btn ghost sm', onclick: nextGap }, 'Próxima lacuna →')),
      chips, roteiro),
    h('section', { class: 'panel feed-panel' },
      h('div', { class: 'panel-head' }, h('h2', {}, `Notas da Reunião ${m.n}`), h('span', { class: 'muted small', id: 'feed-count' })),
      feed),
    renderCapture());
  setTimeout(() => $('#capture-input')?.focus(), 0);
}

function renderGuide(s) {
  const qs = [];
  if (GUIDE[s.id]) GUIDE[s.id].forEach((q) => qs.push({ q, known: null }));
  if (s.type === 'flow-builder') {
    const items = doc.respostas.fluxos?.items || [];
    qs.push({ q: 'Fluxos já mapeados', known: items.length ? items.map((f) => f.nome || f.gatilho).filter(Boolean).join(' · ') : '' });
  } else {
    s.fields.forEach((f) => {
      const v = fieldVal(s, f);
      qs.push({ q: f.label, known: isFilled(v) ? (Array.isArray(v) ? v.filter(Boolean).join(' · ') : String(v)) : '', field: f });
    });
  }
  const notes = V().reunioes.flatMap((m) => m.notas.filter((n) => n.tag === s.id).map((n) => ({ ...n, m: m.n })));
  return h('div', { class: 'guide' },
    h('div', { class: 'guide-head' },
      h('div', {}, h('h3', {}, s.title), h('p', { class: 'muted small' }, s.hint)),
      h('button', { class: 'btn ghost sm', onclick: () => { openSection = null; currentTag = null; renderDoc(); } }, 'Fechar')),
    h('ul', { class: 'qs' }, qs.map(({ q, known }) => h('li', { class: known ? 'known' : known === '' ? 'gap' : 'ask' },
      h('div', { class: 'q' }, q),
      known ? h('div', { class: 'k' }, known.length > 160 ? known.slice(0, 160) + '…' : known)
        : known === '' ? h('div', { class: 'k none' }, 'Ainda sem resposta') : null))),
    notes.length ? h('details', { class: 'guide-notes' },
      h('summary', {}, `${notes.length} nota${notes.length > 1 ? 's' : ''} marcada${notes.length > 1 ? 's' : ''} com ${SHORT[s.id]}`),
      h('ul', {}, notes.map((n) => h('li', {}, h('span', { class: 'muted small' }, `R${n.m} `), n.texto)))) : null);
}

function drawFeed(feed = $('#feed')) {
  if (!feed) return;
  const m = meeting();
  const cnt = $('#feed-count');
  if (cnt) cnt.textContent = m.notas.length ? `${m.notas.length} nota${m.notas.length > 1 ? 's' : ''}` : '';
  if (!m.notas.length && !m.transcricao) {
    feed.replaceChildren(h('div', { class: 'empty' },
      h('strong', {}, 'Anote do jeito que o cliente falar.'),
      h('span', {}, 'Enter salva. Digite # para escolher a seção ou deixe sem marcação.'),
      h('span', {}, 'Tem uma transcrição ou briefing? Use ⇪ Importar.')));
    return;
  }
  const items = m.notas.map((n) => noteCard(n));
  if (m.transcricao) items.unshift(h('div', { class: 'note trans' },
    h('div', { class: 'note-meta' }, h('span', { class: 'tag neutral' }, 'Documento importado'), h('span', { class: 'muted small' }, `${m.transcricao.length.toLocaleString('pt-BR')} caracteres${m.transcricaoP ? ' · organizada' : ''}`)),
    h('div', { class: 'note-text clamp' }, m.transcricao.slice(0, 400))));
  feed.replaceChildren(...items);
  feed.scrollTop = feed.scrollHeight;
}

function noteCard(n) {
  const text = h('div', { class: 'note-text' }, n.texto);
  const tagBtn = h('button', { class: 'tag' + (n.tag ? '' : ' neutral'), title: 'Mudar seção' }, n.tag ? SHORT[n.tag] : 'Sem seção');
  tagBtn.addEventListener('click', () => tagMenu(tagBtn, n.tag, (t) => { n.tag = t; n.p = false; changed(); drawFeed(); }));
  const edit = () => {
    const ta = h('textarea', { class: 'note-edit', value: n.texto, rows: 2 });
    const done = () => {
      const val = ta.value.trim();
      if (val && val !== n.texto) { n.texto = val; n.p = false; changed(); }
      drawFeed();
    };
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); done(); } if (e.key === 'Escape') drawFeed(); });
    ta.addEventListener('blur', done);
    text.replaceWith(ta); ta.focus();
  };
  return h('div', { class: 'note' + (n.p ? ' done' : '') },
    h('div', { class: 'note-meta' }, tagBtn, h('span', { class: 'muted small' }, fmtTime(n.ts)), n.p ? h('span', { class: 'muted small' }, '· organizada') : null,
      h('span', { class: 'spacer' }),
      h('button', { class: 'link sm', onclick: edit }, 'Editar'),
      h('button', {
        class: 'link sm danger', onclick: () => {
          const m = meeting(); const idx = m.notas.indexOf(n);
          m.notas.splice(idx, 1); changed(); drawFeed(); refreshChipCounts();
          toast('Nota excluída', '', ['Desfazer', () => { m.notas.splice(idx, 0, n); changed(); drawFeed(); refreshChipCounts(); }]);
        },
      }, 'Excluir')),
    text);
}

function refreshChipCounts() {
  // contadores de notas nos chips mudam quando se adiciona/exclui nota
  if (tab !== 'live') return;
  const m = meeting();
  document.querySelectorAll('.chips .chip').forEach((chip) => {
    const id = chip.dataset.st;
    const n = m.notas.filter((x) => x.tag === id).length;
    let badge = chip.querySelector('.chip-n');
    if (n && !badge) { badge = h('span', { class: 'chip-n' }); chip.append(badge); }
    if (badge) { if (n) badge.textContent = n; else badge.remove(); }
  });
}

function tagMenu(anchor, current, onPick) {
  document.querySelector('.menu')?.remove();
  const close = () => { menu.remove(); document.removeEventListener('mousedown', outside); };
  const outside = (e) => { if (!menu.contains(e.target) && e.target !== anchor) close(); };
  const menu = h('div', { class: 'menu', role: 'menu' },
    h('button', { class: 'menu-item' + (!current ? ' on' : ''), onclick: () => { onPick(null); close(); } }, 'Sem seção (IA decide)'),
    SECTIONS.map((s) => h('button', { class: 'menu-item' + (current === s.id ? ' on' : ''), onclick: () => { onPick(s.id); close(); } },
      h('span', { class: 'dot', 'data-status': secStatus(s) }), SHORT[s.id])));
  document.body.append(menu);
  const r = anchor.getBoundingClientRect();
  const mh = Math.min(menu.offsetHeight, 360);
  const top = r.bottom + 6 + mh > innerHeight ? Math.max(8, r.top - mh - 6) : r.bottom + 6;
  menu.style.top = top + 'px';
  menu.style.left = Math.min(r.left, innerWidth - menu.offsetWidth - 8) + 'px';
  setTimeout(() => document.addEventListener('mousedown', outside), 0);
}

function matchTag(word) {
  const w = norm(word);
  if (!w) return null;
  const byShort = SECTIONS.find((s) => norm(SHORT[s.id]).startsWith(w) || norm(s.id).startsWith(w) || norm(s.title).startsWith(w));
  return byShort ? byShort.id : null;
}
function guessTag(text) {
  for (const [id, re] of HINTS) if (re.test(text)) return id;
  return null;
}

function renderCapture() {
  const input = h('textarea', { id: 'capture-input', rows: 1, placeholder: 'Anote o que o cliente disse…  (Enter salva · # escolhe a seção)', 'aria-label': 'Nova nota', autocomplete: 'off' });
  const tagBtn = h('button', { class: 'tag cap-tag', title: 'Seção desta nota' });
  const hint = h('div', { class: 'cap-hint' });
  const pop = h('div', { class: 'tag-pop', role: 'listbox', 'aria-label': 'Seções' });
  let suggestion = null;
  let popItems = [];
  let popIdx = 0;

  const paintTag = () => {
    tagBtn.textContent = currentTag ? SHORT[currentTag] : 'Sem seção';
    tagBtn.className = 'tag cap-tag' + (currentTag ? '' : ' neutral');
  };
  // Lista de seções que aparece assim que a nota começa com "#"
  const hashQuery = () => { const m = input.value.match(/^#(\S*)$/); return m ? m[1] : null; };
  const paintPop = () => {
    const q = hashQuery();
    if (q === null) { pop.classList.remove('show'); popItems = []; return; }
    const nq = norm(q);
    popItems = SECTIONS.filter((s) => !nq || norm(SHORT[s.id]).includes(nq) || norm(s.title).includes(nq) || norm(s.id).includes(nq));
    if (popIdx >= popItems.length) popIdx = 0;
    pop.replaceChildren(
      h('div', { class: 'tag-pop-head' }, 'Em qual seção entra esta nota?', h('span', { class: 'muted' }, '↑↓ e Enter · Esc fecha')),
      ...(popItems.length ? popItems.map((s, i) => h('button', {
        class: 'tag-pop-item' + (i === popIdx ? ' on' : ''), role: 'option', 'aria-selected': i === popIdx ? 'true' : 'false',
        onmousedown: (e) => { e.preventDefault(); pickTag(s.id); },
      }, h('span', { class: 'dot', 'data-status': secStatus(s) }), h('b', {}, SHORT[s.id]), h('span', { class: 'muted' }, s.title))) : [h('div', { class: 'muted small pad-s' }, 'Nenhuma seção com esse nome.')]),
      h('button', { class: 'tag-pop-item none', onmousedown: (e) => { e.preventDefault(); pickTag(null); } }, h('span', { class: 'dot' }), h('b', {}, 'Sem seção'), h('span', { class: 'muted' }, 'a IA decide onde encaixar')));
    pop.classList.add('show');
    pop.querySelector('.tag-pop-item.on')?.scrollIntoView({ block: 'nearest' });
  };
  const pickTag = (id) => {
    currentTag = id;
    input.value = '';
    paintTag(); paintPop(); paintHint(); autosize();
    input.focus();
  };
  const paintHint = () => {
    const raw = input.value;
    suggestion = null;
    if (raw.startsWith('#')) hint.replaceChildren(h('span', { class: 'muted' }, 'Escolha a seção na lista ou continue digitando para filtrar'));
    else if (!currentTag && raw.trim().length > 6) {
      suggestion = guessTag(raw);
      hint.replaceChildren(suggestion ? h('span', {}, 'Parece ', h('b', {}, SHORT[suggestion]), ' · Tab para marcar') : h('span', { class: 'muted' }, 'Enter salva · # escolhe a seção'));
    } else hint.replaceChildren(h('span', { class: 'muted' }, currentTag ? `Notas indo para ${SHORT[currentTag]} · Esc limpa a seção · Enter salva` : 'Enter salva · Shift+Enter quebra linha · # escolhe a seção'));
  };
  const autosize = () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 160) + 'px'; };

  const submit = () => {
    let txt = input.value.trim();
    if (!txt) return;
    let tag = currentTag;
    const hm = txt.match(/^#(\S+)\s*/);
    if (hm) { const t = matchTag(hm[1]); if (t) { tag = t; txt = txt.slice(hm[0].length).trim(); } }
    if (!txt) { currentTag = tag; input.value = ''; paintTag(); paintHint(); paintPop(); return; }
    meeting().notas.push({ id: uid(), ts: Date.now(), texto: txt, tag: tag || null, p: false });
    input.value = '';
    autosize(); paintHint(); paintPop();
    changed(); drawFeed(); refreshChipCounts();
    requestAnimationFrame(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' }));
  };

  input.addEventListener('input', () => { autosize(); paintHint(); paintPop(); });
  input.addEventListener('blur', () => setTimeout(() => pop.classList.remove('show'), 120));
  input.addEventListener('focus', paintPop);
  input.addEventListener('keydown', (e) => {
    const popOpen = pop.classList.contains('show') && popItems.length;
    if (popOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      popIdx = (popIdx + (e.key === 'ArrowDown' ? 1 : -1) + popItems.length) % popItems.length;
      paintPop(); return;
    }
    if (popOpen && (e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey) { e.preventDefault(); pickTag(popItems[popIdx].id); return; }
    if (pop.classList.contains('show') && e.key === 'Escape') { e.preventDefault(); input.value = ''; paintPop(); paintHint(); return; }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); }
    else if (e.key === 'Tab' && suggestion) { e.preventDefault(); currentTag = suggestion; paintTag(); paintHint(); }
    else if (e.key === 'Escape' && currentTag) { currentTag = null; paintTag(); paintHint(); }
  });
  tagBtn.addEventListener('click', () => tagMenu(tagBtn, currentTag, (t) => { currentTag = t; paintTag(); paintHint(); input.focus(); }));
  paintTag(); paintHint();
  return h('footer', { class: 'capture' },
    h('div', { class: 'cap-wrap' },
      pop,
      h('div', { class: 'cap-row' },
        tagBtn, input,
        h('button', { class: 'icon-btn attach', 'aria-label': 'Importar documento ou transcrição', title: 'Importar documento ou transcrição (.docx, .pdf, .txt, .md)', onclick: () => openTranscript() }, '⇪'),
        h('button', { class: 'btn primary send', 'aria-label': 'Salvar nota', onclick: submit }, '↵')),
      hint));
}

/* ============================== REVISAR ============================== */
function renderReview(main) {
  const pn = pendingNotes();
  const v = V();
  const hasNew = pn.notes || pn.trans;
  const aiCard = h('section', { class: 'panel ai-card' },
    h('div', { class: 'ai-text' },
      h('h2', {}, 'Organizar com IA'),
      h('p', { class: 'muted small' }, hasNew
        ? `${[pn.notes ? `${pn.notes} nota${pn.notes > 1 ? 's' : ''} nova${pn.notes > 1 ? 's' : ''}` : null, pn.trans ? `${pn.trans} transcrição${pn.trans > 1 ? 'ões' : ''}` : null].filter(Boolean).join(' e ')} para distribuir nas seções. Campos vazios são preenchidos direto; mudanças no que já existe viram sugestões para você aprovar.`
        : 'Nada novo para organizar. Adicione notas ao vivo ou uma transcrição.')),
    h('div', { class: 'ai-actions' },
      h('button', { class: 'btn ghost sm', onclick: () => openTranscript() }, '⇪ Importar documento'),
      h('button', { class: 'btn primary', id: 'btn-ai', disabled: !hasNew, onclick: () => organize(false) }, 'Organizar'),
      (!hasNew && v.reunioes.some((m) => m.notas.length || m.transcricao)) ? h('button', { class: 'link sm', onclick: () => organize(true) }, 'Reprocessar tudo') : null));

  const pend = v.pendentes.length ? renderPending() : null;

  const filters = [['all', 'Tudo'], ['gaps', 'Lacunas'], ['ia', `Revisar IA${iaCount() ? ` (${iaCount()})` : ''}`]];
  const filterBar = h('div', { class: 'seg', role: 'tablist' }, filters.map(([id, label]) => h('button', {
    class: reviewFilter === id ? 'on' : '', onclick: () => { reviewFilter = id; renderDoc(); },
  }, label)));

  const list = h('div', { class: 'sections' });
  SECTIONS.forEach((s, i) => {
    const st = secStatus(s);
    const hasIa = Object.keys(v.ia[s.id] || {}).length > 0;
    if (reviewFilter === 'gaps' && st === 'ok') return;
    if (reviewFilter === 'ia' && !hasIa) return;
    list.append(sectionCard(s, i, reviewFilter !== 'all' || openSection === s.id));
  });
  if (!list.children.length) list.append(h('div', { class: 'empty' }, reviewFilter === 'gaps' ? 'Nenhuma lacuna. Todas as seções estão completas.' : 'Nada marcado pela IA para revisar.'));

  add(main, aiCard, pend, h('div', { class: 'panel-head between' }, h('h2', {}, 'Seções'), filterBar), list);
}

function sectionCard(s, i, open) {
  const body = h('div', { class: 'sec-body' });
  const det = h('details', { class: 'sec', open: open || undefined },
    h('summary', {},
      h('span', { class: 'sec-num' }, String(i + 1).padStart(2, '0')),
      h('span', { class: 'sec-title' }, s.title),
      Object.keys(V().ia[s.id] || {}).length ? h('span', { class: 'ia-badge' }, 'IA') : null,
      h('span', { class: 'spacer' }),
      h('span', { class: 'sec-count muted small', 'data-cnt': s.id }),
      h('span', { class: 'dot', 'data-st': s.id, 'data-status': secStatus(s) })),
    body);
  let built = false;
  const build = () => {
    if (built) return; built = true;
    const notes = V().reunioes.flatMap((m) => m.notas.filter((n) => n.tag === s.id).map((n) => ({ ...n, m: m.n })));
    if (notes.length) body.append(h('details', { class: 'guide-notes' },
      h('summary', {}, `Notas desta seção (${notes.length})`),
      h('ul', {}, notes.map((n) => h('li', {}, h('span', { class: 'muted small' }, `R${n.m} `), n.texto)))));
    if (s.type === 'flow-builder') body.append(flowEditor());
    else if (s.type === 'scope-list') s.fields.forEach((f) => body.append(fieldWrap(s, f, listEditor(s, f))));
    else s.fields.forEach((f) => body.append(fieldWrap(s, f, fieldEditor(s, f))));
  };
  if (open) build();
  det.addEventListener('toggle', () => { if (det.open) { build(); openSection = s.id; } });
  return det;
}

function fieldWrap(s, f, editor) {
  const ia = iaFlag(s.id, f.key);
  const empty = !isFilled(fieldVal(s, f));
  const wrap = h('div', { class: 'field' + (ia ? ' ia' : '') + (empty ? ' is-empty' : '') });
  const okBtn = ia ? h('button', { class: 'link sm', onclick: () => { setIaFlag(s.id, f.key, false); wrap.classList.remove('ia'); okBtn.remove(); changed(); } }, 'Confere ✓') : null;
  wrap.append(h('div', { class: 'field-head' }, h('label', {}, f.label, f.required ? h('span', { class: 'req' }, ' *') : null), ia ? h('span', { class: 'ia-badge' }, 'IA · revisar') : null, h('span', { class: 'spacer' }), okBtn), editor);
  wrap.addEventListener('v2change', () => {
    if (iaFlag(s.id, f.key)) { setIaFlag(s.id, f.key, false); wrap.classList.remove('ia'); wrap.querySelector('.ia-badge')?.remove(); okBtn?.remove(); }
    wrap.classList.toggle('is-empty', !isFilled(fieldVal(s, f)));
  });
  return wrap;
}

function setField(s, f, val, el) {
  const d = (doc.respostas[s.id] = doc.respostas[s.id] || {});
  d[f.key] = val;
  el.dispatchEvent(new CustomEvent('v2change', { bubbles: true }));
  changed();
}

function fieldEditor(s, f) {
  const cur = fieldVal(s, f);
  if (f.type === 'textarea') {
    const ta = h('textarea', { rows: 3, placeholder: f.placeholder || '', value: cur || '' });
    const grow = () => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 2 + 'px'; };
    ta.addEventListener('input', () => { grow(); setField(s, f, ta.value, ta); });
    setTimeout(grow, 0);
    return ta;
  }
  if (f.type === 'select' || f.type === 'radio') {
    const wrap = h('div', { class: 'opts' });
    f.options.forEach((o) => {
      const b = h('button', { type: 'button', class: 'opt' + (cur === o ? ' on' : '') }, o);
      b.addEventListener('click', () => {
        const val = (doc.respostas[s.id] || {})[f.key] === o ? '' : o;
        wrap.querySelectorAll('.opt').forEach((x) => x.classList.toggle('on', x === b && !!val));
        setField(s, f, val, wrap);
      });
      wrap.append(b);
    });
    return wrap;
  }
  if (f.type === 'checklist') {
    const wrap = h('div', { class: 'opts' });
    f.options.forEach((o) => {
      const b = h('button', { type: 'button', class: 'opt multi' + ((cur || []).includes(o) ? ' on' : '') }, o);
      b.addEventListener('click', () => {
        const arr = [...((doc.respostas[s.id] || {})[f.key] || [])];
        const i = arr.indexOf(o);
        if (i > -1) arr.splice(i, 1); else arr.push(o);
        b.classList.toggle('on', i === -1);
        setField(s, f, arr, wrap);
      });
      wrap.append(b);
    });
    return wrap;
  }
  const input = h('input', { type: f.type || 'text', placeholder: f.placeholder || '', value: cur || '' });
  input.addEventListener('input', () => setField(s, f, input.value, input));
  return input;
}

function listEditor(s, f) {
  const wrap = h('div', { class: 'list-ed' });
  const items = h('div', { class: 'list-items' });
  const arr = () => ((doc.respostas[s.id] || {})[f.key] || []);
  const draw = () => {
    items.replaceChildren(...arr().map((txt, i) => {
      const inp = h('input', { value: txt });
      inp.addEventListener('input', () => { const a = [...arr()]; a[i] = inp.value; setField(s, f, a, wrap); });
      return h('div', { class: 'list-item' }, h('span', { class: 'bullet' }), inp,
        h('button', { class: 'icon-btn sm', 'aria-label': 'Remover', onclick: () => { const a = [...arr()]; a.splice(i, 1); setField(s, f, a, wrap); draw(); } }, '✕'));
    }));
  };
  const add = h('input', { class: 'list-add', placeholder: '+ Adicionar item e Enter' });
  add.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && add.value.trim()) { e.preventDefault(); setField(s, f, [...arr(), add.value.trim()], wrap); add.value = ''; draw(); }
  });
  draw();
  wrap.append(items, add);
  return wrap;
}

function flowEditor() {
  const s = sec('fluxos');
  const f = { key: 'items' };
  const wrap = h('div', { class: 'flows' });
  const items = () => ((doc.respostas.fluxos = doc.respostas.fluxos || { items: [] }).items = doc.respostas.fluxos.items || []);
  const commit = () => {
    if (!items().some((x) => x._aiFilled)) setIaFlag('fluxos', 'items', false);
    setField(s, f, items(), wrap);
  };
  const draw = () => {
    const list = items();
    wrap.replaceChildren(
      ...(list.length ? [] : [h('div', { class: 'empty' }, 'Nenhum fluxo ainda. Comece pelas situações mais frequentes do atendimento.')]),
      ...list.map((fl, i) => {
        const inp = (key, ph, multi) => {
          const el = multi ? h('textarea', { rows: 2, placeholder: ph, value: fl[key] || '' }) : h('input', { placeholder: ph, value: fl[key] || '' });
          el.addEventListener('input', () => { fl[key] = el.value; delete fl._aiFilled; commit(); });
          return el;
        };
        fl.ramificacoes = fl.ramificacoes || [];
        const rams = h('div', { class: 'rams' }, fl.ramificacoes.map((r, j) => {
          const c = h('input', { placeholder: 'Se…', value: r.condicao || '' });
          const a = h('input', { placeholder: 'então o agente…', value: r.resposta_acao || '' });
          c.addEventListener('input', () => { r.condicao = c.value; commit(); });
          a.addEventListener('input', () => { r.resposta_acao = a.value; commit(); });
          return h('div', { class: 'ram' }, c, h('span', { class: 'arrow' }, '→'), a,
            h('button', { class: 'icon-btn sm', 'aria-label': 'Remover ramificação', onclick: () => { fl.ramificacoes.splice(j, 1); commit(); draw(); } }, '✕'));
        }));
        const esc = h('input', { type: 'checkbox', checked: !!fl.escalar_humano });
        esc.addEventListener('change', () => { fl.escalar_humano = esc.checked; commit(); draw(); });
        return h('div', { class: 'flow' + (fl._aiFilled ? ' ia' : '') },
          h('div', { class: 'flow-head' }, h('span', { class: 'sec-num' }, `F${i + 1}`), inp('nome', 'Nome do fluxo (ex.: Consulta de preço)'),
            h('button', { class: 'icon-btn sm', 'aria-label': 'Excluir fluxo', onclick: () => { if (confirm('Excluir este fluxo?')) { list.splice(i, 1); commit(); draw(); } } }, '✕')),
          h('label', { class: 'lbl' }, 'Gatilho: o que o cliente diz', inp('gatilho', 'Ex.: "Quanto custa o pneu aro 15?"', true)),
          h('label', { class: 'lbl' }, 'Resposta ou ação do agente', inp('resposta_base', 'O que o agente faz/responde', true)),
          h('div', { class: 'lbl' }, 'Ramificações'), rams,
          h('button', { class: 'link sm', onclick: () => { fl.ramificacoes.push({ condicao: '', resposta_acao: '' }); commit(); draw(); } }, '+ Ramificação'),
          h('label', { class: 'check' }, esc, ' Passa para humano em algum ponto'),
          fl.escalar_humano ? h('label', { class: 'lbl' }, 'Quando passar para humano', inp('escalar_quando', 'Ex.: pedido acima de R$ 5 mil', true)) : null);
      }),
      h('button', { class: 'btn ghost sm', onclick: () => { items().push({ nome: '', gatilho: '', resposta_base: '', ramificacoes: [], escalar_humano: false, escalar_quando: '' }); commit(); draw(); } }, '+ Novo fluxo'));
  };
  draw();
  return wrap;
}

/* ---------- importar documento / transcrição ---------- */
// Lê .txt/.md direto; .docx com mammoth e .pdf com pdf.js (carregados só quando necessário).
function loadScript(src) {
  return new Promise((res, rej) => { const sc = h('script', { src }); sc.onload = res; sc.onerror = rej; document.head.append(sc); });
}
async function fileToText(file) {
  const name = file.name.toLowerCase();
  if (name.endsWith('.docx')) {
    if (!window.mammoth) await loadScript(new URL('./vendor/mammoth.browser.min.js', import.meta.url).href);
    const { value } = await window.mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
    return value;
  }
  if (name.endsWith('.pdf')) {
    const pdfjs = await import('./vendor/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.mjs', import.meta.url).href;
    const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    const pages = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const tc = await (await pdf.getPage(i)).getTextContent();
      pages.push(tc.items.map((it) => it.str + (it.hasEOL ? '\n' : ' ')).join(''));
    }
    return pages.join('\n\n');
  }
  if (name.endsWith('.doc')) throw new Error('Arquivos .doc antigos não são suportados. Salve como .docx ou PDF.');
  return file.text();
}

function openTranscript() {
  const v = V();
  const ta = h('textarea', { rows: 9, placeholder: 'Cole aqui a transcrição, o resumo do Gemini/Meet, um briefing ou o e-mail do cliente…' });
  const status = h('div', { class: 'drop-status muted small' });
  const file = h('input', { type: 'file', accept: '.txt,.md,.docx,.pdf,text/plain,text/markdown,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document', hidden: true });
  const readFile = async (fl) => {
    if (!fl) return;
    status.textContent = `Lendo ${fl.name}…`;
    try {
      const txt = (await fileToText(fl)).trim();
      if (!txt) throw new Error('Não encontrei texto nesse arquivo. Se for um PDF escaneado, cole o texto manualmente.');
      ta.value = ta.value.trim() ? `${ta.value.trim()}\n\n--- ${fl.name} ---\n${txt}` : txt;
      status.textContent = `✓ ${fl.name}: ${txt.length.toLocaleString('pt-BR')} caracteres carregados`;
    } catch (e) {
      console.error(e);
      status.textContent = e.message || 'Não consegui ler esse arquivo.';
    }
  };
  file.addEventListener('change', () => readFile(file.files[0]));
  const drop = h('div', { class: 'drop', tabindex: '0', role: 'button', onclick: () => file.click(), onkeydown: (e) => { if (e.key === 'Enter') file.click(); } },
    h('div', { class: 'drop-icon' }, '⇪'),
    h('div', {}, h('strong', {}, 'Arraste um arquivo ou clique para escolher'), h('div', { class: 'muted small' }, 'Word (.docx), PDF, .txt ou .md')),
    file);
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', (e) => readFile(e.dataTransfer.files[0]));
  const target = h('select', {},
    v.reunioes.map((m) => h('option', { value: m.id, selected: m.id === meetingId }, `Reunião ${m.n} · ${fmtDate(m.data)}${m.transcricao ? ' (já tem documento: o novo será somado)' : ''}`)),
    h('option', { value: '__new' }, '+ Nova reunião'));
  const err = h('div', { class: 'form-error' });
  modal('Importar documento ou transcrição', h('div', { class: 'stack' },
    h('p', { class: 'muted small' }, 'A IA lê o material junto com o que já está no documento: preenche o que estiver vazio e sugere mudanças no que já existe.'),
    drop, status,
    h('label', { class: 'lbl' }, 'Ou cole o texto', ta),
    h('label', { class: 'lbl' }, 'Este material é de qual reunião?', target), err),
  (close) => [
    h('button', { class: 'btn ghost', onclick: close }, 'Cancelar'),
    h('button', {
      class: 'btn primary', onclick: async () => {
        const txt = ta.value.trim();
        if (!txt) { err.textContent = 'Envie um arquivo ou cole o texto.'; return; }
        const m = target.value === '__new' ? newMeeting() : v.reunioes.find((x) => x.id === target.value);
        m.transcricao = m.transcricao ? `${m.transcricao}\n\n${txt}` : txt;
        m.transcricaoP = false;
        meetingId = m.id;
        close(); changed();
        tab = 'review'; renderDoc();
        organize(false);
      },
    }, 'Importar e organizar com IA'),
  ]);
}

/* ---------- IA: organizar e enriquecer ---------- */
function stripV2(r) { const c = clone(r); delete c._v2; return c; }

async function organize(all) {
  const v = V();
  const parts = [];
  const touched = [];
  v.reunioes.forEach((m) => {
    const notes = m.notas.filter((n) => all || !n.p);
    if (notes.length) {
      parts.push(`## Reunião ${m.n} (${fmtDate(m.data)}) — anotações do consultor\n` + notes.map((n) => `- ${n.tag ? `[${SHORT[n.tag]}] ` : ''}${n.texto}`).join('\n'));
      touched.push(...notes);
    }
    if (m.transcricao && (all || !m.transcricaoP)) parts.push(`## Reunião ${m.n} (${fmtDate(m.data)}) — transcrição/resumo\n${m.transcricao}`);
  });
  if (!parts.length) { toast('Nada novo para organizar.'); return; }

  const btn = $('#btn-ai');
  if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spin"></span> Organizando…'; }
  const busy = h('div', { class: 'busy' }, h('span', { class: 'spin' }), 'A IA está lendo o material. Leva de 20 a 60 segundos.');
  $('.main')?.prepend(busy);
  try {
    const { data, error } = await sb.functions.invoke(AI_FUNCTION, { body: { texto: parts.join('\n\n'), respostas_atuais: stripV2(doc.respostas) } });
    if (error) throw error;
    if (!data?.respostas) throw new Error('Resposta inesperada da IA.');
    const { filled, suggested } = applyAi(data.respostas);
    v.perguntas = (data.perguntas_pendentes || []).filter(Boolean);
    v.reunioes.forEach((m) => { m.notas.forEach((n) => { if (touched.includes(n)) n.p = true; }); if (m.transcricao) m.transcricaoP = true; });
    changed();
    await save();
    reviewFilter = suggested ? 'all' : filled ? 'ia' : 'all';
    tab = 'review'; renderDoc();
    toast(`${filled} campo${filled === 1 ? '' : 's'} preenchido${filled === 1 ? '' : 's'} · ${suggested} sugest${suggested === 1 ? 'ão' : 'ões'} para revisar`, 'success');
  } catch (err) {
    console.error(err);
    let detail = '';
    if (err?.context?.json) { try { const b = await err.context.json(); detail = b?.error || ''; } catch (_) { /* corpo não-JSON */ } }
    toast(detail ? `IA indisponível: ${detail}` : 'Não consegui organizar agora. Tente de novo em instantes.', 'error');
    busy.remove();
    if (btn) { btn.disabled = false; btn.textContent = 'Organizar'; }
  }
}

// Campos vazios: preenche direto (marca "IA · revisar").
// Campos já preenchidos: vira sugestão para aceitar/descartar.
function applyAi(incoming) {
  const v = V();
  let filled = 0;
  const sugg = [];
  SECTIONS.forEach((s) => {
    const inc = incoming[s.id];
    if (!inc) return;
    const cur = (doc.respostas[s.id] = doc.respostas[s.id] || {});
    if (s.type === 'flow-builder') {
      const curItems = (cur.items = cur.items || []);
      const newItems = (inc.items || []).filter((f) => f.nome || f.gatilho || f.resposta_base);
      newItems.forEach((nf) => {
        const idx = curItems.findIndex((cf) => norm(cf.nome) && norm(cf.nome) === norm(nf.nome));
        if (idx === -1) {
          if (!curItems.length || curItems.every((cf) => cf._aiFilled)) { curItems.push({ ...nf, _aiFilled: true }); filled += 1; setIaFlag('fluxos', 'items', true); }
          else sugg.push({ id: uid(), sec: 'fluxos', key: 'items', kind: 'flow-add', label: `Novo fluxo: ${nf.nome || nf.gatilho}`, novo: nf });
        } else {
          const { _aiFilled, ...base } = curItems[idx];
          if (JSON.stringify(base) !== JSON.stringify(nf)) sugg.push({ id: uid(), sec: 'fluxos', key: 'items', kind: 'flow-upd', label: `Atualizar fluxo: ${nf.nome}`, nome: nf.nome, atual: base, novo: nf });
        }
      });
      return;
    }
    s.fields.forEach((f) => {
      const nv = inc[f.key];
      const cv = cur[f.key];
      if (nv === undefined) return;
      if (Array.isArray(nv)) {
        const clean = nv.map((x) => String(x).trim()).filter(Boolean);
        if (!clean.length) return;
        if (!isFilled(cv)) { cur[f.key] = clean; setIaFlag(s.id, f.key, true); filled += 1; return; }
        const have = new Set((cv || []).map(norm));
        const add = clean.filter((x) => !have.has(norm(x)));
        if (add.length) sugg.push({ id: uid(), sec: s.id, key: f.key, kind: 'list-add', label: f.label, add });
      } else {
        const nt = String(nv || '').trim();
        if (!nt) return;
        if (f.key === 'data_reuniao') return;
        if (!isFilled(cv)) { cur[f.key] = nt; setIaFlag(s.id, f.key, true); filled += 1; return; }
        if (norm(nt) !== norm(cv)) sugg.push({ id: uid(), sec: s.id, key: f.key, kind: 'replace', label: f.label, atual: String(cv), novo: nt });
      }
    });
  });
  // sugestões novas substituem as antigas do mesmo campo
  const keyOf = (x) => `${x.sec}.${x.key}.${x.kind}.${x.nome || ''}`;
  const fresh = new Set(sugg.map(keyOf));
  v.pendentes = [...v.pendentes.filter((x) => !fresh.has(keyOf(x))), ...sugg];
  return { filled, suggested: sugg.length };
}

function acceptSuggestion(sg) {
  const cur = (doc.respostas[sg.sec] = doc.respostas[sg.sec] || {});
  if (sg.kind === 'replace') cur[sg.key] = sg.novo;
  else if (sg.kind === 'list-add') cur[sg.key] = [...(cur[sg.key] || []), ...sg.add];
  else if (sg.kind === 'flow-add') (cur.items = cur.items || []).push({ ...sg.novo, _aiFilled: true });
  else if (sg.kind === 'flow-upd') {
    const items = (cur.items = cur.items || []);
    const i = items.findIndex((f) => norm(f.nome) === norm(sg.nome));
    if (i > -1) items[i] = { ...sg.novo, _aiFilled: true }; else items.push({ ...sg.novo, _aiFilled: true });
  }
  setIaFlag(sg.sec, sg.key, true);
  V().pendentes = V().pendentes.filter((x) => x.id !== sg.id);
}

function renderPending() {
  const v = V();
  const flowText = (f) => [f.gatilho && `Gatilho: ${f.gatilho}`, f.resposta_base && `Resposta: ${f.resposta_base}`, ...(f.ramificacoes || []).map((r) => `Se ${r.condicao} → ${r.resposta_acao}`), f.escalar_humano && `Humano: ${f.escalar_quando}`].filter(Boolean).join('\n');
  const groups = SECTIONS.filter((s) => v.pendentes.some((x) => x.sec === s.id));
  return h('section', { class: 'panel pend-panel' },
    h('div', { class: 'panel-head between' },
      h('h2', {}, `Sugestões da IA (${v.pendentes.length})`),
      h('div', { class: 'row gap' },
        h('button', { class: 'link sm', onclick: () => { if (confirm('Descartar todas as sugestões?')) { v.pendentes = []; changed(); renderDoc(); } } }, 'Descartar todas'),
        h('button', { class: 'btn primary sm', onclick: () => { [...v.pendentes].forEach(acceptSuggestion); changed(); renderDoc(); toast('Sugestões aplicadas', 'success'); } }, 'Aceitar todas'))),
    h('p', { class: 'muted small' }, 'Mudanças em campos que já estavam preenchidos. Nada é alterado sem a sua aprovação.'),
    groups.map((s) => h('div', { class: 'pgroup' },
      h('div', { class: 'pgroup-title' }, s.title),
      v.pendentes.filter((x) => x.sec === s.id).map((sg) => h('div', { class: 'sugg' },
        h('div', { class: 'sugg-label' }, sg.label),
        sg.kind === 'replace' ? h('div', { class: 'diff' },
          h('div', { class: 'was' }, h('span', { class: 'k' }, 'Hoje'), sg.atual),
          h('div', { class: 'now' }, h('span', { class: 'k' }, 'Sugestão'), sg.novo)) : null,
        sg.kind === 'list-add' ? h('ul', { class: 'adds' }, sg.add.map((a) => h('li', {}, '+ ', a))) : null,
        sg.kind === 'flow-add' ? h('div', { class: 'now pre' }, flowText(sg.novo)) : null,
        sg.kind === 'flow-upd' ? h('div', { class: 'diff' },
          h('div', { class: 'was pre' }, h('span', { class: 'k' }, 'Hoje'), flowText(sg.atual)),
          h('div', { class: 'now pre' }, h('span', { class: 'k' }, 'Sugestão'), flowText(sg.novo))) : null,
        h('div', { class: 'sugg-actions' },
          h('button', { class: 'btn ghost sm', onclick: () => { v.pendentes = v.pendentes.filter((x) => x.id !== sg.id); changed(); renderDoc(); } }, 'Descartar'),
          h('button', { class: 'btn primary sm', onclick: () => { acceptSuggestion(sg); changed(); renderDoc(); } }, sg.kind === 'list-add' ? 'Adicionar' : 'Aceitar')))))));
}

/* ============================== DOCUMENTO ============================== */
function mdToHtml(md) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/_(.+?)_/g, '<em>$1</em>');
  const out = [];
  let inList = false;
  md.split('\n').forEach((line) => {
    const li = line.match(/^(\s*)- (.*)$/);
    if (li) { if (!inList) { out.push('<ul>'); inList = true; } out.push(`<li class="${li[1] ? 'sub' : ''}">${inline(li[2])}</li>`); return; }
    if (inList) { out.push('</ul>'); inList = false; }
    if (line.startsWith('### ')) out.push(`<h4>${inline(line.slice(4))}</h4>`);
    else if (line.startsWith('## ')) out.push(`<h3>${inline(line.slice(3))}</h3>`);
    else if (line.startsWith('# ')) out.push(`<h2>${inline(line.slice(2))}</h2>`);
    else if (line.startsWith('> ')) out.push(`<p class="muted small">${inline(line.slice(2))}</p>`);
    else if (line.trim()) out.push(`<p>${inline(line)}</p>`);
  });
  if (inList) out.push('</ul>');
  return out.join('\n');
}

function agenda() {
  const v = V();
  const priority = ['objetivo', 'escopo', 'fluxos', 'integracoes', 'escalonamento', 'publico_canais', 'conhecimento', 'regras_negocio', 'comercial', 'metricas', 'personalidade'];
  const gaps = [];
  priority.forEach((id) => {
    const s = sec(id);
    if (s.type === 'flow-builder') { if (!isFilled(fieldVal(s, { key: 'items' }))) gaps.push(GUIDE.fluxos[0]); return; }
    s.fields.forEach((f) => { if (!isFilled(fieldVal(s, f))) gaps.push(f.label.endsWith('?') ? f.label : `${SHORT[id]}: ${f.label}`); });
  });
  return { ia: v.perguntas || [], gaps: gaps.slice(0, 10) };
}

function renderDocument(main) {
  const md = buildMarkdown(doc);
  const mdChanged = doc.documento_markdown?.split('\n').slice(2).join('\n') !== md.split('\n').slice(2).join('\n');
  const pend = V().pendentes.length;
  const ia = iaCount();
  const ag = agenda();
  const agendaText = () => {
    const c = doc.respostas.cliente || {};
    const lines = [`Pauta — próxima reunião com ${c.cliente_empresa || c.cliente_nome || 'cliente'}`, ''];
    [...ag.ia, ...ag.gaps.filter((g) => !ag.ia.length || ag.ia.length < 6)].slice(0, 12).forEach((q, i) => lines.push(`${i + 1}. ${q}`));
    return lines.join('\n');
  };
  const copy = async (txt, msg) => { try { await navigator.clipboard.writeText(txt); toast(msg, 'success'); } catch (_) { toast('Não consegui copiar. Selecione o texto manualmente.', 'error'); } };
  const done = doc.status === 'concluido';

  add(main,
    (pend || ia) ? h('div', { class: 'banner warn' },
      h('span', {}, [pend ? `${pend} sugestão${pend > 1 ? 'ões' : ''} pendente${pend > 1 ? 's' : ''}` : null, ia ? `${ia} campo${ia > 1 ? 's' : ''} preenchido${ia > 1 ? 's' : ''} pela IA sem revisão` : null].filter(Boolean).join(' · ')),
      h('button', { class: 'btn ghost sm', onclick: () => { tab = 'review'; reviewFilter = pend ? 'all' : 'ia'; renderDoc(); } }, 'Revisar')) : null,
    h('section', { class: 'panel' },
      h('div', { class: 'panel-head between' },
        h('h2', {}, 'Pauta da próxima reunião'),
        h('button', { class: 'btn ghost sm', onclick: () => copy(agendaText(), 'Pauta copiada') }, 'Copiar')),
      (ag.ia.length || ag.gaps.length) ? h('ol', { class: 'agenda' },
        ag.ia.map((q) => h('li', {}, q, h('span', { class: 'ia-badge' }, 'IA'))),
        ag.gaps.slice(0, Math.max(0, 10 - ag.ia.length)).map((q) => h('li', { class: 'muted' }, q)))
        : h('p', { class: 'muted small' }, 'Nenhuma lacuna importante.')),
    h('section', { class: 'panel' },
      h('div', { class: 'panel-head between' },
        h('h2', {}, 'Documento de requisitos'),
        h('div', { class: 'row gap wrap' },
          h('button', { class: 'btn ghost sm', onclick: () => copy(md, 'Markdown copiado') }, 'Copiar'),
          h('button', {
            class: 'btn ghost sm', onclick: () => {
              const c = doc.respostas.cliente || {};
              const a = h('a', { href: URL.createObjectURL(new Blob([md], { type: 'text/markdown' })), download: `requisitos-${norm(c.cliente_empresa || c.cliente_nome || 'agente').replace(/[^a-z0-9]+/g, '-')}.md` });
              a.click(); URL.revokeObjectURL(a.href);
            },
          }, 'Baixar .md'),
          h('button', { class: 'btn ghost sm', onclick: () => window.print() }, 'PDF'),
          h('button', { class: 'btn sm ' + (done ? 'ghost' : 'primary'), onclick: () => { doc.status = done ? 'rascunho' : 'concluido'; changed(); renderDoc(); } }, done ? 'Reabrir' : 'Marcar concluído'))),
      h('div', { class: 'print-head' },
        h('div', { class: 'brand' }, h('span', { class: 'mark' }, 'M'), h('span', {}, 'Monelytics')),
        h('div', { class: 'muted small' }, `Documento de requisitos · ${new Date().toLocaleDateString('pt-BR')}`)),
      h('article', { class: 'md', html: mdToHtml(md) })));
  if (mdChanged) { doc.documento_markdown = md; changed(); }
}

/* ============================== boot ============================== */
document.addEventListener('keydown', (e) => {
  if (doc && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save().then(() => toast('Salvo', 'success')); return; }
  if (!doc || tab !== 'live') return;
  if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) { e.preventDefault(); $('#capture-input')?.focus(); }
});

async function onSession(session) {
  if (!session) { user = null; renderLogin(); return; }
  if (user && user.id === session.user.id) return;
  user = session.user;
  const id = location.hash.slice(1);
  if (id) openDoc(id); else renderHome();
}

const { data: { session } } = await sb.auth.getSession();
onSession(session);
sb.auth.onAuthStateChange((event, s) => {
  if (event === 'SIGNED_IN') onSession(s);
  if (event === 'SIGNED_OUT') onSession(null);
});
