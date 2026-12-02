// Pessoas da equipe (GET /api/users, §12.1) — para responsável e filtros. Sem a rota, só a pessoa logada.
import { api } from '../api.js';
import { session } from './session.js';

let list = null;
let loading = null;
const cbs = new Set();

export const users = {
  /** [{ email, name }] — sempre inclui a pessoa logada */
  get list() {
    const me = session.user;
    const l = list ? [...list] : [];
    if (me && !l.some((u) => u.email === me.email)) l.unshift({ email: me.email, name: me.name });
    return l.sort((a, b) => String(a.name).localeCompare(String(b.name), 'pt-BR'));
  },
  get loaded() { return !!list; },
  name(email) {
    if (!email) return '';
    const u = this.list.find((x) => x.email === email);
    return u?.name || email;
  },
  load(force = false) {
    if (loading && !force) return loading;
    loading = api.json('GET', '/api/users')
      .then((j) => { list = Array.isArray(j.users) ? j.users.filter((u) => u && u.email) : []; })
      .catch(() => { list = []; })
      .finally(() => { for (const cb of cbs) { try { cb(); } catch (e) { console.warn(e); } } });
    return loading;
  },
  onLoad(cb) { cbs.add(cb); return () => cbs.delete(cb); },
  reset() { list = null; loading = null; },
};

/** Preenche um <select> de responsável. */
export function fillUserSelect(sel, { value, empty = null } = {}) {
  const cur = value ?? sel.value;
  const me = session.email;
  sel.replaceChildren();
  if (empty) sel.append(new Option(empty, ''));
  for (const u of users.list) sel.append(new Option(u.email === me ? `${u.name} (eu)` : u.name, u.email));
  if (cur && ![...sel.options].some((o) => o.value === cur)) sel.append(new Option(cur, cur));
  sel.value = cur || (empty !== null ? '' : me);
}
