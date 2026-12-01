// Ponte com o motor da cena (SceneAPI, docs/ARQUITETURA.md §6.1 e §6.4).
// Visual padrão: pixel art (js/scene/pixel/engine.js). Com a preferência local predio_visual = '3d', tenta o 3D (beta).
// Se o motor escolhido falhar, cai para o outro e, por fim, para a vista 2D de reserva.
// Toda chamada passa por aqui: sem cena, vira no-op e a vista 2D reflete o andar atual.
import { FLOORS, SECTORS, AGENTS } from '../config.js';
import { h, agentById } from './dom.js';

export const K_VISUAL = 'predio_visual';
const ENGINES = { pixel: '../scene/pixel/engine.js', '3d': '../scene/engine.js' };

const listeners = new Set();
const teamListeners = new Set();
const users = new Map();  // usuários que já entraram (para recolocar após trocar de motor)
let real = null;          // SceneAPI quando a cena carregou
let engine = null;        // 'pixel' | '3d' | null
let portraitFn = null;
let floor = 0;
let view = 'interior';
let fallbackEl = null;
let host = null, hostOpts = null;

export function visualPref() {
  try { return localStorage.getItem(K_VISUAL) === '3d' ? '3d' : 'pixel'; } catch { return 'pixel'; }
}

export const scene = {
  get available() { return !!real; },
  get engine() { return engine; },
  get floor() { return floor; },
  get view() { return view; },
  /** true quando o motor informa a equipe ao vivo (getTeam) */
  get hasTeam() { return !!real && typeof real.getTeam === 'function'; },
  get hasPortrait() { return !!portraitFn; },
  onFloor(cb) { listeners.add(cb); return () => listeners.delete(cb); },
  onTeam(cb) { teamListeners.add(cb); return () => teamListeners.delete(cb); },

  setFloor(n) {
    n = Math.max(0, Math.min(FLOORS.length - 1, n | 0));
    if (view !== 'interior') { view = 'interior'; safe('setView', 'interior'); }
    safe('setFloor', n);
    emit(n);
  },
  setView(v) {
    view = v;
    safe('setView', v);
    renderFallback();
    emit(floor);
  },
  enterUser(u) {
    if (u?.id) users.set(u.id, { ...u });
    return real ? Promise.resolve(safe('enterUser', u)).catch(warn) : Promise.resolve();
  },
  skipEntrance() { safe('skipEntrance'); },
  updateUserAvatar(id, avatar) {
    const u = users.get(id); if (u) u.avatar = avatar;
    safe('updateUserAvatar', id, avatar);
  },
  deliver(agentId, dest) {
    if (!real) { flash(dest === 'coord' ? 1 : 3); return Promise.resolve(); }
    return Promise.resolve(safe('deliver', agentId, dest)).catch(warn);
  },
  bubble(agentId, text, kind) { safe('bubble', agentId, text, kind); },
  meeting(sectorId) { return Promise.resolve(safe('meeting', sectorId)).catch(warn); },
  setQuality(q) { safe('setQuality', q); },
  /** Equipe do andar ao vivo: [{ id, name, sector, status, task, selected? }] ou null se o motor não informa. */
  getTeam(f = floor) { const r = safe('getTeam', f); return Array.isArray(r) ? r : null; },
  select(id) { safe('select', id); },
  /** Desenha o retrato do avatar no canvas (só quando o motor oferece). Retorna true se desenhou. */
  portrait(avatar, canvas) {
    if (!portraitFn) return false;
    try { portraitFn(avatar, canvas); return true; } catch (e) { warn(e); return false; }
  },
  forgetUsers() { users.clear(); },
};

function warn(e) { console.warn('[cena]', e); }
function safe(name, ...args) {
  if (!real || typeof real[name] !== 'function') return undefined;
  try { return real[name](...args); } catch (e) { warn(e); return undefined; }
}
function emit(n) {
  floor = n;
  renderFallback();
  for (const cb of listeners) { try { cb(n, view); } catch (e) { warn(e); } }
  emitTeam();
}
function emitTeam() {
  for (const cb of teamListeners) { try { cb(floor); } catch (e) { warn(e); } }
}

async function tryEngine(kind) {
  let api = null;
  try {
    const mod = await import(ENGINES[kind]);
    if (typeof mod.createScene !== 'function') throw new Error('createScene ausente');
    api = await mod.createScene(host, { agents: AGENTS, sectors: SECTORS, floors: FLOORS, quality: hostOpts.quality });
    if (!api) throw new Error('createScene não retornou a cena');
    real = api; engine = kind;
    portraitFn = typeof mod.drawAvatarPortrait === 'function' ? mod.drawAvatarPortrait : null;
    fallbackEl?.remove(); fallbackEl = null;
    host.classList.add('has-scene');
    host.dataset.engine = kind;
    try { real.onFloorChange?.((n) => emit(n)); } catch (e) { warn(e); }
    try { real.onViewChange?.((v) => { view = v; emit(floor); }); } catch (e) { warn(e); }
    try { real.onTeamChange?.(() => emitTeam()); } catch (e) { warn(e); }
    return true;
  } catch (e) {
    console.info(`[cena] motor ${kind === '3d' ? '3D' : 'pixel art'} indisponível.`, e?.message || e);
    try { api?.dispose?.(); } catch { /* ignora */ }
    real = null; engine = null; portraitFn = null;
    return false;
  }
}

/** Carrega o motor preferido (pixel art por padrão), com reserva no outro e na vista 2D. Resolve true/false. */
export async function loadScene(container, { quality }) {
  host = container; hostOpts = { quality };
  const order = visualPref() === '3d' ? ['3d', 'pixel'] : ['pixel', '3d'];
  for (const kind of order) {
    if (await tryEngine(kind)) {
      try { floor = real.getFloor?.() ?? floor; } catch { /* ignora */ }
      emit(floor);
      return true;
    }
  }
  console.info('[cena] sem motor de cena — a interface segue em modo 2D.');
  delete host.dataset.engine;
  mountFallback(container);
  emit(floor);
  return false;
}

/** Troca de motor (preferência de visual mudou): descarta a cena atual, recarrega e recoloca andar e usuários. */
export async function reloadScene({ quality } = {}) {
  if (!host) return false;
  const f = floor, v = view;
  try { real?.dispose?.(); } catch (e) { warn(e); }
  real = null; engine = null; portraitFn = null;
  host.replaceChildren(); fallbackEl = null;
  host.classList.remove('has-scene');
  const ok = await loadScene(host, { quality: quality || hostOpts?.quality });
  if (ok) {
    for (const u of users.values()) { safe('enterUser', u); safe('skipEntrance'); }
    safe('setFloor', f);
    if (v === 'exterior') safe('setView', 'exterior');
    view = v;
    emit(f);
  }
  return ok;
}

// ------------------------------------------------------------ vista 2D de reserva
function mountFallback(container) {
  if (fallbackEl) return;
  fallbackEl = h('div.flat', { 'aria-hidden': 'true' });
  container.append(fallbackEl);
  renderFallback();
}
function renderFallback() {
  if (!fallbackEl) return;
  const floors = [...FLOORS].reverse();
  fallbackEl.replaceChildren(
    h('div.flat-bld' + (view === 'exterior' ? '.ext' : ''), {},
      h('div.flat-sign', {}, 'PRÉDIO · LOGÍSTICA & SUPRIMENTOS'),
      ...floors.map((f) => h('div.flat-floor' + (f.id === floor && view !== 'exterior' ? '.on' : ''), { dataset: { floor: f.id } },
        h('div.flat-name', {}, h('b', {}, f.name), h('span', {}, f.sub)),
        h('div.flat-sectors', {}, ...SECTORS.filter((s) => s.floor === f.id).map((s) =>
          h('span.flat-sec', { style: `--c:${s.color}` }, s.name,
            h('i', {}, ...AGENTS.filter((a) => a.sector === s.id).map(() => h('b')))))))),
      h('div.flat-ground')),
    h('p.flat-note', {}, 'Visualização do prédio indisponível neste dispositivo — tudo o mais funciona normalmente.'));
}
function flash(n) {
  const el = fallbackEl?.querySelector(`[data-floor="${n}"]`);
  if (!el) return;
  el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
}

export { agentById };
