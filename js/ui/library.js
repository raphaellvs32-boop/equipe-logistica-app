// Biblioteca (§12.4): documentos aprovados com busca (sem diferenciar acentos), filtros, trecho com o termo
// destacado (sempre por nós de texto — nunca innerHTML com dado do servidor), abrir, baixar e "Usar como modelo".
import { SECTORS, DOCTYPES } from '../config.js';
import { api } from '../api.js';
import { h, fmtDate, agentById, sectorById, norm } from './dom.js';
import { agentFace } from './faces.js';

const DEBOUNCE_MS = 300;

/** Divide `text` em pedaços { t, hit } marcando as ocorrências dos termos (comparação sem acento/maiúsculas). */
export function highlightParts(text, terms) {
  const src = String(text || '');
  const ts = terms.map(norm).filter((t) => t.length >= 2);
  if (!ts.length) return [{ t: src, hit: false }];
  // normaliza caractere a caractere mantendo o mapa de posições
  let n = '';
  const map = [];
  for (let i = 0; i < src.length; i++) {
    const c = norm(src[i]);
    for (let k = 0; k < c.length; k++) { n += c[k]; map.push(i); }
  }
  const mark = new Uint8Array(src.length);
  for (const t of ts) {
    let at = n.indexOf(t);
    while (at >= 0) {
      for (let j = at; j < at + t.length; j++) mark[map[j]] = 1;
      at = n.indexOf(t, at + t.length);
    }
  }
  const out = [];
  for (let i = 0; i < src.length; i++) {
    const hit = !!mark[i];
    if (out.length && out[out.length - 1].hit === hit) out[out.length - 1].t += src[i];
    else out.push({ t: src[i], hit });
  }
  return out;
}
const highlighted = (text, terms, tag = 'span') => h(tag, {}, ...highlightParts(text, terms).map((p) => (p.hit ? h('mark', {}, p.t) : p.t)));

/** @param {HTMLElement} root @param {{ openDoc:(id)=>void, useTemplate:(t)=>void, download:(id)=>Promise }} o */
export function mountLibrary(root, { openDoc, useTemplate, download }) {
  const heading = h('h2', { id: 'libTitle', tabindex: '-1' }, 'Biblioteca');
  const q = h('input', { type: 'search', id: 'libQ', placeholder: 'Buscar por título ou conteúdo — ex.: cláusula de reajuste', autocomplete: 'off', 'aria-describedby': 'libInfo' });
  const sec = h('select', { id: 'libSector' }, h('option', { value: '' }, 'Todos os setores'),
    ...SECTORS.filter((s) => s.id !== 'equipe').map((s) => h('option', { value: s.id }, s.name)));
  const typ = h('select', { id: 'libType' }, h('option', { value: '' }, 'Todos os tipos'), ...DOCTYPES.map((d) => h('option', { value: d.id }, d.name)));
  const info = h('p.hint.lib-info', { id: 'libInfo', 'aria-live': 'polite' });
  const list = h('ul.lib-list', { id: 'libList' });
  const more = h('button.btn.sec', { type: 'button', id: 'libMore', hidden: true }, 'Carregar mais');
  const state = h('div.lib-state', { id: 'libState' });

  root.append(h('div.area.library', {},
    h('div.area-head', {}, h('div.area-title', {}, heading, h('p.hint', {}, 'Documentos aprovados pelo Diretor — encontre, reaproveite e use como modelo.'))),
    h('div.lib-search', { role: 'search' },
      h('label.lib-q', { for: 'libQ' }, h('span.sr-only', {}, 'Buscar na biblioteca'), h('span.lib-q-ic', { 'aria-hidden': 'true' }, '⌕'), q),
      h('label.bf', { for: 'libSector' }, h('span', {}, 'Setor'), sec),
      h('label.bf', { for: 'libType' }, h('span', {}, 'Tipo'), typ)),
    h('div.lib-scroll', {}, info, state, list, h('div.lib-more', {}, more))));

  let cursor = null, seq = 0, timer = 0, loadedOnce = false, items = [];
  let terms = [];

  function params(c) {
    const p = new URLSearchParams();
    if (q.value.trim()) p.set('q', q.value.trim());
    if (sec.value) p.set('sector', sec.value);
    if (typ.value) p.set('docType', typ.value);
    if (c) p.set('cursor', c);
    const s = p.toString();
    return '/api/library' + (s ? '?' + s : '');
  }

  async function load(append = false) {
    const my = ++seq;
    if (!append) {
      terms = q.value.trim().split(/\s+/).filter(Boolean);
      state.replaceChildren(...Array.from({ length: 3 }, () => h('div.lib-skel', { 'aria-hidden': 'true' }, h('i'), h('i'), h('i'))));
      info.textContent = 'Buscando…';
      list.setAttribute('aria-busy', 'true');
    } else { more.disabled = true; more.textContent = 'Carregando…'; }
    try {
      const j = await api.json('GET', params(append ? cursor : null));
      if (my !== seq) return;
      const got = j.items || [];
      items = append ? items.concat(got) : got;
      cursor = j.cursor || null;
      loadedOnce = true;
      state.replaceChildren();
      if (append) list.append(...got.map(item)); else list.replaceChildren(...items.map(item));
      more.hidden = !cursor;
      const filt = q.value.trim() || sec.value || typ.value;
      info.textContent = items.length
        ? `${items.length}${cursor ? '+' : ''} ${items.length === 1 ? 'documento aprovado' : 'documentos aprovados'}${q.value.trim() ? ` para “${q.value.trim()}”` : ''}.`
        : '';
      if (!items.length) {
        state.replaceChildren(h('div.lib-empty', {}, h('span.lib-empty-ic', { 'aria-hidden': 'true' }, '📚'),
          filt ? h('p', {}, h('b', {}, 'Nada encontrado.'), ' Tente outras palavras, menos termos ou limpe os filtros.')
            : h('p', {}, h('b', {}, 'A biblioteca ainda está vazia.'), ' Os documentos entram aqui assim que recebem o aval do Diretor.'),
          filt ? h('button.btn.sec.small', { type: 'button', onclick: () => { q.value = ''; sec.value = ''; typ.value = ''; load(); q.focus(); } }, 'Limpar busca') : null));
      }
    } catch (e) {
      if (my !== seq) return;
      state.replaceChildren(h('div.note.n-crit.lib-err', { role: 'alert' }, h('span', {}, h('b', {}, 'Não foi possível carregar a biblioteca. '), e.message),
        h('button.btn.sec.small', { type: 'button', id: 'libRetry', onclick: () => load(append) }, 'Tentar de novo')));
      info.textContent = '';
    } finally {
      if (my === seq) { list.removeAttribute('aria-busy'); more.disabled = false; more.textContent = 'Carregar mais'; }
    }
  }

  function item(it) {
    const a = agentById[it.agent];
    const s = sectorById[it.sector || a?.sector];
    const dt = DOCTYPES.find((d) => d.id === it.docType)?.name;
    const dl = h('button.btn.sec.small', { type: 'button', dataset: { act: 'download' } }, 'Baixar');
    dl.addEventListener('click', async () => { dl.disabled = true; dl.textContent = 'Baixando…'; try { await download(it.id); } finally { dl.disabled = false; dl.textContent = 'Baixar'; } });
    return h('li.lib-item', { dataset: { id: it.id } },
      h('div.lib-main', {},
        h('h3.lib-title', {}, h('button.lib-open', { type: 'button', onclick: () => openDoc(it.id) }, highlighted(it.title || '(sem título)', terms))),
        h('div.lib-meta', {},
          s ? h('span.chip.sec-chip', { style: `--c:${s.color}` }, s.name) : null,
          dt ? h('span.chip.type-chip', {}, dt) : null,
          h('span.lib-who', {}, agentFace(it.agent, 'lib-face'), a?.name || it.agent || ''),
          h('span.lib-when', {}, `Aprovado${it.approvedAt ? ' em ' + fmtDate(it.approvedAt) : ''}${it.approvedByName ? ' por ' + it.approvedByName : ''}`)),
        it.snippet ? highlighted(it.snippet, terms, 'p.lib-snip') : null),
      h('div.lib-acts', {},
        h('button.btn.small', { type: 'button', dataset: { act: 'template' }, onclick: () => useTemplate({ id: it.id, title: it.title, agent: it.agent, docType: it.docType }) }, 'Usar como modelo'),
        h('button.btn.sec.small', { type: 'button', dataset: { act: 'open' }, onclick: () => openDoc(it.id) }, 'Abrir'),
        dl));
  }

  q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => load(), DEBOUNCE_MS); });
  q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(timer); load(); } });
  sec.addEventListener('change', () => load());
  typ.addEventListener('change', () => load());
  more.addEventListener('click', () => load(true));

  return {
    show() { if (!loadedOnce) load(); },
    hide() {},
    refresh() { load(); },
    focus() { heading.focus(); },
    destroy() { clearTimeout(timer); seq++; root.replaceChildren(); },
  };
}
