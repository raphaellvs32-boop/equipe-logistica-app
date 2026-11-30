// Ponte com o Motor 3D (SceneAPI, docs/ARQUITETURA.md §6.1).
// Toda chamada passa por aqui: sem 3D, vira no-op e a vista 2D de reserva reflete o andar atual.
import { FLOORS, SECTORS, AGENTS } from '../config.js';
import { h, agentById } from './dom.js';

const listeners = new Set();
let real = null;          // SceneAPI quando o 3D carregou
let floor = 0;
let view = 'interior';
let fallbackEl = null;

export const scene = {
  get available() { return !!real; },
  get floor() { return floor; },
  get view() { return view; },
  onFloor(cb) { listeners.add(cb); return () => listeners.delete(cb); },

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
  enterUser(u) { return real ? Promise.resolve(safe('enterUser', u)).catch(warn) : Promise.resolve(); },
  skipEntrance() { safe('skipEntrance'); },
  updateUserAvatar(id, avatar) { safe('updateUserAvatar', id, avatar); },
  deliver(agentId, dest) {
    if (!real) { flash(dest === 'coord' ? 1 : 3); return Promise.resolve(); }
    return Promise.resolve(safe('deliver', agentId, dest)).catch(warn);
  },
  bubble(agentId, text, kind) { safe('bubble', agentId, text, kind); },
  setQuality(q) { safe('setQuality', q); },
};

function warn(e) { console.warn('[3D]', e); }
function safe(name, ...args) {
  if (!real || typeof real[name] !== 'function') return undefined;
  try { return real[name](...args); } catch (e) { warn(e); return undefined; }
}
function emit(n) {
  floor = n;
  renderFallback();
  for (const cb of listeners) { try { cb(n, view); } catch (e) { warn(e); } }
}

/** Carrega o motor 3D com importação dinâmica protegida. Resolve true/false. */
export async function loadScene(container, { quality }) {
  try {
    const mod = await import('../scene/engine.js');
    if (typeof mod.createScene !== 'function') throw new Error('createScene ausente');
    const api = await mod.createScene(container, { agents: AGENTS, sectors: SECTORS, floors: FLOORS, quality });
    if (!api) throw new Error('createScene não retornou a cena');
    real = api;
    fallbackEl?.remove(); fallbackEl = null;
    container.classList.add('has-3d');
    try { real.onFloorChange?.((n) => emit(n)); } catch (e) { warn(e); }
    try { floor = real.getFloor?.() ?? floor; } catch { /* ignora */ }
    emit(floor);
    return true;
  } catch (e) {
    console.info('[3D] indisponível — a interface segue em modo 2D.', e?.message || e);
    mountFallback(container);
    return false;
  }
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
    h('p.flat-note', {}, 'Visualização 3D indisponível neste dispositivo — tudo o mais funciona normalmente.'));
}
function flash(n) {
  const el = fallbackEl?.querySelector(`[data-floor="${n}"]`);
  if (!el) return;
  el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
}

export { agentById };
