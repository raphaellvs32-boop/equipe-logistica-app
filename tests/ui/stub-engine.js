// Stub do Motor 3D (SceneAPI §6.1) usado pelos testes de interface quando js/scene/engine.js não existe.
// Registra todas as chamadas em window.__sceneCalls.
export async function createScene(container, opts) {
  const calls = (window.__sceneCalls = window.__sceneCalls || []);
  const log = (name, ...args) => calls.push({ name, args: JSON.parse(JSON.stringify(args)) });
  log('createScene', { agents: opts.agents.length, floors: opts.floors.length, quality: opts.quality });
  const el = document.createElement('div');
  el.className = 'stub-scene';
  el.style.cssText = 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font:600 13px system-ui;color:#5F6B79;background:repeating-linear-gradient(45deg,#E9EFF4 0 12px,#E1E8EE 12px 24px)';
  el.textContent = 'Cena 3D (stub de teste) — andar 0';
  container.append(el);
  let floor = 0;
  const cbs = [];
  let finishEntrance = null;
  return {
    setFloor(n) { log('setFloor', n); floor = n; el.textContent = 'Cena 3D (stub de teste) — andar ' + n; cbs.forEach((c) => c(n)); },
    getFloor() { return floor; },
    onFloorChange(cb) { cbs.push(cb); },
    setView(v) { log('setView', v); },
    enterUser(u) {
      log('enterUser', u);
      return new Promise((res) => { finishEntrance = res; setTimeout(res, 2500); });
    },
    skipEntrance() { log('skipEntrance'); finishEntrance?.(); },
    updateUserAvatar(id, avatar) { log('updateUserAvatar', id, avatar); },
    deliver(agentId, dest) { log('deliver', agentId, dest); return new Promise((r) => setTimeout(r, 200)); },
    bubble(agentId, text, kind) { log('bubble', agentId, text, kind); },
    meeting(sectorId) { log('meeting', sectorId); return Promise.resolve(); },
    setQuality(q) { log('setQuality', q); },
    stats() { return { drawCalls: 0, triangles: 0, meshes: 0, materials: 0, fps: 60 }; },
    dispose() { log('dispose'); el.remove(); },
  };
}
