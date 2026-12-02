// Quadro de tarefas (§12.1): colunas por etapa do fluxo, filtros, arrastar (mouse e toque) e "Mover para…".
// Arrastar só executa transições válidas e sempre com confirmação inline no cartão.
import { SECTORS } from '../config.js';
import { h, toast, agentById, agentName, statusChip, priorityChip, dueChip, dueInfo, prioById, PRIORITIES, statusLabel } from './dom.js';
import { docs } from './docs.js';
import { session } from './session.js';
import { users } from './users.js';
import { projects } from './projects.js';
import { scene } from './scene-bridge.js';
import { agentFace } from './faces.js';
import { docAction, afterAction } from './actions.js';

export const COLUMNS = [
  { id: 'gerando', name: 'Gerando', hint: 'A IA está trabalhando', st: ['gerando', 'revisando'] },
  { id: 'juridico', name: 'Jurídico', hint: 'Validação do Coordenador Jurídico', st: ['pendente_juridico'] },
  { id: 'diretor', name: 'Diretor', hint: 'Aguardando o aval', st: ['pendente_diretor'] },
  { id: 'aprovado', name: 'Aprovado', hint: 'Liberado para download', st: ['aprovado'] },
  { id: 'devolvido', name: 'Devolvido / Erro', hint: 'Precisa de ajuste', st: ['devolvido', 'erro'] },
];
const colOfStatus = (s) => COLUMNS.find((c) => c.st.includes(s))?.id || null;
const colName = (id) => COLUMNS.find((c) => c.id === id)?.name || id;
/** Transições válidas do quadro: origem>destino → ação da API */
const MOVES = { 'juridico>diretor': 'validate', 'diretor>aprovado': 'approve', 'juridico>devolvido': 'return', 'diretor>devolvido': 'return' };
const ACTION_TXT = {
  validate: { q: 'Validar e enviar ao Diretor?', yes: 'Confirmar validação', what: 'validação' },
  approve: { q: 'Dar o aval do Diretor?', yes: 'Confirmar aval', what: 'aval' },
  return: { q: 'Devolver para ajuste?', yes: 'Confirmar devolução', what: 'devolução' },
};
const validTargets = (from) => Object.keys(MOVES).filter((k) => k.startsWith(from + '>')).map((k) => k.split('>')[1]);
const mobileMQ = matchMedia('(max-width: 760px)');

const ICON_MSG = '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path fill="currentColor" d="M2 3.5A1.5 1.5 0 0 1 3.5 2h9A1.5 1.5 0 0 1 14 3.5v6a1.5 1.5 0 0 1-1.5 1.5H7l-3 3v-3h-.5A1.5 1.5 0 0 1 2 9.5z"/></svg>';

/** @param {HTMLElement} root @param {{ openDoc:(id)=>void, newTask:()=>void }} o */
export function mountBoard(root, { openDoc, newTask }) {
  const f = { assignee: '', priority: '', sector: '', late: false, mine: false };
  let pend = null;          // { id, action, step:'confirm'|'self'|'busy', note, err }
  let menuFor = null;       // id do cartão com o menu "Mover para…" aberto
  const openProjects = new Set();
  const cardCache = new Map();   // id → { sig, el }
  let visible = false;
  let lastSync = 0;
  let placed = false;

  // ------------------------------------------------------------ barra
  const sel = (id, label, opts) => h('label.bf', { for: id }, h('span', {}, label), h('select', { id }, ...opts));
  const fAss = sel('bfAssignee', 'Responsável', [h('option', { value: '' }, 'Todos')]);
  const fPrio = sel('bfPrio', 'Prioridade', [h('option', { value: '' }, 'Todas'), ...PRIORITIES.map((p) => h('option', { value: p.id }, p.name))]);
  const fSec = sel('bfSector', 'Setor', [h('option', { value: '' }, 'Todos'), ...SECTORS.filter((s) => s.id !== 'equipe').map((s) => h('option', { value: s.id }, s.name))]);
  const chk = (id, label) => h('label.check.bf-check', { for: id }, h('input', { type: 'checkbox', id }), h('span', {}, label));
  const fLate = chk('bfLate', 'Só vencidas');
  const fMine = chk('bfMine', 'Só minhas');
  const clearBtn = h('button.btn.ghost.small', { type: 'button', id: 'bfClear', hidden: true }, 'Limpar filtros');
  const filtersToggle = h('button.btn.sec.small.bf-toggle', { type: 'button', id: 'bfToggle', 'aria-expanded': 'false', 'aria-controls': 'bFilters' }, 'Filtros');
  const filters = h('div.b-filters', { id: 'bFilters', role: 'group', 'aria-label': 'Filtros do quadro' }, fAss, fPrio, fSec, fLate, fMine, clearBtn);
  const countEl = h('span.b-count', { id: 'bCount', 'aria-live': 'polite' });
  const liveEl = h('p.sr-only', { 'aria-live': 'assertive', id: 'bLive' });
  const heading = h('h2', { id: 'boardTitle', tabindex: '-1' }, 'Quadro de tarefas');
  const newBtn = h('button.btn', { type: 'button', id: 'boardNew', onclick: () => newTask() }, h('span', { 'aria-hidden': 'true' }, '+'), ' Nova tarefa');
  const bar = h('div.area-head', {},
    h('div.area-title', {}, heading, h('p.hint', {}, 'Arraste um cartão para validar, aprovar ou devolver — ou use “Mover para…”.')),
    h('div.area-actions', {}, countEl, filtersToggle, newBtn));
  filtersToggle.addEventListener('click', () => {
    const open = !filters.classList.contains('open');
    filters.classList.toggle('open', open);
    filtersToggle.setAttribute('aria-expanded', open);
  });

  const $in = (el) => el.querySelector('select,input');
  const readFilters = () => {
    f.assignee = $in(fAss).value; f.priority = $in(fPrio).value; f.sector = $in(fSec).value;
    f.late = $in(fLate).checked; f.mine = $in(fMine).checked;
    render();
  };
  [fAss, fPrio, fSec, fLate, fMine].forEach((el) => $in(el).addEventListener('change', readFilters));
  clearBtn.addEventListener('click', () => {
    $in(fAss).value = ''; $in(fPrio).value = ''; $in(fSec).value = ''; $in(fLate).checked = false; $in(fMine).checked = false;
    readFilters(); filtersToggle.focus();
  });
  function fillAssignees() {
    const s = $in(fAss), cur = s.value;
    s.replaceChildren(h('option', { value: '' }, 'Todos'), ...users.list.map((u) => h('option', { value: u.email }, u.email === session.email ? `${u.name} (eu)` : u.name)));
    s.value = cur;
  }

  // ------------------------------------------------------------ colunas
  const cols = {};
  const scroller = h('div.b-cols', { id: 'boardCols' });
  for (const c of COLUMNS) {
    const count = h('span.b-col-n');
    const list = h('ul.b-list', { 'aria-labelledby': 'bcol-h-' + c.id });
    const el = h('section.b-col.bc-' + c.id, { dataset: { col: c.id }, 'aria-labelledby': 'bcol-h-' + c.id },
      h('header.b-col-head', {}, h('h3', { id: 'bcol-h-' + c.id }, c.name), count, h('small', {}, c.hint)), list);
    cols[c.id] = { el, list, count };
    scroller.append(el);
  }
  const dots = h('div.b-dots', { 'aria-hidden': 'true' }, ...COLUMNS.map((c) => h('button', { type: 'button', tabindex: '-1', dataset: { col: c.id },
    onclick: () => cols[c.id].el.scrollIntoView({ behavior: 'smooth', inline: 'start', block: 'nearest' }) }, c.name)));
  scroller.addEventListener('scroll', () => {
    if (!mobileMQ.matches) return;
    const i = Math.round(scroller.scrollLeft / (cols.gerando.el.offsetWidth + 12));
    [...dots.children].forEach((b, j) => b.classList.toggle('on', j === i));
  }, { passive: true });

  root.append(h('div.area.board', {}, bar, filters, dots, scroller, liveEl));

  // ------------------------------------------------------------ dados
  function matches(d) {
    if (f.assignee && (d.assignee || d.createdBy) !== f.assignee) return false;
    if (f.priority && (d.priority || 'media') !== f.priority) return false;
    if (f.sector && agentById[d.agent]?.sector !== f.sector) return false;
    if (f.late && !dueInfo(d)?.overdue) return false;
    if (f.mine && (d.assignee || d.createdBy) !== session.email) return false;
    return true;
  }
  const sortKey = (d) => [dueInfo(d)?.overdue ? 0 : 1, prioById[d.priority || 'media']?.rank ?? 2, d.dueDate || '9999', -(Date.parse(d.updatedAt || d.createdAt) || 0)];
  function cmp(a, b) {
    const x = sortKey(a), y = sortKey(b);
    for (let i = 0; i < x.length; i++) { if (x[i] < y[i]) return -1; if (x[i] > y[i]) return 1; }
    return 0;
  }

  function items() {
    const out = Object.fromEntries(COLUMNS.map((c) => [c.id, []]));
    const groups = projects.groups();
    const pendingProj = new Map(groups.filter((g) => !g.consolidated && g.parts.length).map((g) => [g.id, g]));
    for (const d of docs.list) {
      if (d.part) continue;                              // partes aparecem dentro do cartão do projeto
      const c = colOfStatus(d.status);
      if (c && matches(d)) out[c].push({ kind: 'doc', d });
    }
    for (const g of pendingProj.values()) {
      const p = g.project || {};
      const first = g.parts[0];
      const pseudo = { ...first, priority: p.priority || first.priority, dueDate: p.dueDate || first.dueDate, assignee: p.assignee || first.assignee, status: 'gerando', agent: (p.agents || [first.agent])[0] };
      const failed = g.parts.some((x) => x.status === 'erro');
      if (matches(pseudo)) out[failed ? 'devolvido' : 'gerando'].push({ kind: 'proj', g, d: pseudo, failed });
    }
    for (const c of COLUMNS) out[c.id].sort((a, b) => cmp(a.d, b.d));
    return out;
  }

  // ------------------------------------------------------------ cartões
  function cardSig(d) {
    return [d.title, d.status, d.priority, d.dueDate, d.assignee, d.assigneeName, d.version, d.messages ?? d.thread?.length, d.updatedAt, scene.hasPortrait,
      pend?.id === d.id ? pend.action + pend.step + (pend.err || '') : '', menuFor === d.id].join('|');
  }

  function docCard(d) {
    const sig = cardSig(d);
    const hit = cardCache.get(d.id);
    if (hit && hit.sig === sig) return hit.el;
    const a = agentById[d.agent];
    const col = colOfStatus(d.status);
    const di = dueInfo(d);
    const nMsg = d.messages ?? d.thread?.length ?? 0;
    const assName = d.assigneeName || (d.assignee ? users.name(d.assignee) : '');
    const open = h('button.bc-open', { type: 'button', dataset: { id: d.id }, onclick: (e) => { if (dragJustEnded) { e.preventDefault(); return; } openDoc(d.id); },
      'aria-label': `${d.title || '(sem título)'} — ${statusLabel(d.status)}, prioridade ${(prioById[d.priority] || prioById.media).name}${di ? ', ' + di.text : ''}${assName ? ', responsável ' + assName : ''}` },
    h('span.bc-chips', {}, priorityChip(d.priority), dueChip(d), d.status === 'revisando' || d.status === 'erro' ? statusChip(d.status) : null,
      d.projectId ? h('span.chip.tag-proj', {}, 'Projeto') : null),
    h('span.bc-title', {}, d.title || '(sem título)'),
    h('span.bc-foot', {},
      agentFace(d.agent, 'bc-face'),
      h('span.bc-who', {}, h('b', {}, a?.short || a?.name || d.agent), assName ? h('small', {}, 'Resp.: ' + assName) : null),
      h('span.bc-stats', {},
        d.version > 1 ? h('span.bc-v', { title: 'Versão ' + d.version }, 'v' + d.version) : null,
        nMsg ? h('span.bc-msg', { title: `${nMsg} ${nMsg === 1 ? 'mensagem' : 'mensagens'}` }, h('span', { html: ICON_MSG }), String(nMsg)) : null)));
    const targets = col ? validTargets(col) : [];
    const moveBtn = h('button.icon-btn.small.bc-move', { type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': menuFor === d.id ? 'true' : 'false',
      'aria-label': `Mover para… (${d.title || 'cartão'})`, title: 'Mover para…', dataset: { id: d.id }, onclick: () => toggleMenu(d.id) }, '⋯');
    const li = h('li.bcard' + (di?.overdue ? '.late' : '') + (pend?.id === d.id ? '.pending' : ''), { dataset: { id: d.id, col } }, open, moveBtn);
    if (menuFor === d.id) li.append(moveMenu(d, col, targets));
    if (pend?.id === d.id) li.append(confirmBox(d));
    li.classList.add('draggable'); attachDrag(li, d);   // sem destino válido também arrasta, para explicar o porquê
    cardCache.set(d.id, { sig, el: li });
    return li;
  }

  function projCard({ g, d, failed }) {
    const p = g.project || {};
    const id = 'proj:' + g.id;
    const expanded = openProjects.has(g.id);
    const agents = p.agents || g.parts.map((x) => x.agent);
    const title = p.title || String(g.parts[0]?.title || 'Projeto').replace(/\s+[—-]\s+[^—-]+$/, '');
    const total = g.total || agents.length, done = g.done || 0;
    const sig = [title, done, total, failed, expanded, g.parts.map((x) => x.status).join(','), d.priority, d.dueDate, scene.hasPortrait].join('|');
    const hit = cardCache.get(id);
    if (hit && hit.sig === sig) return hit.el;
    const toggle = h('button.bc-open', { type: 'button', 'aria-expanded': expanded ? 'true' : 'false', dataset: { project: g.id },
      onclick: () => { expanded ? openProjects.delete(g.id) : openProjects.add(g.id); render(); } },
    h('span.bc-chips', {}, h('span.chip.tag-proj', {}, `Projeto · ${agents.length} especialistas`), priorityChip(d.priority), dueChip(d)),
    h('span.bc-title', {}, title),
    h('span.bc-faces', {}, ...agents.slice(0, 5).map((ag) => agentFace(ag, 'bc-face'))),
    h('span.bc-progress', {},
      h('progress', { max: total, value: done, 'aria-label': 'Partes concluídas' }),
      h('small.bc-parts', {}, failed ? `${done}/${total} partes · falha numa parte` : `${done}/${total} partes`)));
    const li = h('li.bcard.project' + (failed ? '.failed' : ''), { dataset: { project: g.id } }, toggle);
    if (expanded) {
      li.append(h('ul.bc-partlist', {}, ...g.parts.map((x) => h('li', {},
        h('button.bc-part', { type: 'button', dataset: { id: x.id }, onclick: () => openDoc(x.id) },
          agentFace(x.agent, 'bc-face'), h('span', {}, agentName(x.agent)), statusChip(x.status))))));
    }
    cardCache.set(id, { sig, el: li });
    return li;
  }

  // ------------------------------------------------------------ menu "Mover para…"
  function toggleMenu(id) { menuFor = menuFor === id ? null : id; render(); if (menuFor) requestAnimationFrame(() => cardCache.get(id)?.el.querySelector('.bc-menu [role=menuitem]:not([disabled])')?.focus()); }
  function moveMenu(d, from, targets) {
    const close = () => { menuFor = null; render(); cardCache.get(d.id)?.el.querySelector('.bc-move')?.focus(); };
    const items = COLUMNS.filter((c) => c.id !== from).map((c) => {
      const ok = targets.includes(c.id);
      return h('button', { type: 'button', role: 'menuitem', disabled: !ok, dataset: { to: c.id },
        onclick: () => { menuFor = null; askMove(d, from, c.id); } },
      h('span', {}, c.name), h('small', {}, ok ? ACTION_TXT[MOVES[from + '>' + c.id]].what : 'não permitido'));
    });
    const menu = h('div.bc-menu', { role: 'menu', 'aria-label': 'Mover para' }, h('p.bc-menu-h', {}, 'Mover para…'), ...items,
      !targets.length ? h('p.hint', {}, from === 'aprovado' ? 'Para revisar um aprovado, peça ajuste na conversa do documento.' : 'Nenhum movimento disponível nesta etapa.') : null);
    menu.addEventListener('keydown', (e) => {
      const list = [...menu.querySelectorAll('[role=menuitem]:not([disabled])')];
      const i = list.indexOf(document.activeElement);
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); list[(i + 1) % list.length]?.focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); list[(i - 1 + list.length) % list.length]?.focus(); }
    });
    menu.addEventListener('focusout', (e) => { if (!menu.contains(e.relatedTarget) && !e.relatedTarget?.classList?.contains('bc-move') && menuFor === d.id) { menuFor = null; render(); } });
    return menu;
  }

  // ------------------------------------------------------------ confirmação inline
  function askMove(d, from, to) {
    if (from === to) return;
    const action = MOVES[from + '>' + to];
    if (!action) {
      const msg = from === 'aprovado'
        ? `Não é possível mover um documento aprovado para ${colName(to)}. Para revisá-lo, peça um ajuste na conversa do documento.`
        : `Movimento não permitido: ${colName(from)} → ${colName(to)}. Válidos: Jurídico → Diretor (validar), Diretor → Aprovado (aval) e Jurídico/Diretor → Devolvido.`;
      toast(msg, 'warn', 6000);
      liveEl.textContent = msg;
      render();
      return;
    }
    pend = { id: d.id, action, step: 'confirm', note: '', err: '' };
    render();
    focusPend();
  }
  function focusPend() {
    requestAnimationFrame(() => {
      const el = cardCache.get(pend?.id)?.el;
      (el?.querySelector('.bc-confirm textarea') || el?.querySelector('.bc-confirm .btn'))?.focus();
      el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
  }
  function confirmBox(d) {
    const t = ACTION_TXT[pend.action];
    const cancel = h('button.btn.ghost.small', { type: 'button', onclick: () => { const id = pend.id; pend = null; render(); cardCache.get(id)?.el.querySelector('.bc-open')?.focus(); } }, 'Cancelar');
    if (pend.step === 'self') {
      return h('div.bc-confirm.self', { role: 'alertdialog', 'aria-label': 'Confirmar autoaprovação' },
        h('p', {}, h('b', {}, 'Você gerou este documento. '), `Confirmar ${t.what} mesmo assim? O histórico vai registrar como autoaprovado.`),
        h('div.row', {}, h('button.btn.small', { type: 'button', id: 'bcSelfYes', onclick: () => run(d, true) }, `Confirmar ${t.what}`), cancel));
    }
    const busy = pend.step === 'busy';
    const parts = [h('p', {}, h('b', {}, t.q))];
    if (pend.action === 'return') {
      const ta = h('textarea', { rows: 2, maxlength: 2000, id: 'bcNote', placeholder: 'O que precisa ser ajustado? (obrigatório)', 'aria-label': 'Observação da devolução', disabled: busy });
      ta.value = pend.note || '';
      ta.addEventListener('input', () => { pend.note = ta.value; ta.removeAttribute('aria-invalid'); });
      if (pend.err) ta.setAttribute('aria-invalid', 'true');
      parts.push(ta);
    }
    if (pend.err) parts.push(h('p.form-err', { role: 'alert' }, pend.err));
    parts.push(h('div.row', {}, h('button.btn.small' + (pend.action === 'return' ? '.danger' : ''), { type: 'button', id: 'bcYes', disabled: busy, onclick: () => run(d, false) }, busy ? 'Enviando…' : t.yes), cancel));
    return h('div.bc-confirm', { role: 'group', 'aria-label': t.q }, ...parts);
  }
  async function run(d, confirmSelf) {
    if (!pend) return;
    const extra = {};
    if (pend.action === 'return') {
      const note = (pend.note || '').trim();
      if (!note) { pend.err = 'A observação é obrigatória para devolver.'; render(); focusPend(); return; }
      extra.note = note;
    }
    if (confirmSelf) extra.confirmSelf = true;
    const action = pend.action, prev = d.status;
    pend.step = 'busy'; pend.err = ''; render();
    try {
      await docAction(d.id, action, extra);
      pend = null;
      render();
      afterAction(action, prev);
      liveEl.textContent = `Cartão movido para ${colName(colOfStatus(docs.get(d.id)?.status))}.`;
      requestAnimationFrame(() => cardCache.get(d.id)?.el.querySelector('.bc-open')?.focus());
    } catch (e) {
      if (!pend) return;
      if (e.status === 409 && e.code === 'self_approval') { pend.step = 'self'; render(); requestAnimationFrame(() => document.getElementById('bcSelfYes')?.focus()); return; }
      pend.step = 'confirm'; pend.err = e.message; render(); focusPend();
    }
  }

  // ------------------------------------------------------------ arrastar (pointer events: mouse e toque)
  let drag = null;
  let dragJustEnded = false;
  function attachDrag(li, d) {
    li.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || pend || e.target.closest('.bc-move,.bc-menu,.bc-confirm')) return;
      const col = colOfStatus(d.status);
      drag = { d, li, col, x0: e.clientX, y0: e.clientY, id: e.pointerId, touch: e.pointerType !== 'mouse', started: false, timer: 0, over: null };
      if (drag.touch) drag.timer = setTimeout(() => { if (drag && !drag.started) start(drag.x0, drag.y0); }, 350);
      addEventListener('pointermove', onMove, true);
      addEventListener('pointerup', onUp, true);
      addEventListener('pointercancel', cancel, true);
    });
    li.addEventListener('touchmove', (e) => { if (drag?.started) e.preventDefault(); }, { passive: false });
    li.addEventListener('contextmenu', (e) => { if (drag) e.preventDefault(); });
  }
  function start(x, y) {
    drag.started = true;
    const r = drag.li.getBoundingClientRect();
    drag.dx = drag.x0 - r.left; drag.dy = drag.y0 - r.top;
    const ghost = drag.li.cloneNode(true);
    ghost.classList.add('bc-ghost');
    ghost.style.width = r.width + 'px';
    document.body.append(ghost);
    drag.ghost = ghost;
    drag.li.classList.add('dragging');
    document.body.classList.add('b-dragging');
    const ok = validTargets(drag.col);
    for (const c of COLUMNS) cols[c.id].el.classList.add(c.id === drag.col ? 'drop-self' : ok.includes(c.id) ? 'drop-ok' : 'drop-no');
    navigator.vibrate?.(12);
    move(x, y);
  }
  function move(x, y) {
    drag.ghost.style.transform = `translate(${x - drag.dx}px, ${y - drag.dy}px) rotate(2deg)`;
    const col = document.elementFromPoint(x, y)?.closest?.('.b-col')?.dataset.col || null;
    if (col !== drag.over) {
      if (drag.over) cols[drag.over].el.classList.remove('drop-over');
      drag.over = col;
      if (col) cols[col].el.classList.add('drop-over');
    }
    if (mobileMQ.matches) {                                   // rola o quadro perto das bordas
      const w = innerWidth;
      if (x > w - 32) scroller.scrollLeft += 12; else if (x < 32) scroller.scrollLeft -= 12;
    }
  }
  function onMove(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const dist = Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0);
    if (!drag.started) {
      if (drag.touch) { if (dist > 10) cleanup(); return; }    // toque: rolagem normal antes do toque longo
      if (dist < 6) return;
      start(e.clientX, e.clientY);
    }
    e.preventDefault();
    move(e.clientX, e.clientY);
  }
  function onUp(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const { started, over, col, d } = drag;
    cleanup();
    if (!started) return;
    dragJustEnded = true; setTimeout(() => { dragJustEnded = false; }, 50);
    if (over && over !== col) askMove(d, col, over);
  }
  function cancel() { cleanup(); }
  function cleanup() {
    if (!drag) return;
    clearTimeout(drag.timer);
    drag.ghost?.remove();
    drag.li.classList.remove('dragging');
    document.body.classList.remove('b-dragging');
    for (const c of COLUMNS) cols[c.id].el.classList.remove('drop-ok', 'drop-no', 'drop-self', 'drop-over');
    removeEventListener('pointermove', onMove, true);
    removeEventListener('pointerup', onUp, true);
    removeEventListener('pointercancel', cancel, true);
    drag = null;
  }

  // ------------------------------------------------------------ render
  function render() {
    if (!visible) return;
    if (drag?.started) return;
    const data = items();
    let total = 0;
    const live = new Set();
    for (const c of COLUMNS) {
      const list = data[c.id];
      total += list.length;
      const els = list.map((it) => { const el = it.kind === 'proj' ? projCard(it) : docCard(it.d); return el; });
      list.forEach((it) => live.add(it.kind === 'proj' ? 'proj:' + it.g.id : it.d.id));
      const ul = cols[c.id].list;
      const same = els.length > 0 && els.length === ul.children.length && els.every((el, i) => ul.children[i] === el);
      if (!same) {
        if (els.length) ul.replaceChildren(...els);
        else if (ul.firstElementChild?.textContent !== (docs.loaded ? emptyText(c.id) : 'Carregando…')) ul.replaceChildren(h('li.b-empty', {}, docs.loaded ? emptyText(c.id) : 'Carregando…'));
      }
      cols[c.id].count.textContent = list.length;
      cols[c.id].count.setAttribute('aria-label', `${list.length} ${list.length === 1 ? 'tarefa' : 'tarefas'}`);
    }
    for (const k of cardCache.keys()) if (!live.has(k)) cardCache.delete(k);
    const active = !!(f.assignee || f.priority || f.sector || f.late || f.mine);
    const nAct = [f.assignee, f.priority, f.sector, f.late, f.mine].filter(Boolean).length;
    clearBtn.hidden = !active;
    filtersToggle.textContent = nAct ? `Filtros (${nAct})` : 'Filtros';
    countEl.textContent = `${total} ${total === 1 ? 'tarefa' : 'tarefas'}${active ? ' (filtradas)' : ''}`;
  }
  function emptyText(id) {
    const any = f.assignee || f.priority || f.sector || f.late || f.mine;
    if (any) return 'Nada com estes filtros.';
    return { gerando: 'Nenhum pedido em geração.', juridico: 'Nada aguardando o Jurídico.', diretor: 'Nada aguardando o aval.', aprovado: 'Nenhum aprovado ainda.', devolvido: 'Nada devolvido ou com erro.' }[id];
  }

  const unsubs = [docs.onChange(render), users.onLoad(() => { fillAssignees(); cardCache.clear(); render(); }),
    scene.onFloor(() => { if (scene.hasPortrait && !hadPortrait) { hadPortrait = true; cardCache.clear(); render(); } })];
  let hadPortrait = scene.hasPortrait;
  fillAssignees();
  users.load();

  return {
    show() {
      visible = true; render();
      if (!placed && mobileMQ.matches && docs.loaded) {        // celular: começa na primeira coluna com tarefas
        placed = true;
        const first = COLUMNS.find((c) => cols[c.id].list.querySelector('.bcard'));
        if (first) scroller.scrollLeft = cols[first.id].el.offsetLeft - scroller.offsetLeft - 16;
      }
      if (Date.now() - lastSync > 60000) { lastSync = Date.now(); docs.loadOpen(); }
    },
    hide() { visible = false; cleanup(); },
    focus() { heading.focus(); },
    destroy() { cleanup(); unsubs.forEach((u) => u()); root.replaceChildren(); },
  };
}

