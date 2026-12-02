// Utilidades de DOM da Interface: criação de elementos, escape, datas, avisos (toasts) e diálogos.
import { AGENTS, SECTORS, STATUS } from '../config.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** h('button.btn.sec', { type:'button', onclick }, 'Texto', filho...) */
export function h(tag, props = {}, ...kids) {
  const [name, ...cls] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (cls.length) el.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className += (el.className ? ' ' : '') + v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid instanceof Node ? kid : String(kid));
  return el;
}

export function fmtDate(iso) {
  if (!iso) return '';
  try { return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }); } catch { return String(iso); }
}

export const agentById = Object.fromEntries(AGENTS.map((a) => [a.id, a]));
export const sectorById = Object.fromEntries(SECTORS.map((s) => [s.id, s]));
export const agentName = (id) => agentById[id]?.name || id || '—';
export const statusLabel = (s) => STATUS[s] || s || '—';

/** Chip de status: sempre com rótulo (nunca só cor). */
export function statusChip(status) {
  return h('span.chip.st-' + (status || 'x'), {}, (status === 'gerando' || status === 'revisando') ? h('span.spin', { 'aria-hidden': 'true' }) : null, statusLabel(status));
}

/** Status em que a IA está trabalhando no documento (geração inicial ou revisão). */
export const WORKING = new Set(['gerando', 'revisando']);

// ---------------------------------------------------------------- tarefas (§12.1)
export const PRIORITIES = [
  { id: 'urgente', name: 'Urgente', rank: 0 },
  { id: 'alta', name: 'Alta', rank: 1 },
  { id: 'media', name: 'Média', rank: 2 },
  { id: 'baixa', name: 'Baixa', rank: 3 },
];
export const prioById = Object.fromEntries(PRIORITIES.map((p) => [p.id, p]));
/** Chip de prioridade com rótulo (nunca só cor). */
export function priorityChip(p) {
  const x = prioById[p] || prioById.media;
  return h('span.chip.pr-' + x.id, { title: 'Prioridade ' + x.name.toLowerCase() }, x.name);
}

/** Data local de hoje como 'AAAA-MM-DD'. */
export function todayISO(now = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}
/** 'AAAA-MM-DD' → 'dd/mm/aaaa' (ou 'dd/mm' com short). */
export function fmtDay(d, short = false) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || ''));
  if (!m) return '';
  return short ? `${m[3]}/${m[2]}` : `${m[3]}/${m[2]}/${m[1]}`;
}
const CLOSED = new Set(['aprovado', 'concluido']);
/** Situação do prazo: { overdue, today, text } ou null sem prazo. Aprovados não vencem. */
export function dueInfo(d) {
  if (!d?.dueDate) return null;
  const t = todayISO();
  const due = String(d.dueDate).slice(0, 10);
  const open = !CLOSED.has(d.status);
  const overdue = open && due < t;
  const today = open && due === t;
  return { overdue, today, text: overdue ? `Vencida · ${fmtDay(due, true)}` : today ? 'Vence hoje' : `Prazo ${fmtDay(due, true)}` };
}
export function dueChip(d) {
  const i = dueInfo(d);
  if (!i) return null;
  return h('span.chip.due' + (i.overdue ? '.due-late' : i.today ? '.due-today' : ''), { title: 'Prazo: ' + fmtDay(d.dueDate) }, i.text);
}
export function initials(name) {
  const w = String(name || '?').replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/).filter(Boolean);
  return ((w[0]?.[0] || '?') + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase();
}
/** Normaliza para busca: sem acentos, minúsculas. */
export const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// ---------------------------------------------------------------- avisos
let toastRoot, alertRoot;
function roots() {
  if (!toastRoot) {
    toastRoot = h('div.toasts', { role: 'status', 'aria-live': 'polite', 'aria-relevant': 'additions' });
    alertRoot = h('div.toasts.alerts', { role: 'alert', 'aria-live': 'assertive' });
    const wrap = h('div.toast-wrap', {}, alertRoot, toastRoot);
    document.body.append(wrap);
  }
  return { toastRoot, alertRoot };
}
const ICON = { ok: '✓', info: 'i', warn: '!', crit: '×' };
/** toast('Texto', 'ok'|'info'|'warn'|'crit', ms) */
export function toast(msg, kind = 'info', ms = kind === 'crit' ? 8000 : 4500) {
  const { toastRoot: tr, alertRoot: ar } = roots();
  const close = h('button.toast-x', { type: 'button', 'aria-label': 'Fechar aviso' }, '×');
  const el = h('div.toast.t-' + kind, {}, h('span.toast-i', { 'aria-hidden': 'true' }, ICON[kind] || 'i'), h('span.toast-m', {}, msg), close);
  const remove = () => { el.classList.add('out'); setTimeout(() => el.remove(), 200); };
  close.addEventListener('click', remove);
  (kind === 'crit' ? ar : tr).append(el);
  while (tr.children.length > 4) tr.firstChild.remove();
  if (ms) setTimeout(remove, ms);
  return el;
}

// ---------------------------------------------------------------- diálogos
// Diálogo modal acessível: foco preso, Esc fecha (se permitido), foco volta ao elemento de origem.
export function openDialog({ label, className = '', content, onClose, closable = true }) {
  const prev = document.activeElement;
  const panel = h('div.dialog ' + className, { role: 'dialog', 'aria-modal': 'true', 'aria-label': label, tabindex: '-1' });
  const back = h('div.backdrop', {}, panel);
  panel.append(...[].concat(content));
  document.body.append(back);
  document.body.classList.add('has-dialog');
  const focusables = () => $$('button:not([disabled]),[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])', panel)
    .filter((e) => e.offsetParent !== null || e === document.activeElement);
  const onKey = (e) => {
    const all = $$('.backdrop');
    if (all[all.length - 1] !== back) return;           // só o diálogo do topo reage
    if (e.key === 'Tab' && !panel.contains(document.activeElement)) { e.preventDefault(); (focusables()[0] || panel).focus(); return; }
    if (e.key === 'Escape' && closable) { e.preventDefault(); e.stopPropagation(); close(); }
    if (e.key === 'Tab') {
      const f = focusables(); if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  };
  document.addEventListener('keydown', onKey, true);
  if (closable) back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
  let closed = false;
  function close() {
    if (closed) return; closed = true;
    document.removeEventListener('keydown', onKey, true);
    back.remove();
    if (!$('.backdrop')) document.body.classList.remove('has-dialog');
    try { onClose?.(); } catch (e) { console.warn(e); }
    if (prev && prev.focus && document.contains(prev)) prev.focus();
  }
  requestAnimationFrame(() => { (panel.querySelector('[autofocus]') || focusables()[0] || panel).focus(); });
  return { panel, close };
}
