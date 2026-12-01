// Cliente da API do backend (docs/ARQUITETURA.md §8 e §10). Dono: Interface.
// Token: localStorage quando "manter conectado"; senão sessionStorage (some ao fechar o navegador).
import { DEFAULT_BACKEND } from './config.js';

const K_BASE = 'predio_backend';
const K_TOKEN = 'predio_token';

function safeGet(store, key) { try { return store.getItem(key) || ''; } catch { return ''; } }
function safeSet(store, key, val) { try { store.setItem(key, val); } catch { /* armazenamento indisponível */ } }
function safeDel(store, key) { try { store.removeItem(key); } catch { /* idem */ } }

const clean = (u) => String(u || '').trim().replace(/\/+$/, '');

function makeError(message, status, code) {
  const e = new Error(message);
  e.status = status;
  if (code) e.code = code;
  return e;
}

export const api = {
  base: clean(safeGet(localStorage, K_BASE) || DEFAULT_BACKEND),
  token: safeGet(localStorage, K_TOKEN) || safeGet(sessionStorage, K_TOKEN),
  get remembered() { return !!safeGet(localStorage, K_TOKEN); },

  setBase(url) {
    this.base = clean(url);
    if (this.base) safeSet(localStorage, K_BASE, this.base); else safeDel(localStorage, K_BASE);
  },

  setSession({ token, remember }) {
    safeDel(localStorage, K_TOKEN);
    safeDel(sessionStorage, K_TOKEN);
    this.token = token || '';
    if (this.token) safeSet(remember ? localStorage : sessionStorage, K_TOKEN, this.token);
  },

  clear() {
    this.token = '';
    safeDel(localStorage, K_TOKEN);
    safeDel(sessionStorage, K_TOKEN);
  },

  onUnauthorized: () => {},

  async _fetch(method, path, body) {
    if (!this.base) throw makeError('Informe a URL do servidor (Worker) na tela de entrada.', 0, 'no_backend');
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (this.token) headers.Authorization = 'Bearer ' + this.token;
    let r;
    try {
      r = await fetch(this.base + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    } catch {
      throw makeError('Não foi possível falar com o servidor. Verifique a conexão e a URL do Worker.', 0, 'network');
    }
    if (r.status === 401 && path !== '/api/login') {
      try { this.onUnauthorized(); } catch { /* ignora */ }
    }
    return r;
  },

  async _fail(r) {
    let j = {};
    try { j = await r.json(); } catch { /* corpo não-JSON */ }
    throw makeError(j.error || `Erro ${r.status} no servidor.`, r.status, j.code);
  },

  async json(method, path, body) {
    const r = await this._fetch(method, path, body);
    if (!r.ok) await this._fail(r);
    if (r.status === 204) return {};
    try { return await r.json(); } catch { return {}; }
  },

  async binary(method, path, body) {
    const r = await this._fetch(method, path, body);
    if (!r.ok) await this._fail(r);
    return r.blob();
  },
};

// Dispara a geração de um pedido. A chamada fica aberta enquanto a IA trabalha
// (o Worker gera dentro dela); o andamento chega pela consulta periódica de /api/docs/:id.
export function startRun(id) {
  api.json('POST', `/api/docs/${encodeURIComponent(id)}/run`).catch(() => {});
}
