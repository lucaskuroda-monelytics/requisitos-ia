import { SUPABASE_URL, SUPABASE_ANON_KEY, TABLE_NAME } from './config.js';
import { SECTIONS, buildMarkdown } from './schema.js';

// window.supabase vem de assets/vendor/supabase.js (bundle UMD, carregado antes deste módulo)
const supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const LOCAL_KEY = 'docreq_agentes_current_v1';

let currentUser = null;
let currentSectionId = SECTIONS[0].id;
let autosaveTimer = null;
let navItemEls = {};
let state = freshState();

/* ---------------- state helpers ---------------- */
function freshState() {
  return {
    id: null,
    status: 'rascunho',
    respostas: {
      cliente: { data_reuniao: new Date().toISOString().slice(0, 10) },
    },
    documento_markdown: null,
    aiMeta: {},
  };
}

function isSectionFilled(section) {
  const s = state.respostas[section.id];
  if (!s) return false;
  if (section.type === 'scope-list') {
    return section.fields.some((f) => (s[f.key] || []).some((v) => v && v.trim()));
  }
  if (section.type === 'flow-builder') {
    return (s.items || []).length > 0;
  }
  return section.fields.some((f) => {
    const v = s[f.key];
    if (Array.isArray(v)) return v.length > 0;
    return v !== undefined && v !== null && v.toString().trim().length > 0;
  });
}

function persistLocal() {
  try { localStorage.setItem(LOCAL_KEY, JSON.stringify(state)); } catch (_) { /* storage full/unavailable, local backup is best-effort */ }
}

/* ---------------- toast ---------------- */
let toastTimer;
function toast(msg, type = '') {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = 'show ' + type;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
}

/* ---------------- autosave ---------------- */
let currentAutosaveKind = 'idle';
let lastSavedAt = null;

function formatRelative(date) {
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 10) return 'agora mesmo';
  if (diffSec < 60) return `há ${diffSec}s`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `há ${diffMin} min`;
  const diffHour = Math.floor(diffMin / 60);
  return `há ${diffHour}h`;
}

function setAutosaveStatus(kind, textOverride) {
  currentAutosaveKind = kind;
  if (kind === 'saved') lastSavedAt = new Date();
  const el = document.getElementById('autosave-status');
  const textEl = document.getElementById('autosave-text');
  el.className = 'autosave-status ' + (kind === 'saved' ? 'saved' : kind === 'saving' ? 'saving' : kind === 'error' ? 'error' : '');
  const map = {
    idle: 'Aguardando alterações',
    pending: 'Alterações pendentes…',
    saving: 'Salvando…',
    saved: lastSavedAt ? 'Salvo ' + formatRelative(lastSavedAt) : 'Salvo',
    error: 'Erro ao salvar (backup local ok)',
  };
  textEl.textContent = textOverride || map[kind] || '';
}

// mantém "Salvo há X min" atualizado sem precisar de nova ação do usuário
setInterval(() => {
  if (currentAutosaveKind === 'saved' && lastSavedAt) {
    document.getElementById('autosave-text').textContent = 'Salvo ' + formatRelative(lastSavedAt);
  }
}, 20000);

window.addEventListener('beforeunload', (e) => {
  if (currentAutosaveKind === 'pending' || currentAutosaveKind === 'saving') {
    e.preventDefault();
    e.returnValue = '';
  }
});

function scheduleAutosave() {
  persistLocal();
  setAutosaveStatus('pending');
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(persistToSupabase, 1200);
}

function buildRow() {
  const c = state.respostas.cliente || {};
  const o = state.respostas.objetivo || {};
  const p = state.respostas.publico_canais || {};
  return {
    status: state.status,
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
    respostas: state.respostas,
    documento_markdown: state.documento_markdown || null,
  };
}

async function persistToSupabase() {
  if (!currentUser) return;
  const clienteNome = (state.respostas.cliente?.cliente_nome || '').trim();
  if (!clienteNome) {
    setAutosaveStatus('idle', 'Preencha o nome do cliente para salvar na nuvem');
    return;
  }
  setAutosaveStatus('saving');
  const row = buildRow();
  try {
    if (state.id) {
      const { error } = await supabase.from(TABLE_NAME).update(row).eq('id', state.id);
      if (error) throw error;
    } else {
      row.created_by = currentUser.id;
      const { data, error } = await supabase.from(TABLE_NAME).insert(row).select('id').single();
      if (error) throw error;
      state.id = data.id;
      persistLocal();
    }
    setAutosaveStatus('saved');
  } catch (err) {
    console.error(err);
    setAutosaveStatus('error');
  }
}

/* ---------------- sidebar / nav / progress ---------------- */
function buildNav() {
  const nav = document.getElementById('nav-sections');
  nav.innerHTML = '';
  navItemEls = {};
  SECTIONS.forEach((s, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'nav-item';
    const index = document.createElement('span');
    index.className = 'nav-index';
    index.textContent = String(idx + 1).padStart(2, '0');
    const dot = document.createElement('span');
    dot.className = 'nav-dot';
    const label = document.createElement('span');
    label.textContent = s.title;
    label.style.cssText = 'flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
    btn.append(index, dot, label);
    btn.addEventListener('click', () => { switchSection(s.id); closeMobileNav(); });
    nav.appendChild(btn);
    navItemEls[s.id] = btn;
  });
}

function updateNavActive() {
  Object.entries(navItemEls).forEach(([id, el]) => el.classList.toggle('active', id === currentSectionId));
}

function updateProgressUI() {
  let filled = 0;
  SECTIONS.forEach((s) => {
    const ok = isSectionFilled(s);
    if (ok) filled += 1;
    navItemEls[s.id]?.classList.toggle('filled', ok);
  });
  const pct = Math.round((filled / SECTIONS.length) * 100);
  document.getElementById('progress-fill').style.width = pct + '%';
  document.getElementById('progress-label').textContent = `${filled} de ${SECTIONS.length} seções preenchidas`;
}

function updateSidebarMeta() {
  const c = state.respostas.cliente || {};
  document.getElementById('meta-client-name').textContent = c.cliente_nome || 'Novo atendimento';
  document.getElementById('meta-client-sub').textContent = c.cliente_empresa || c.cliente_segmento || 'Preencha os dados do cliente';
}

/* ---------------- mobile nav drawer ---------------- */
function openMobileNav() {
  document.getElementById('sidebar').classList.add('mobile-open');
  document.getElementById('sidebar-backdrop').classList.add('open');
}
function closeMobileNav() {
  document.getElementById('sidebar').classList.remove('mobile-open');
  document.getElementById('sidebar-backdrop').classList.remove('open');
}

/* ---------------- section rendering ---------------- */
function switchSection(id) {
  currentSectionId = id;
  renderSectionContent();
  updateNavActive();
  updateProgressUI();
}

function renderSectionContent() {
  const section = SECTIONS.find((s) => s.id === currentSectionId);
  document.getElementById('topbar-title').textContent = section.title;
  document.getElementById('topbar-hint').textContent = section.hint || '';
  const panel = document.getElementById('section-panel');
  panel.innerHTML = '';

  if (section.type === 'scope-list') renderScopeList(section, panel);
  else if (section.type === 'flow-builder') renderFlowBuilder(section, panel);
  else renderFormGrid(section, panel);
}

function clearAiFlag(sectionId, fieldKey, wrap, label) {
  const sectionMeta = state.aiMeta && state.aiMeta[sectionId];
  if (sectionMeta && sectionMeta[fieldKey]) {
    delete sectionMeta[fieldKey];
    wrap.classList.remove('ai-filled');
    label.querySelector('.ai-badge')?.remove();
  }
}

function renderFormGrid(section, panel) {
  const grid = document.createElement('div');
  grid.className = 'form-grid';
  const sectionState = (state.respostas[section.id] = state.respostas[section.id] || {});
  const sectionAiMeta = (state.aiMeta = state.aiMeta || {});
  const aiMeta = sectionAiMeta[section.id] || {};

  section.fields.forEach((f) => {
    const wrap = document.createElement('div');
    wrap.className = 'field' + (['textarea', 'checklist', 'radio'].includes(f.type) ? ' full' : '');
    const label = document.createElement('label');
    label.textContent = f.label + (f.required ? ' *' : '');
    wrap.appendChild(label);

    if (aiMeta[f.key]) {
      wrap.classList.add('ai-filled');
      const badge = document.createElement('span');
      badge.className = 'ai-badge';
      badge.textContent = 'IA';
      label.appendChild(badge);
    }

    if (['text', 'email', 'tel', 'date'].includes(f.type)) {
      const inp = document.createElement('input');
      inp.type = f.type;
      inp.value = sectionState[f.key] || '';
      if (f.placeholder) inp.placeholder = f.placeholder;
      inp.addEventListener('input', (e) => {
        clearAiFlag(section.id, f.key, wrap, label);
        sectionState[f.key] = e.target.value;
        scheduleAutosave();
        updateSidebarMeta();
        updateProgressUI();
      });
      wrap.appendChild(inp);
    } else if (f.type === 'textarea') {
      const ta = document.createElement('textarea');
      ta.value = sectionState[f.key] || '';
      if (f.placeholder) ta.placeholder = f.placeholder;
      ta.addEventListener('input', (e) => {
        clearAiFlag(section.id, f.key, wrap, label);
        sectionState[f.key] = e.target.value;
        scheduleAutosave();
        updateProgressUI();
      });
      wrap.appendChild(ta);
    } else if (f.type === 'select') {
      const sel = document.createElement('select');
      const blank = document.createElement('option');
      blank.value = '';
      blank.textContent = 'Selecione...';
      sel.appendChild(blank);
      f.options.forEach((o) => {
        const op = document.createElement('option');
        op.value = o;
        op.textContent = o;
        if (sectionState[f.key] === o) op.selected = true;
        sel.appendChild(op);
      });
      sel.addEventListener('change', (e) => {
        clearAiFlag(section.id, f.key, wrap, label);
        sectionState[f.key] = e.target.value;
        scheduleAutosave();
        updateProgressUI();
      });
      wrap.appendChild(sel);
    } else if (f.type === 'checklist') {
      sectionState[f.key] = sectionState[f.key] || [];
      const group = document.createElement('div');
      group.className = 'chip-group';
      f.options.forEach((o) => {
        const chip = document.createElement('div');
        chip.className = 'chip' + (sectionState[f.key].includes(o) ? ' selected' : '');
        chip.textContent = o;
        chip.addEventListener('click', () => {
          clearAiFlag(section.id, f.key, wrap, label);
          const arr = sectionState[f.key];
          const idx = arr.indexOf(o);
          if (idx > -1) arr.splice(idx, 1); else arr.push(o);
          chip.classList.toggle('selected');
          scheduleAutosave();
          updateProgressUI();
        });
        group.appendChild(chip);
      });
      wrap.appendChild(group);
    } else if (f.type === 'radio') {
      const group = document.createElement('div');
      group.className = 'radio-group';
      f.options.forEach((o) => {
        const opt = document.createElement('div');
        opt.className = 'radio-option' + (sectionState[f.key] === o ? ' selected' : '');
        const radio = document.createElement('input');
        radio.type = 'radio';
        radio.name = section.id + '-' + f.key;
        radio.checked = sectionState[f.key] === o;
        const span = document.createElement('span');
        span.textContent = o;
        opt.append(radio, span);
        opt.addEventListener('click', () => {
          clearAiFlag(section.id, f.key, wrap, label);
          sectionState[f.key] = o;
          group.querySelectorAll('.radio-option').forEach((el) => el.classList.remove('selected'));
          group.querySelectorAll('input[type=radio]').forEach((el) => (el.checked = false));
          opt.classList.add('selected');
          radio.checked = true;
          scheduleAutosave();
          updateProgressUI();
        });
        group.appendChild(opt);
      });
      wrap.appendChild(group);
    }

    grid.appendChild(wrap);
  });
  panel.appendChild(grid);
}

function renderScopeList(section, panel) {
  const escopo = (state.respostas.escopo = state.respostas.escopo || {});
  section.fields.forEach((f) => {
    escopo[f.key] = escopo[f.key] || [];
    const block = document.createElement('div');
    block.className = 'scope-block';
    const escopoAiMeta = ((state.aiMeta = state.aiMeta || {}).escopo = state.aiMeta.escopo || {});
    if (escopoAiMeta[f.key]) block.classList.add('ai-filled');
    const h4 = document.createElement('h4');
    h4.textContent = f.label;
    if (escopoAiMeta[f.key]) {
      const badge = document.createElement('span');
      badge.className = 'ai-badge';
      badge.textContent = 'IA';
      h4.appendChild(badge);
    }
    block.appendChild(h4);
    const itemsWrap = document.createElement('div');
    itemsWrap.className = 'scope-items';
    block.appendChild(itemsWrap);

    function clearScopeAiFlag() {
      if (escopoAiMeta[f.key]) {
        delete escopoAiMeta[f.key];
        block.classList.remove('ai-filled');
        h4.querySelector('.ai-badge')?.remove();
      }
    }

    function renderItems() {
      itemsWrap.innerHTML = '';
      const arr = escopo[f.key];
      if (!arr.length) {
        const empty = document.createElement('div');
        empty.className = 'scope-empty';
        empty.textContent = 'Nada adicionado ainda.';
        itemsWrap.appendChild(empty);
        return;
      }
      arr.forEach((val, idx) => {
        const row = document.createElement('div');
        row.className = 'scope-item';
        const inp = document.createElement('input');
        inp.type = 'text';
        inp.value = val;
        inp.placeholder = 'Descreva...';
        inp.addEventListener('input', (e) => {
          clearScopeAiFlag();
          arr[idx] = e.target.value;
          scheduleAutosave();
        });
        const rm = document.createElement('button');
        rm.type = 'button';
        rm.className = 'remove-btn';
        rm.innerHTML = '&times;';
        rm.addEventListener('click', () => {
          clearScopeAiFlag();
          arr.splice(idx, 1);
          renderItems();
          scheduleAutosave();
          updateProgressUI();
        });
        row.append(inp, rm);
        itemsWrap.appendChild(row);
      });
    }
    renderItems();

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'btn btn-ghost btn-sm';
    addBtn.textContent = '+ Adicionar';
    addBtn.addEventListener('click', () => {
      escopo[f.key].push('');
      renderItems();
      const inputs = itemsWrap.querySelectorAll('input');
      if (inputs.length) inputs[inputs.length - 1].focus();
      scheduleAutosave();
      updateProgressUI();
    });
    block.appendChild(addBtn);
    panel.appendChild(block);
  });
}

function labeledTextarea(label, value, onChange) {
  const wrap = document.createElement('div');
  wrap.style.marginBottom = '2px';
  const lbl = document.createElement('label');
  lbl.textContent = label;
  lbl.style.cssText = 'display:block;font-size:13px;font-weight:600;margin-bottom:6px;';
  const ta = document.createElement('textarea');
  ta.value = value || '';
  ta.style.cssText = 'width:100%;min-height:60px;padding:9px 11px;border:1px solid var(--border);border-radius:8px;outline:none;resize:vertical;';
  ta.addEventListener('input', (e) => onChange(e.target.value));
  wrap.append(lbl, ta);
  return wrap;
}

function renderFlowBuilder(section, panel) {
  const fluxos = (state.respostas.fluxos = state.respostas.fluxos || { items: [] });
  fluxos.items = fluxos.items || [];
  const listWrap = document.createElement('div');
  panel.appendChild(listWrap);

  function renderList() {
    listWrap.innerHTML = '';
    if (!fluxos.items.length) {
      const empty = document.createElement('div');
      empty.className = 'flow-empty';
      empty.textContent = 'Nenhum fluxo cadastrado. Adicione o primeiro fluxo de conversa.';
      listWrap.appendChild(empty);
    }
    fluxos.items.forEach((flow, fi) => {
      const card = document.createElement('div');
      card.className = 'flow-card' + (flow._aiFilled ? ' ai-filled' : '');

      function clearFlowAiFlag() {
        if (flow._aiFilled) {
          flow._aiFilled = false;
          card.classList.remove('ai-filled');
          card.querySelector('.ai-badge')?.remove();
        }
      }

      const header = document.createElement('div');
      header.className = 'flow-card-header';
      const nameInput = document.createElement('input');
      nameInput.className = 'flow-name';
      nameInput.placeholder = `Fluxo ${fi + 1}: ex. Dúvida sobre preço`;
      nameInput.value = flow.nome || '';
      nameInput.addEventListener('input', (e) => {
        clearFlowAiFlag();
        flow.nome = e.target.value;
        scheduleAutosave();
      });
      const rmFlow = document.createElement('button');
      rmFlow.type = 'button';
      rmFlow.className = 'btn btn-ghost btn-sm';
      rmFlow.textContent = 'Remover fluxo';
      rmFlow.addEventListener('click', () => {
        fluxos.items.splice(fi, 1);
        renderList();
        scheduleAutosave();
        updateProgressUI();
      });
      header.append(nameInput);
      if (flow._aiFilled) {
        const badge = document.createElement('span');
        badge.className = 'ai-badge';
        badge.textContent = 'IA';
        header.appendChild(badge);
      }
      header.append(rmFlow);
      card.appendChild(header);

      const body = document.createElement('div');
      body.className = 'flow-card-body';

      body.appendChild(labeledTextarea('O que o cliente pergunta/diz (gatilho)', flow.gatilho, (v) => { clearFlowAiFlag(); flow.gatilho = v; scheduleAutosave(); }));
      body.appendChild(labeledTextarea('Resposta/ação base do agente', flow.resposta_base, (v) => { clearFlowAiFlag(); flow.resposta_base = v; scheduleAutosave(); }));

      const branchWrap = document.createElement('div');
      const branchLabel = document.createElement('label');
      branchLabel.textContent = 'Ramificações (se / então)';
      branchLabel.style.cssText = 'display:block;font-size:13px;font-weight:600;margin-bottom:6px;';
      branchWrap.appendChild(branchLabel);
      const branchList = document.createElement('div');
      branchList.className = 'branch-list';
      flow.ramificacoes = flow.ramificacoes || [];

      function renderBranches() {
        branchList.innerHTML = '';
        flow.ramificacoes.forEach((ram, ri) => {
          const row = document.createElement('div');
          row.className = 'branch-row';
          const arrow = document.createElement('div');
          arrow.className = 'arrow';
          arrow.textContent = '→';
          const condInput = document.createElement('input');
          condInput.placeholder = 'Se o cliente disser / condição...';
          condInput.value = ram.condicao || '';
          condInput.addEventListener('input', (e) => { ram.condicao = e.target.value; scheduleAutosave(); });
          const respInput = document.createElement('input');
          respInput.placeholder = 'Resposta/ação do agente';
          respInput.value = ram.resposta_acao || '';
          respInput.addEventListener('input', (e) => { ram.resposta_acao = e.target.value; scheduleAutosave(); });
          const rmBtn = document.createElement('button');
          rmBtn.type = 'button';
          rmBtn.className = 'remove-btn';
          rmBtn.innerHTML = '&times;';
          rmBtn.addEventListener('click', () => {
            flow.ramificacoes.splice(ri, 1);
            renderBranches();
            scheduleAutosave();
          });
          row.append(arrow, condInput, respInput, rmBtn);
          branchList.appendChild(row);
        });
      }
      renderBranches();
      branchWrap.appendChild(branchList);

      const addBranchBtn = document.createElement('button');
      addBranchBtn.type = 'button';
      addBranchBtn.className = 'btn btn-ghost btn-sm';
      addBranchBtn.textContent = '+ Ramificação';
      addBranchBtn.style.marginTop = '8px';
      addBranchBtn.addEventListener('click', () => {
        flow.ramificacoes.push({ condicao: '', resposta_acao: '' });
        renderBranches();
        scheduleAutosave();
      });
      branchWrap.appendChild(addBranchBtn);
      body.appendChild(branchWrap);

      const escRow = document.createElement('div');
      escRow.className = 'escalate-row';
      const escCheck = document.createElement('input');
      escCheck.type = 'checkbox';
      escCheck.checked = !!flow.escalar_humano;
      const escLabel = document.createElement('span');
      escLabel.textContent = 'Escalar p/ humano';
      const escText = document.createElement('input');
      escText.type = 'text';
      escText.placeholder = 'Quando escalar para humano neste fluxo...';
      escText.value = flow.escalar_quando || '';
      escText.disabled = !flow.escalar_humano;
      escCheck.addEventListener('change', (e) => {
        flow.escalar_humano = e.target.checked;
        escText.disabled = !e.target.checked;
        scheduleAutosave();
      });
      escText.addEventListener('input', (e) => { flow.escalar_quando = e.target.value; scheduleAutosave(); });
      escRow.append(escCheck, escLabel, escText);
      body.appendChild(escRow);

      card.appendChild(body);
      listWrap.appendChild(card);
    });
  }
  renderList();

  const addFlowBtn = document.createElement('button');
  addFlowBtn.type = 'button';
  addFlowBtn.className = 'btn btn-primary btn-sm';
  addFlowBtn.textContent = '+ Adicionar fluxo';
  addFlowBtn.style.marginTop = '4px';
  addFlowBtn.addEventListener('click', () => {
    fluxos.items.push({ nome: '', gatilho: '', resposta_base: '', ramificacoes: [], escalar_humano: false, escalar_quando: '' });
    renderList();
    scheduleAutosave();
    updateProgressUI();
  });
  panel.appendChild(addFlowBtn);
}

/* ---------------- doc panel ---------------- */
function openDocPanel() {
  document.getElementById('doc-panel').classList.add('open');
  document.getElementById('backdrop').classList.add('open');
}
function closeDocPanel() {
  document.getElementById('doc-panel').classList.remove('open');
  document.getElementById('backdrop').classList.remove('open');
}

function generateDoc() {
  const missing = SECTIONS.filter((s) => !isSectionFilled(s)).map((s) => s.title);
  if (missing.length) {
    const ok = confirm(
      `As seguintes seções ainda não foram preenchidas:\n\n${missing.join('\n')}\n\nGerar o documento mesmo assim?`
    );
    if (!ok) return;
  }
  const md = buildMarkdown(state);
  state.documento_markdown = md;
  document.getElementById('doc-body').textContent = md;
  openDocPanel();
  scheduleAutosave();
}

/* ---------------- import (pré-preenchimento via IA) ---------------- */
function openImportModal() {
  document.getElementById('import-error').textContent = '';
  document.getElementById('import-modal').classList.remove('hidden');
  document.getElementById('import-textarea').focus();
}
function closeImportModal() {
  document.getElementById('import-modal').classList.add('hidden');
  document.getElementById('import-file').value = '';
  document.getElementById('import-file-name').textContent = '';
}

function handleImportFile(e) {
  const file = e.target.files[0];
  const nameEl = document.getElementById('import-file-name');
  const errEl = document.getElementById('import-error');
  errEl.textContent = '';
  if (!file) return;

  const reader = new FileReader();
  reader.onload = () => {
    document.getElementById('import-textarea').value = reader.result;
    nameEl.textContent = file.name;
  };
  reader.onerror = () => {
    errEl.textContent = 'Não deu pra ler esse arquivo. Tente colar o texto direto.';
  };
  reader.readAsText(file);
}

// Só preenche campos que ainda estão vazios — nunca sobrescreve o que já foi digitado.
function mergeExtracted(extracted) {
  let filled = 0;
  const r = state.respostas;
  const aiMeta = (state.aiMeta = state.aiMeta || {});

  SECTIONS.forEach((section) => {
    const incoming = extracted[section.id];
    if (!incoming) return;

    if (section.type === 'flow-builder') {
      const current = (r.fluxos = r.fluxos || { items: [] });
      current.items = current.items || [];
      if (current.items.length === 0 && Array.isArray(incoming.items) && incoming.items.length) {
        current.items = incoming.items
          .filter((f) => f.nome || f.gatilho || f.resposta_base)
          .map((f) => ({ ...f, _aiFilled: true }));
        filled += current.items.length;
      }
      return;
    }

    const current = (r[section.id] = r[section.id] || {});
    const sectionMeta = (aiMeta[section.id] = aiMeta[section.id] || {});
    section.fields.forEach((f) => {
      const incomingVal = incoming[f.key];
      if (incomingVal === undefined) return;
      if (Array.isArray(incomingVal)) {
        const clean = incomingVal.filter((v) => v && v.toString().trim());
        if ((!current[f.key] || current[f.key].length === 0) && clean.length) {
          current[f.key] = clean;
          sectionMeta[f.key] = true;
          filled += 1;
        }
      } else {
        const clean = (incomingVal || '').toString().trim();
        if (!current[f.key] && clean) {
          current[f.key] = clean;
          sectionMeta[f.key] = true;
          filled += 1;
        }
      }
    });
  });

  return filled;
}

async function runImport() {
  const textarea = document.getElementById('import-textarea');
  const errEl = document.getElementById('import-error');
  const btn = document.getElementById('btn-run-import');
  const texto = textarea.value.trim();
  errEl.textContent = '';

  if (!texto) {
    errEl.textContent = 'Cole o texto da reunião antes de importar.';
    return;
  }

  btn.disabled = true;
  btn.innerHTML = '<span class="spinner"></span> Importando...';
  try {
    const { data, error } = await supabase.functions.invoke('extract-doc-requisitos', {
      body: { texto },
    });
    if (error) throw error;
    if (!data || !data.respostas) throw new Error('Resposta inesperada da função de importação.');

    const filled = mergeExtracted(data.respostas);
    closeImportModal();
    textarea.value = '';
    switchSection(SECTIONS[0].id);
    updateSidebarMeta();
    updateProgressUI();
    scheduleAutosave();
    toast(`${filled} campos pré-preenchidos — revise antes da reunião`, 'success');
  } catch (err) {
    console.error(err);
    let detail = '';
    if (err?.context?.json) {
      try {
        const body = await err.context.json();
        detail = body?.error || body?.detail || '';
      } catch (_) { /* corpo do erro não era JSON, segue com mensagem genérica */ }
    }
    errEl.textContent = detail
      ? `Não deu pra importar: ${detail}`
      : 'Não deu pra importar. Confira se a chave da OpenAI está configurada e tente de novo.';
  } finally {
    btn.disabled = false;
    btn.textContent = 'Importar e pré-preencher';
  }
}

/* ---------------- drafts modal ---------------- */
let draftsCache = [];

function renderDraftsList(rows) {
  const list = document.getElementById('drafts-list');
  if (!rows.length) {
    list.innerHTML = '<div style="padding:20px;color:var(--text-muted);font-size:13px;">Nenhum atendimento encontrado.</div>';
    return;
  }
  list.innerHTML = '';
  rows.forEach((row) => {
    const item = document.createElement('div');
    item.className = 'draft-row';
    const info = document.createElement('div');
    info.className = 'draft-info';
    const name = document.createElement('div');
    name.className = 'name';
    name.textContent = row.cliente_nome || '(sem nome)';
    const meta = document.createElement('div');
    meta.className = 'meta';
    meta.textContent = [row.cliente_empresa, new Date(row.updated_at).toLocaleString('pt-BR')].filter(Boolean).join(' · ');
    info.append(name, meta);
    const dupBtn = document.createElement('button');
    dupBtn.type = 'button';
    dupBtn.className = 'btn btn-ghost btn-sm btn-duplicate';
    dupBtn.textContent = 'Duplicar';
    dupBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      duplicateDraft(row.id);
    });
    const badge = document.createElement('span');
    badge.className = 'status-badge ' + row.status;
    badge.textContent = row.status === 'concluido' ? 'Concluído' : 'Rascunho';
    item.append(info, dupBtn, badge);
    item.addEventListener('click', () => loadDraft(row.id));
    list.appendChild(item);
  });
}

async function openDrafts() {
  document.getElementById('drafts-modal').classList.remove('hidden');
  const searchInput = document.getElementById('drafts-search');
  searchInput.value = '';
  const list = document.getElementById('drafts-list');
  list.innerHTML = '<div style="padding:20px;color:var(--text-muted);font-size:13px;">Carregando...</div>';
  const { data, error } = await supabase
    .from(TABLE_NAME)
    .select('id,cliente_nome,cliente_empresa,status,updated_at')
    .order('updated_at', { ascending: false })
    .limit(50);
  if (error) {
    list.innerHTML = '<div style="padding:20px;color:var(--danger);font-size:13px;">Erro ao carregar atendimentos.</div>';
    console.error(error);
    return;
  }
  draftsCache = data || [];
  if (!draftsCache.length) {
    list.innerHTML = '<div style="padding:20px;color:var(--text-muted);font-size:13px;">Nenhum atendimento salvo ainda.</div>';
    return;
  }
  renderDraftsList(draftsCache);
}

document.getElementById('drafts-search').addEventListener('input', (e) => {
  const q = e.target.value.trim().toLowerCase();
  if (!q) { renderDraftsList(draftsCache); return; }
  const filtered = draftsCache.filter((row) =>
    (row.cliente_nome || '').toLowerCase().includes(q) ||
    (row.cliente_empresa || '').toLowerCase().includes(q)
  );
  renderDraftsList(filtered);
});

function closeDrafts() {
  document.getElementById('drafts-modal').classList.add('hidden');
}

async function duplicateDraft(id) {
  const { data, error } = await supabase.from(TABLE_NAME).select('respostas').eq('id', id).single();
  if (error) {
    toast('Erro ao duplicar atendimento', 'error');
    console.error(error);
    return;
  }
  state = {
    id: null,
    status: 'rascunho',
    respostas: JSON.parse(JSON.stringify(data.respostas || {})),
    documento_markdown: null,
    aiMeta: {},
  };
  persistLocal();
  closeDrafts();
  currentSectionId = SECTIONS[0].id;
  switchSection(currentSectionId);
  updateSidebarMeta();
  updateProgressUI();
  scheduleAutosave();
  toast('Atendimento duplicado — edite os dados do novo cliente', 'success');
}

async function loadDraft(id) {
  const { data, error } = await supabase.from(TABLE_NAME).select('*').eq('id', id).single();
  if (error) {
    toast('Erro ao carregar atendimento', 'error');
    console.error(error);
    return;
  }
  state = {
    id: data.id,
    status: data.status,
    respostas: data.respostas || {},
    documento_markdown: data.documento_markdown,
    aiMeta: {},
  };
  persistLocal();
  closeDrafts();
  currentSectionId = SECTIONS[0].id;
  switchSection(currentSectionId);
  updateSidebarMeta();
  updateProgressUI();
  toast('Atendimento carregado');
}

/* ---------------- auth ---------------- */
function showLogin() {
  currentUser = null;
  document.getElementById('login-screen').classList.remove('hidden');
  document.getElementById('app-shell').classList.add('hidden');
}

function onLogin(user) {
  currentUser = user;
  document.getElementById('login-screen').classList.add('hidden');
  document.getElementById('app-shell').classList.remove('hidden');
  document.getElementById('user-email').textContent = user.email;

  try {
    const saved = localStorage.getItem(LOCAL_KEY);
    if (saved) state = JSON.parse(saved);
  } catch (_) { /* corrupted local backup, ignore and start fresh */ }
  state.aiMeta = state.aiMeta || {};

  buildNav();
  currentSectionId = SECTIONS[0].id;
  switchSection(currentSectionId);
  updateSidebarMeta();
  updateProgressUI();
}

async function initAuth() {
  const { data: { session } } = await supabase.auth.getSession();
  if (session) onLogin(session.user); else showLogin();
  supabase.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_IN' && session) onLogin(session.user);
    if (event === 'SIGNED_OUT') showLogin();
  });
}

/* ---------------- wire up DOM events ---------------- */
document.getElementById('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = document.getElementById('login-email').value.trim();
  const password = document.getElementById('login-password').value;
  const errEl = document.getElementById('login-error');
  const btn = document.getElementById('login-submit');
  errEl.textContent = '';
  btn.disabled = true;
  btn.textContent = 'Entrando...';
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  btn.disabled = false;
  btn.textContent = 'Entrar';
  if (error) errEl.textContent = 'E-mail ou senha inválidos.';
});

document.getElementById('btn-logout').addEventListener('click', () => supabase.auth.signOut());

document.getElementById('btn-new').addEventListener('click', () => {
  if (!confirm('Iniciar um novo atendimento? As respostas atuais continuam salvas no histórico.')) return;
  state = freshState();
  persistLocal();
  currentSectionId = SECTIONS[0].id;
  switchSection(currentSectionId);
  updateSidebarMeta();
  updateProgressUI();
  setAutosaveStatus('idle');
  closeMobileNav();
});

document.getElementById('btn-drafts').addEventListener('click', () => { openDrafts(); closeMobileNav(); });
document.getElementById('btn-import').addEventListener('click', openImportModal);
document.getElementById('btn-close-import').addEventListener('click', closeImportModal);
document.getElementById('btn-cancel-import').addEventListener('click', closeImportModal);
document.getElementById('btn-run-import').addEventListener('click', runImport);
document.getElementById('import-file').addEventListener('change', handleImportFile);
document.getElementById('btn-mobile-nav').addEventListener('click', openMobileNav);
document.getElementById('sidebar-backdrop').addEventListener('click', closeMobileNav);
document.getElementById('btn-close-drafts').addEventListener('click', closeDrafts);

document.getElementById('btn-save-now').addEventListener('click', () => {
  clearTimeout(autosaveTimer);
  persistToSupabase().then(() => {
    if (state.id) toast('Salvo!', 'success');
  });
});

document.getElementById('btn-generate').addEventListener('click', generateDoc);
document.getElementById('btn-close-doc').addEventListener('click', closeDocPanel);
document.getElementById('backdrop').addEventListener('click', closeDocPanel);

document.getElementById('btn-copy-doc').addEventListener('click', () => {
  navigator.clipboard.writeText(state.documento_markdown || '').then(() => toast('Markdown copiado!', 'success'));
});

document.getElementById('btn-download-doc').addEventListener('click', () => {
  const md = state.documento_markdown || '';
  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const clientSlug = (state.respostas.cliente?.cliente_empresa || state.respostas.cliente?.cliente_nome || 'agente')
    .toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
  a.href = url;
  a.download = `doc-requisitos-${clientSlug || 'agente'}.md`;
  a.click();
  URL.revokeObjectURL(url);
});

document.getElementById('btn-print-doc').addEventListener('click', () => {
  const md = state.documento_markdown || '';
  const escaped = md.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const w = window.open('', '_blank');
  if (!w) { toast('Permita pop-ups para imprimir o documento', 'error'); return; }
  w.document.write(`<!DOCTYPE html><html><head><title>Documento de Requisitos</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; padding: 40px; max-width: 760px; margin: 0 auto; line-height: 1.6; color: #17171f; }
  pre { white-space: pre-wrap; word-wrap: break-word; font-family: inherit; font-size: 13px; }
</style>
</head><body><pre>${escaped}</pre></body></html>`);
  w.document.close();
  w.focus();
  w.print();
});

document.getElementById('btn-finish-doc').addEventListener('click', async () => {
  state.status = 'concluido';
  clearTimeout(autosaveTimer);
  await persistToSupabase();
  toast('Documento concluído e salvo!', 'success');
});

initAuth();
