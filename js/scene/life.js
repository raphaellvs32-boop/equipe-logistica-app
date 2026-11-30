// Vida dos funcionários: rotina dos NPCs (sentado trabalhando, saídas ao café/água/impressora/janela/colegas).
// Dono: Personagens. Contrato: docs/ARQUITETURA.md §5 (world: §6.2).
//
// - Tudo acontece em update(dt) (sem setInterval/setTimeout).
// - Só altera root.position.x/z e root.rotation.y dos personagens (o y/pai definidos pelo Motor são mantidos);
//   as coordenadas x/z do root são as mesmas usadas por world.seats/pois/nav.findPath do andar.
// - Casa de cada NPC = posição/rotação do root no início (sentado na cadeira); ponto em pé = world.seats[id].stand.
// - update(dt) também chama character.update(dt) de todos os NPCs (inclusive os reivindicados com claim);
//   passe opts.animate=false se o Motor preferir animar por conta própria.
import { AGENTS } from '../config.js';

const PI = Math.PI;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (t) => t * t * (3 - 2 * t);
const wrap = (a) => { while (a > PI) a -= 2 * PI; while (a < -PI) a += 2 * PI; return a; };
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

const RISE = 0.75;          // s para levantar/sentar
const TURN = 5.5;           // rad/s
const SEATED_ACTS = [['typing', 0.5], ['idle', 0.2], ['phone', 0.1], ['drinking', 0.08], ['talking', 0.12]];
const POI_ACT = { coffee: 'drinking', water: 'drinking', printer: 'idle', window: 'idle', meeting: 'talking' };

/**
 * @param {object} world  §6.2 { floorY, groups, seats, pois, nav:{findPath}, elevator }
 * @param {Array<{id:string, floor:number, character:object, sector?:string}>} npcs
 * @param {object} [opts]
 *   density (0..1, padrão 1) · maxStanding (fração por andar, padrão 0.3) · interval [40,120] s entre saídas ·
 *   stay [4,10] s no destino · walkSpeed 1.1 m/s · random () => [0,1) · animate true
 */
export function startLife(world, npcs, opts = {}) {
  const rnd = opts.random || Math.random;
  const R = (a, b) => a + (b - a) * rnd();
  const interval = opts.interval || [40, 120];
  const stay = opts.stay || [4, 10];
  const speed = opts.walkSpeed || 1.1;
  const maxStanding = opts.maxStanding ?? 0.3;
  const animate = opts.animate !== false;
  let density = clamp(opts.density ?? 1, 0, 1);
  let stopped = false;

  const reserved = new Map();     // chave de vaga → id do NPC
  const states = new Map();
  const perFloor = new Map();     // andar → [estado]
  const pois = (world.pois || []).map((p, i) => ({ ...p, i, slots: poiSlots(p) }));

  const sectorOf = (n) => n.sector ?? AGENTS.find((a) => a.id === n.id)?.sector ?? null;
  // ordem aleatória fixa: os primeiros round(density·N) circulam
  const order = npcs.map((n) => n.id).sort(() => rnd() - 0.5);

  for (const n of npcs) {
    const ch = n.character, root = ch.root;
    const seat = world.seats?.[n.id];
    const home = { x: root.position.x, z: root.position.z, rot: root.rotation.y };
    let stand = seat?.stand;
    if (!stand) { // ao lado da cadeira (esquerda do personagem)
      const c = Math.cos(home.rot), s = Math.sin(home.rot);
      stand = [home.x + c * 0.65, home.z - s * 0.65];
    }
    const st = {
      id: n.id, floor: n.floor ?? seat?.floor ?? 0, sector: sectorOf(n), ch, root,
      parent0: root.parent, y0: root.position.y,
      home, stand: [stand[0], stand[1]],
      mode: 'seated', t: 0, next: R(interval[0] * 0.15, interval[1]), actT: R(1, 8),
      path: null, pi: 0, dest: null, slot: null, after: null, claim: null, visitor: null,
      from: null, rot0: 0,
    };
    ch.setPose?.('seated');
    ch.setActivity?.(pick(SEATED_ACTS));
    states.set(n.id, st);
    if (!perFloor.has(st.floor)) perFloor.set(st.floor, []);
    perFloor.get(st.floor).push(st);
  }

  function pick(list) {
    let r = rnd(), acc = 0;
    for (const [v, w] of list) { acc += w; if (r <= acc) return v; }
    return list[0][0];
  }
  function isMobile(st) { return order.indexOf(st.id) < Math.round(density * order.length); }
  function standingOn(floor) { return perFloor.get(floor).filter((s) => s.mode !== 'seated').length; }
  function canStand(st) {
    const list = perFloor.get(st.floor);
    return standingOn(st.floor) + 1 <= Math.floor(maxStanding * list.length + 1e-9);
  }
  function pos(st) { return [st.root.position.x, st.root.position.z]; }
  function findPath(st, from, to) {
    try {
      const p = world.nav?.findPath?.(st.floor, from, to);
      return Array.isArray(p) && p.length ? p.map((q) => [q[0], q[1]]) : null;
    } catch { return null; }
  }
  function reserve(key, id) { if (!key) return true; if (reserved.has(key) && reserved.get(key) !== id) return false; reserved.set(key, id); return true; }
  function unreserve(st) {
    if (st.slot && reserved.get(st.slot) === st.id) reserved.delete(st.slot);
    st.slot = null;
    if (st.dest?.colleague) {
      const c = states.get(st.dest.colleague);
      if (c && c.visitor === st.id) { c.visitor = null; if (c.mode === 'seated') { c.ch.setActivity('typing'); c.actT = R(4, 10); } }
    }
  }

  // vagas ao redor de um ponto de interesse: o próprio ponto e duas laterais
  function poiSlots(p) {
    let yaw = 0;
    if (typeof p.face === 'number') yaw = p.face;
    else if (Array.isArray(p.face)) yaw = Math.atan2(p.face[0] - p.pos[0], p.face[1] - p.pos[1]);
    const lx = Math.cos(yaw), lz = -Math.sin(yaw);
    return [0, 0.7, -0.7].map((o, k) => ({ k, pos: [p.pos[0] + lx * o, p.pos[1] + lz * o], yaw }));
  }

  // ---- saídas
  function tryOuting(st) {
    if (!isMobile(st) || st.visitor || !canStand(st)) return false;
    const options = [];
    for (const p of pois) if (p.floor === st.floor) for (const s of p.slots) {
      const key = `poi:${p.i}:${s.k}`;
      if (!reserved.has(key)) options.push({ key, pos: s.pos, yaw: s.yaw, act: POI_ACT[p.type] || 'idle', w: s.k === 0 ? 1 : 0.6 });
    }
    for (const c of perFloor.get(st.floor)) {
      if (c === st || c.mode !== 'seated' || c.visitor || !st.sector || c.sector !== st.sector) continue;
      const key = `col:${c.id}`;
      if (reserved.has(key)) continue;
      options.push({ key, pos: c.stand, yaw: Math.atan2(c.home.x - c.stand[0], c.home.z - c.stand[1]), act: 'talking', colleague: c.id, w: 1.2 });
    }
    // sorteio ponderado; tenta até achar um caminho
    for (let tries = 0; tries < 4 && options.length; tries++) {
      let tot = options.reduce((a, o) => a + o.w, 0), r = rnd() * tot, idx = 0;
      for (; idx < options.length - 1; idx++) { r -= options[idx].w; if (r <= 0) break; }
      const o = options.splice(idx, 1)[0];
      const path = findPath(st, st.stand, o.pos);
      if (!path) continue;
      if (!reserve(o.key, st.id)) continue;
      st.slot = o.key;
      st.dest = { pos: o.pos, yaw: o.yaw, act: o.act, colleague: o.colleague || null };
      if (o.colleague) states.get(o.colleague).visitor = st.id;
      rise(st, () => walk(st, path, () => arrive(st)));
      return true;
    }
    return false;
  }

  function rise(st, after) {
    st.mode = 'rising'; st.t = 0; st.after = after;
    st.from = pos(st);
    st.ch.setActivity('idle');
    st.ch.setPose('standing');
  }
  function walk(st, path, after) {
    st.mode = 'walking'; st.path = path; st.pi = 0; st.after = after;
    // descarta o primeiro ponto se for a posição atual
    if (path.length > 1 && dist(path[0], pos(st)) < 0.05) st.pi = 1;
    st.ch.setPose('standing');
    st.ch.setWalkSpeed?.(speed);
    st.ch.setActivity('walking');
  }
  function arrive(st) {
    st.mode = 'visiting'; st.t = R(stay[0], stay[1]);
    st.ch.setActivity('idle');
    st.turnTo = st.dest.yaw;
    st.actPending = st.dest.act;
    if (st.dest.colleague) {
      const c = states.get(st.dest.colleague);
      if (c && c.mode === 'seated') { c.ch.setActivity('talking'); c.actT = st.t + 2; }
    }
  }
  function goHome(st) {
    const path = findPath(st, pos(st), st.stand) || [pos(st), st.stand.slice()];
    walk(st, path, () => sit(st));
  }
  function sit(st) {
    st.mode = 'turning'; st.turnTo = st.home.rot;
    st.ch.setActivity('idle');
  }
  function seatDown(st) {
    st.mode = 'sitting'; st.t = 0; st.from = pos(st);
    st.ch.setPose('seated');
  }
  function seated(st) {
    st.mode = 'seated';
    st.root.position.x = st.home.x; st.root.position.z = st.home.z; st.root.rotation.y = st.home.rot;
    st.next = R(interval[0], interval[1]);
    st.actT = R(5, 15);
    st.ch.setActivity(pick(SEATED_ACTS));
    st.dest = null; st.path = null;
  }

  function turnToward(st, yaw, dt) {
    const d = wrap(yaw - st.root.rotation.y);
    const step = clamp(d, -TURN * dt, TURN * dt);
    st.root.rotation.y = wrap(st.root.rotation.y + step);
    return Math.abs(d - step);
  }

  function step(st, dt) {
    switch (st.mode) {
      case 'seated': {
        st.actT -= dt;
        if (st.actT <= 0 && !st.visitor) { st.ch.setActivity(pick(SEATED_ACTS)); st.actT = R(6, 18); }
        st.next -= dt;
        if (st.next <= 0 && !tryOuting(st)) st.next = R(8, 20);
        break;
      }
      case 'rising': case 'sitting': {
        st.t += dt;
        const k = smooth(clamp(st.t / RISE, 0, 1));
        const to = st.mode === 'rising' ? st.stand : [st.home.x, st.home.z];
        st.root.position.x = st.from[0] + (to[0] - st.from[0]) * k;
        st.root.position.z = st.from[1] + (to[1] - st.from[1]) * k;
        turnToward(st, st.home.rot, dt);
        if (st.t >= RISE) {
          if (st.mode === 'sitting') seated(st);
          else { const f = st.after; st.after = null; f && f(); }
        }
        break;
      }
      case 'walking': {
        let left = speed * dt;
        while (left > 0 && st.pi < st.path.length) {
          const tgt = st.path[st.pi], p = pos(st);
          const d = dist(tgt, p);
          if (d < 1e-4) { st.pi++; continue; }
          const yaw = Math.atan2(tgt[0] - p[0], tgt[1] - p[1]);
          const err = turnToward(st, yaw, dt);
          if (err > 1.2) break;                         // vira antes de seguir
          const mv = Math.min(left, d);
          st.root.position.x += (tgt[0] - p[0]) / d * mv;
          st.root.position.z += (tgt[1] - p[1]) / d * mv;
          left -= mv;
          if (mv >= d - 1e-6) st.pi++;
        }
        if (st.pi >= st.path.length) { const f = st.after; st.after = null; st.path = null; f && f(); }
        break;
      }
      case 'visiting': {
        const err = turnToward(st, st.turnTo, dt);
        if (st.actPending && err < 0.05) { st.ch.setActivity(st.actPending); st.actPending = null; }
        st.t -= dt;
        if (st.t <= 0) { unreserve(st); goHome(st); }
        break;
      }
      case 'turning': {
        if (turnToward(st, st.turnTo, dt) < 0.03) seatDown(st);
        break;
      }
      default: break; // 'claimed'
    }
  }

  function update(dt) {
    if (stopped) return;
    dt = Math.max(0, dt || 0);
    for (const st of states.values()) {
      if (st.mode !== 'claimed') {
        // passos menores quando acelerado (dt grande), para curvas e chegadas precisas
        let left = dt;
        while (left > 1e-6) { const h = Math.min(left, 0.1); step(st, h); left -= h; }
      }
      if (animate) st.ch.update(dt);
    }
  }

  function claim(id) {
    const st = states.get(id);
    if (!st) return Promise.reject(new Error(`NPC desconhecido: ${id}`));
    if (st.mode === 'claimed') return Promise.resolve(st.ch);
    if (st.claim) return st.claim.promise;
    let resolve;
    const promise = new Promise((r) => { resolve = r; });
    st.claim = { promise, resolve };
    unreserve(st);
    if (st.visitor) { const v = states.get(st.visitor); st.visitor = null; if (v?.dest) v.dest.colleague = null; }
    const done = () => {
      st.mode = 'claimed'; st.path = null; st.dest = null; st.after = null;
      st.ch.setPose('standing'); st.ch.setActivity('idle');
      const c = st.claim; st.claim = null; c.resolve(st.ch);
    };
    if (stopped) { done(); return promise; }
    if (st.mode === 'seated' || st.mode === 'sitting') rise(st, done);
    else if (st.mode === 'rising') st.after = done;
    else done();
    return promise;
  }

  function release(id) {
    const st = states.get(id);
    if (!st) return;
    if (st.claim) { // ainda levantando: cancela a reivindicação e volta
      const c = st.claim; st.claim = null; c.resolve(st.ch);
    } else if (st.mode !== 'claimed') return;
    // se o chamador levou o personagem para outro andar/pai, recoloca na saída do elevador do andar dele
    if (st.root.parent !== st.parent0 && st.parent0) {
      st.parent0.add(st.root);
      st.root.position.y = st.y0;
      const out = world.elevator?.out || st.stand;
      st.root.position.x = out[0]; st.root.position.z = out[1];
    }
    if (stopped) return;
    if (st.mode === 'rising') { st.after = () => sit(st); return; }
    st.ch.setPose('standing');
    goHome(st);
  }

  return {
    update,
    claim,
    release,
    /** true enquanto o NPC está reivindicado (ou levantando para atender a um claim) */
    isBusy(id) { const st = states.get(id); return !!st && (st.mode === 'claimed' || !!st.claim); },
    setDensity(v) { density = clamp(+v || 0, 0, 1); },
    stop() {
      stopped = true;
      for (const st of states.values()) {
        if (st.claim) { const c = st.claim; st.claim = null; st.mode = 'claimed'; st.ch.setPose('standing'); c.resolve(st.ch); }
      }
      reserved.clear();
    },
    /** estado interno (testes e depuração) */
    debug() {
      return [...states.values()].map((s) => ({ id: s.id, floor: s.floor, mode: s.mode, slot: s.slot, path: s.path, pi: s.pi, pos: pos(s), home: s.home, stand: s.stand }));
    },
  };
}
