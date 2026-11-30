// Estado dos documentos/pedidos: lista paginada, atualização a cada 30 s e
// acompanhamento dos pedidos em geração a cada 5 s (GET /api/docs/:id).
import { api } from '../api.js';

export const POLL_GEN_MS = 5000;
export const POLL_LIST_MS = 30000;

const byId = new Map();
let cursor = null;
let pagedBeyondFirst = false;
let loaded = false;
let genTimer = null, listTimer = null;
const changeCbs = new Set();
const transitionCbs = new Set();

export const docs = {
  get list() { return [...byId.values()].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))); },
  get cursor() { return cursor; },
  get loaded() { return loaded; },
  get(id) { return byId.get(id); },
  onChange(cb) { changeCbs.add(cb); return () => changeCbs.delete(cb); },
  /** cb(doc, prevStatus) quando um pedido sai de "gerando" */
  onTransition(cb) { transitionCbs.add(cb); return () => transitionCbs.delete(cb); },

  async refresh() {
    const j = await api.json('GET', '/api/docs');
    (j.docs || []).forEach((d) => upsert(d));
    if (!pagedBeyondFirst) cursor = j.cursor || null;
    loaded = true;
    emit();
    schedule();
  },
  async loadMore() {
    if (!cursor) return;
    const j = await api.json('GET', '/api/docs?cursor=' + encodeURIComponent(cursor));
    (j.docs || []).forEach((d) => upsert(d));
    cursor = j.cursor || null;
    pagedBeyondFirst = true;
    emit();
  },
  /** Insere/atualiza com um documento vindo de qualquer chamada (POST, ações, consulta). */
  put(doc) { if (doc?.id) { upsert(doc); emit(); schedule(); } },

  start() {
    this.stop();
    listTimer = setInterval(() => this.refresh().catch((e) => console.warn('[docs]', e.message)), POLL_LIST_MS);
    schedule();
  },
  stop() {
    clearInterval(listTimer); listTimer = null;
    clearTimeout(genTimer); genTimer = null;
  },
  reset() {
    this.stop();
    byId.clear(); cursor = null; pagedBeyondFirst = false; loaded = false;
    emit();
  },
  /** pendências por andar: Jurídico (1), Diretoria (3) e pedidos em geração no andar do especialista */
  pendingByFloor(agentFloor) {
    const c = [0, 0, 0, 0];
    for (const d of byId.values()) {
      if (d.status === 'pendente_juridico') c[1]++;
      else if (d.status === 'pendente_diretor') c[3]++;
      else if (d.status === 'gerando') { const f = agentFloor(d.agent); if (f >= 0) c[f]++; }
    }
    return c;
  },
};

function upsert(d) {
  const prev = byId.get(d.id);
  const merged = prev ? { ...prev, ...d } : { ...d };
  byId.set(d.id, merged);
  if (prev && prev.status === 'gerando' && merged.status !== 'gerando') {
    for (const cb of transitionCbs) { try { cb(merged, prev.status); } catch (e) { console.warn(e); } }
  }
}
function emit() { for (const cb of changeCbs) { try { cb(); } catch (e) { console.warn(e); } } }

function schedule() {
  if (genTimer) return;
  if (![...byId.values()].some((d) => d.status === 'gerando')) return;
  genTimer = setTimeout(async () => {
    genTimer = null;
    if (!api.token) return;
    const gen = [...byId.values()].filter((d) => d.status === 'gerando');
    await Promise.all(gen.map(async (d) => {
      try { const j = await api.json('GET', '/api/docs/' + encodeURIComponent(d.id)); if (j.doc) upsert(j.doc); }
      catch (e) { if (e.status === 404) { byId.delete(d.id); } else console.warn('[docs]', e.message); }
    }));
    emit();
    schedule();
  }, POLL_GEN_MS);
}
