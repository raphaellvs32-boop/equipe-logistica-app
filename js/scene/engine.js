// Motor 3D do Prédio: cena, câmera isométrica, andares, vista externa, personagens (via characters.js/life.js
// com substituto interno), entrada do usuário, entrega de documentos, reuniões, qualidade e estatísticas.
// Contrato: docs/ARQUITETURA.md §6. Dono: Motor 3D.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { getMat } from './materials.js';
import { buildBuilding, FH, ELEVATOR, ENTRANCE, nameTag } from './building.js';
import { createNav } from './nav.js';
import { createNeon } from './neon.js';
import { sign, disposeSprite, disposeAtlas, G, M, C } from './props.js';

const BUBBLE = { ok: '#4CA64C', info: '#2F6F8A', warn: '#D99A2B', crit: '#C0392B' };
const DRAW_BUDGET = 285;                 // meta < 300 chamadas por andar visível (alta)
const CAM_DIR = new THREE.Vector3(13, 13.4, 15).normalize();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lerpAngle = (a, b, t) => { let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI; if (d < -Math.PI) d += Math.PI * 2; return a + d * t; };

async function loadOptional(path) {
  try { return await import(path); } catch (e) { console.warn(`[3D] ${path} indisponível; usando substituto interno.`, e?.message || e); return null; }
}

// ===================================================================== personagem substituto (poucas peças, getMat)
const FB_AVATAR = { skin: '#E0AC7E', hairColor: '#3B2A1E', hairLength: 'short', hairType: 'straight', top: 'shirt', topColor: '#5B7FA6', bottom: 'pants', bottomColor: '#2C313A', beard: false, glasses: false, headset: false };
export function fallbackCharacter(avatar, { pose = 'seated' } = {}) {
  let av = { ...FB_AVATAR, ...(avatar || {}) };
  const root = new THREE.Group(); root.name = 'pessoa';
  const hips = new THREE.Group(); root.add(hips);
  let legs = [], knees = [], arms = [], head = null;
  let curPose = pose, act = 'idle', ph = Math.random() * 6;
  function build() {
    hips.clear(); legs = []; knees = []; arms = [];
    const top = getMat(av.topColor, { r: 0.7 }), bot = getMat(av.top === 'dress' ? av.topColor : av.bottomColor, { r: 0.8 });
    const skin = getMat(av.skin, { r: 0.75 }), hair = getMat(av.hairColor, { r: 0.9 }), shoe = getMat(0x1c1f24, { r: 0.6 });
    hips.add(M(G.box(0.4, 0.56, 0.24), top, 0, 0.3, 0));
    head = new THREE.Group(); head.position.set(0, 0.78, 0.01); hips.add(head);
    head.add(M(G.sph(0.15, 14, 12), skin));
    head.add(M(G.sph(0.158, 14, 10, 0, Math.PI * (av.hairLength === 'buzz' ? 0.42 : 0.55)), hair, 0, 0.015, -0.01));
    if (av.hairLength === 'long' || av.hairLength === 'medium') head.add(M(G.box(0.28, av.hairLength === 'long' ? 0.34 : 0.2, 0.08), hair, 0, av.hairLength === 'long' ? -0.12 : -0.04, -0.12));
    if (av.beard) head.add(M(G.box(0.2, 0.08, 0.06), hair, 0, -0.1, 0.12));
    for (const s of [-1, 1]) {
      const th = new THREE.Group(); th.position.set(s * 0.1, 0, 0); hips.add(th);
      th.add(M(G.box(0.15, 0.46, 0.16), bot, 0, -0.23, 0));
      const kn = new THREE.Group(); kn.position.set(0, -0.46, 0); th.add(kn);
      kn.add(M(G.box(0.13, 0.43, 0.14), bot, 0, -0.215, 0));
      kn.add(M(G.box(0.13, 0.07, 0.24), shoe, 0, -0.43, 0.05));
      legs.push(th); knees.push(kn);
      const sh = new THREE.Group(); sh.position.set(s * 0.26, 0.52, 0); hips.add(sh);
      sh.add(M(G.box(0.1, 0.48, 0.12), top, 0, -0.24, 0));
      sh.add(M(G.sph(0.06, 8, 6), skin, 0, -0.5, 0));
      arms.push(sh);
    }
    applyPose();
  }
  function applyPose() {
    const seated = curPose === 'seated';
    hips.position.y = seated ? 0.5 : 0.92;
    legs.forEach((l) => { l.rotation.x = seated ? -Math.PI / 2 : 0; });
    knees.forEach((k) => { k.rotation.x = seated ? Math.PI / 2 : 0; });
    arms.forEach((a) => { a.rotation.x = seated ? -0.95 : 0; });
  }
  build();
  return {
    root,
    setAvatar(a) { av = { ...FB_AVATAR, ...(a || {}) }; build(); },
    setPose(p) { curPose = p; applyPose(); },
    setActivity(a) { act = a; if (a !== 'walking') applyPose(); },
    update(dt) {
      ph += dt * (act === 'walking' ? 9 : 6);
      if (act === 'walking' && curPose === 'standing') {
        const s = Math.sin(ph) * 0.55;
        legs[0].rotation.x = s; legs[1].rotation.x = -s; knees[0].rotation.x = Math.max(0, -s) * 0.8; knees[1].rotation.x = Math.max(0, s) * 0.8;
        arms[0].rotation.x = -s * 0.7; arms[1].rotation.x = s * 0.7; hips.position.y = 0.92 + Math.abs(Math.cos(ph)) * 0.03;
      } else if (act === 'typing' && curPose === 'seated') {
        arms[0].rotation.x = -0.95 + Math.sin(ph * 2.3) * 0.06; arms[1].rotation.x = -0.95 + Math.sin(ph * 2.3 + 1.7) * 0.06;
      } else if (act === 'talking' || act === 'phone') {
        if (head) head.rotation.y = Math.sin(ph * 0.7) * 0.25;
        if (act === 'phone') arms[1].rotation.x = -2.4;
      }
    },
    dispose() { root.parent?.remove(root); hips.clear(); },
  };
}

// ===================================================================== vida substituta (rotina simples)
function createFallbackLife(world, npcs, { walk, cancelWalk }) {
  const st = new Map(npcs.map((n) => [n.id, { n, claimed: false, busy: false, timer: 40 + Math.random() * 80 }]));
  let density = 1, stopped = false;
  const seatOf = (id) => world.seats[id];
  const standingOn = (f) => [...st.values()].filter((s) => s.n.floor === f && s.busy).length;
  const countOn = (f) => npcs.filter((n) => n.floor === f).length;
  async function sit(s) {
    const seat = seatOf(s.n.id), ch = s.n.character;
    ch.root.position.set(seat.pos[0], 0, seat.pos[1]); ch.root.rotation.y = seat.rot;
    ch.setPose('seated'); ch.setActivity('typing');
  }
  async function visit(s) {
    const ch = s.n.character, seat = seatOf(s.n.id), f = s.n.floor;
    const pois = world.pois.filter((p) => p.floor === f); if (!pois.length) return;
    const poi = pois[(Math.random() * pois.length) | 0];
    s.busy = true; ch.setPose('standing'); ch.root.position.set(seat.stand[0], 0, seat.stand[1]);
    if (!(await walk(ch, world.nav.findPath(f, seat.stand, poi.pos), 1.25)) || s.claimed) return;
    ch.root.rotation.y = poi.face ?? ch.root.rotation.y; ch.setActivity(poi.type === 'coffee' || poi.type === 'water' ? 'drinking' : 'idle');
    await sleep(4000 + Math.random() * 6000); if (s.claimed || stopped) return;
    if (!(await walk(ch, world.nav.findPath(f, [ch.root.position.x, ch.root.position.z], seat.stand), 1.25)) || s.claimed) return;
    s.busy = false; sit(s);
  }
  return {
    update(dt) {
      if (stopped) return;
      for (const s of st.values()) {
        if (s.claimed || s.busy) continue;
        s.timer -= dt;
        if (s.timer <= 0) {
          s.timer = 40 + Math.random() * 80;
          if (Math.random() < density && standingOn(s.n.floor) < Math.max(1, Math.floor(countOn(s.n.floor) * 0.3))) visit(s);
        }
      }
    },
    async claim(id) {
      const s = st.get(id); if (!s) throw new Error('NPC desconhecido: ' + id);
      s.claimed = true; const ch = s.n.character; cancelWalk(ch);
      if (!s.busy) { const seat = seatOf(id); ch.setPose('standing'); ch.root.position.set(seat.stand[0], 0, seat.stand[1]); }
      ch.setPose('standing'); ch.setActivity('idle'); s.busy = true;
      return ch;
    },
    release(id) {
      const s = st.get(id); if (!s) return;
      const ch = s.n.character, seat = seatOf(id);
      (async () => {
        const p = world.nav.findPath(s.n.floor, [ch.root.position.x, ch.root.position.z], seat.stand);
        await walk(ch, p, 1.3); s.claimed = false; s.busy = false; s.timer = 40 + Math.random() * 80; sit(s);
      })();
    },
    isBusy(id) { const s = st.get(id); return !!(s && (s.claimed || s.busy)); },
    setDensity(d) { density = Math.max(0, Math.min(1, d)); },
    stop() { stopped = true; },
  };
}

// ===================================================================== cena
export async function createScene(container, { agents, sectors, floors, quality = 'alta' } = {}) {
  if (!agents || !sectors || !floors) {
    const cfg = await import('../config.js');
    agents = agents || cfg.AGENTS; sectors = sectors || cfg.SECTORS; floors = floors || cfg.FLOORS;
  }
  const [charMod, lifeMod] = await Promise.all([loadOptional('./characters.js'), loadOptional('./life.js')]);

  // ---- renderizador, câmera, luzes
  const renderer = new THREE.WebGLRenderer({ antialias: quality === 'alta', powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true; renderer.shadowMap.autoUpdate = false;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.1;
  renderer.domElement.style.display = 'block'; renderer.domElement.style.width = '100%'; renderer.domElement.style.height = '100%';
  renderer.domElement.style.touchAction = 'none';
  container.appendChild(renderer.domElement);
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0xdfe7ee);
  const camera = new THREE.OrthographicCamera(-10, 10, 8, -8, 0.1, 400);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI / 2.1; controls.minZoom = 0.35; controls.maxZoom = 3.2;
  controls.target.set(0.6, 1.0, 0.6); camera.position.copy(controls.target).addScaledVector(CAM_DIR, 60);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x9aa2ac, 1.15));
  scene.add(new THREE.AmbientLight(0xffffff, 0.3));
  const sun = new THREE.DirectionalLight(0xfff3df, 1.35); sun.castShadow = true;
  sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target);

  // ---- prédio
  const B = buildBuilding({ scene, agents, sectors, floors });
  const nav = createNav(B.grids);
  const neon = createNeon({ quality }); neon.group.position.set(-1.8, 4 * FH, -6.7); neon.group.rotation.y = 0.32; neon.group.scale.setScalar(1.3); scene.add(neon.group);
  const world = {
    floorY: [0, FH, 2 * FH, 3 * FH], groups: B.groups, seats: B.seats, pois: B.pois, nav,
    elevator: { in: ELEVATOR.in.slice(), out: ELEVATOR.out.slice() },
    teamDesks: B.extras.teamDesks, meeting: B.extras.meeting, entrance: ENTRANCE,
  };

  // ---- estado
  let floor = 0, view = 'interior', q = quality, raf = 0, disposed = false, frame = 0;
  const floorCbs = new Set();
  const movers = new Map(); const bubbles = []; const npcById = new Map(); const users = new Map();
  const locks = new Map(); const tmp = new THREE.Vector3();
  const rig = { goal: null, zoom: null, follow: null, followZoom: 1.35 };
  let fps = 60, fpsAcc = 0, fpsN = 0;

  // ---- caminhada (usada por entrega, entrada, reunião e vida substituta)
  function walk(ch, pts, speed = 1.6) {
    return new Promise((res) => {
      cancelWalk(ch);
      const list = pts.filter((p, i) => i > 0 || Math.hypot(p[0] - ch.root.position.x, p[1] - ch.root.position.z) > 0.01);
      if (!list.length) return res(true);
      movers.set(ch, { ch, pts: list, i: 0, speed, res });
      ch.setPose?.('standing'); ch.setWalkSpeed?.(speed); ch.setActivity?.('walking');
    });
  }
  function cancelWalk(ch) { const m = movers.get(ch); if (m) { movers.delete(ch); m.res(false); } }
  function stepMovers(dt) {
    for (const m of [...movers.values()]) {
      const r = m.ch.root, t = m.pts[m.i];
      const dx = t[0] - r.position.x, dz = t[1] - r.position.z, d = Math.hypot(dx, dz), step = m.speed * dt;
      if (d > 0.02) r.rotation.y = lerpAngle(r.rotation.y, Math.atan2(dx, dz), Math.min(1, dt * 12));
      if (d <= step) { r.position.x = t[0]; r.position.z = t[1]; m.i++; }
      else { r.position.x += dx / d * step; r.position.z += dz / d * step; }
      if (m.i >= m.pts.length) { movers.delete(m.ch); m.ch.setActivity?.('idle'); m.res(true); }
    }
  }
  const posOf = (ch) => [ch.root.position.x, ch.root.position.z];
  const walkNav = (ch, f, to, speed) => walk(ch, nav.findPath(f, posOf(ch), to), speed);

  // ---- personagens
  const normalize = (a) => { try { return charMod?.normalizeAvatar ? charMod.normalizeAvatar(a) : a; } catch { return a; } };
  // personagens não entram no mapa de sombra (que só é refeito ao trocar de andar): sombra de contato própria
  const noShadow = (ch) => ch.root.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  function prep(ch) {
    noShadow(ch);
    const orig = ch.update.bind(ch); let last = -1;
    ch.update = (dt) => { if (last === frame) return; last = frame; orig(dt); };
    for (const k of ['setAvatar', 'setPose']) if (ch[k]) { const fn = ch[k].bind(ch); ch[k] = (a) => { fn(a); noShadow(ch); }; }
    return ch;
  }
  function makeChar(avatar, opts) {
    if (charMod?.createCharacter) {
      try { return prep(charMod.createCharacter(normalize(avatar), opts)); } catch (e) { console.warn('[3D] createCharacter falhou; usando substituto.', e); }
    }
    return prep(fallbackCharacter(avatar, opts));
  }
  const meshCount = (o) => { let n = 0; o.traverse((x) => { if ((x.isMesh || x.isSprite) && x.visible) n++; }); return n; };
  function seatChar(ch, seat) {
    ch.root.position.set(seat.pos[0], 0, seat.pos[1]); ch.root.rotation.y = seat.rot;
    ch.setPose?.('seated'); ch.setActivity?.('typing');
  }
  const RECEPCAO = { id: 'recepcao', name: 'Recepção', sector: null, look: { ...FB_AVATAR, skin: '#C68A5E', hairColor: '#241A14', hairLength: 'medium', hairType: 'bun', top: 'blazer', topColor: '#2F6F8A', headset: true } };
  const people = [...agents.filter((a) => B.seats[a.id]), RECEPCAO];
  B.seats.recepcao = B.extras.reception;
  let lod = 'high';
  function spawnNpcs(l) {
    for (const n of npcById.values()) n.character.dispose?.();
    npcById.clear();
    for (const a of people) {
      const seat = B.seats[a.id]; if (!seat) continue;
      const ch = makeChar(a.look, { pose: 'seated', lod: l }); seatChar(ch, seat);
      B.groups[seat.floor].add(ch.root);
      npcById.set(a.id, { id: a.id, floor: seat.floor, sector: a.sector ?? undefined, character: ch });
    }
  }
  // ---- visibilidade por andar/vista
  function applyVisibility() {
    const ext = view === 'exterior';
    B.groups.forEach((g, i) => { g.visible = !ext && i === floor; });
    B.shells.forEach((g, i) => { g.visible = !ext && i === floor; });
    B.stacks.forEach((g, n) => { if (g) g.visible = ext ? n === 4 : n === floor; });
    B.roof.visible = ext; neon.group.visible = ext || floor === 3;
    neon.group.position.y = 4 * FH - (ext ? 0 : 0.4);   // sem o telhado, o letreiro apoia no topo das paredes
    for (const n of npcById.values()) noShadow(n.character);
    for (const u of users.values()) noShadow(u.ch);
    const c = ext ? new THREE.Vector3(0, 2 * FH, 0) : new THREE.Vector3(0, floor * FH, 0);
    const s = ext ? 22 : 14;
    Object.assign(sun.shadow.camera, { left: -s, right: s, top: s, bottom: -s, near: 1, far: 120 }); sun.shadow.camera.updateProjectionMatrix();
    sun.position.copy(c).add(new THREE.Vector3(12, 30, 14)); sun.target.position.copy(c); sun.target.updateMatrixWorld();
    renderer.shadowMap.needsUpdate = true;
  }
  function countVisible() {
    let n = 0; const vt = (o) => { if (!o.visible) return; if (o.isMesh || o.isSprite) n++; o.children.forEach(vt); }; vt(scene); return n;
  }
  // escolhe o nível de detalhe dos personagens pelo orçamento de chamadas de desenho
  spawnNpcs(q === 'alta' ? 'high' : 'low'); lod = q === 'alta' ? 'high' : 'low';
  if (lod === 'high') {
    const sample = npcById.values().next().value; const perUser = sample ? meshCount(sample.character.root) : 12;
    let over = false;
    for (let f = 0; f < 4; f++) { floor = f; applyVisibility(); if (countVisible() + 1 + (f === 0 ? perUser * 2 : 0) > DRAW_BUDGET) over = true; }
    if (over) { lod = 'low'; spawnNpcs('low'); }
  }
  floor = 0;
  const npcs = [...npcById.values()];
  let life = null;
  if (lifeMod?.startLife) { try { life = lifeMod.startLife(world, npcs, { quality: q }); } catch (e) { console.warn('[3D] startLife falhou; usando rotina interna.', e); } }
  if (!life) life = createFallbackLife(world, npcs, { walk, cancelWalk });
  life.setDensity?.(q === 'economica' ? 0.3 : 1);

  // ---- sombras de contato (1 chamada para todos os personagens)
  const blob = new THREE.InstancedMesh(G.cyl(0.34, 0.34, 0.01, 18), getMat(0x000000, { basic: true, opacity: 0.2 }), 64);
  blob.frustumCulled = false; blob.renderOrder = 1; scene.add(blob);
  const bm = new THREE.Matrix4();
  function updateBlobs() {
    let n = 0;
    const add = (ch) => {
      const r = ch.root; if (!r.visible || !r.parent || !r.parent.visible || n >= 64) return;
      r.getWorldPosition(tmp); bm.makeTranslation(tmp.x, r.parent.position.y + 0.014, tmp.z); blob.setMatrixAt(n++, bm);
    };
    for (const v of npcById.values()) add(v.character);
    for (const u of users.values()) add(u.ch);
    blob.count = n; blob.instanceMatrix.needsUpdate = true; blob.visible = n > 0;
  }

  // ---- câmera
  function fit() {
    const w = Math.max(1, container.clientWidth), h = Math.max(1, container.clientHeight), a = w / h;
    const d = Math.max(9.0, 13.2 / a);
    camera.left = -d * a; camera.right = d * a; camera.top = d; camera.bottom = -d; camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
  }
  function camTo(target, zoom) { rig.goal = target.clone(); rig.zoom = zoom; }
  const floorTarget = (f) => (f === 3 ? new THREE.Vector3(0.4, f * FH + 2.2, 0.0) : new THREE.Vector3(0.6, f * FH + 1.0, 0.6));
  const floorZoom = (f) => (f === 3 ? 0.9 : 1);
  function stepCamera(dt) {
    if (rig.follow) { rig.follow.getWorldPosition(tmp); tmp.y += 0.9; rig.goal = tmp.clone(); rig.zoom = rig.followZoom; }
    const k = 1 - Math.exp(-dt * 4);
    if (rig.goal) {
      const dlt = rig.goal.clone().sub(controls.target).multiplyScalar(k);
      controls.target.add(dlt); camera.position.add(dlt);
      if (!rig.follow && rig.goal.distanceToSquared(controls.target) < 1e-4) rig.goal = null;
    }
    if (rig.zoom != null) {
      camera.zoom += (rig.zoom - camera.zoom) * k; camera.updateProjectionMatrix();
      if (!rig.follow && Math.abs(rig.zoom - camera.zoom) < 1e-3) rig.zoom = null;
    }
  }
  controls.addEventListener('start', () => { if (!rig.follow) { rig.goal = null; rig.zoom = null; } });

  // ---- andares e vistas
  function setFloor(n, { keepCamera = false } = {}) {
    n = Math.max(0, Math.min(3, n | 0));
    const changed = n !== floor || view !== 'interior';
    floor = n; view = 'interior'; applyVisibility();
    if (!keepCamera && !rig.follow) camTo(floorTarget(n), floorZoom(n));
    if (changed) floorCbs.forEach((cb) => { try { cb(n); } catch (e) { console.error(e); } });
  }
  function setView(v) {
    if (v === 'exterior') { view = 'exterior'; rig.follow = null; applyVisibility(); camTo(new THREE.Vector3(1.0, 2 * FH - 0.4, 0.5), 0.5); }
    else setFloor(floor);
  }

  // ---- portas do elevador e da entrada
  const doorsAnim = (f, open) => { const d = B.elevatorDoors[f]; if (d) d.target = open ? 1 : 0; };
  const leafs = B.doorLeafs || []; let entryOpen = 0, entryTarget = 0;
  function stepDoors(dt) {
    entryOpen += Math.sign(entryTarget - entryOpen) * Math.min(Math.abs(entryTarget - entryOpen), dt * 2);
    for (const l of leafs) l.position.x = l.userData.x0 + l.userData.s * entryOpen * 0.85;
    for (const d of B.elevatorDoors) {
      d.open += Math.sign(d.target - d.open) * Math.min(Math.abs(d.target - d.open), dt * 2.2);
      d.l.position.x = 7.9 - d.open * 0.56; d.r.position.x = 8.5 + d.open * 0.56;
    }
  }
  async function rideElevator(ch, from, to) {
    await walk(ch, [ELEVATOR.in], 1.6);
    doorsAnim(from, true); await sleep(450);
    ch.root.visible = false; await sleep(250); doorsAnim(from, false);
    setFloor(to, { keepCamera: true });
    B.groups[to].add(ch.root); ch.root.position.set(ELEVATOR.in[0], 0, ELEVATOR.in[1] - 0.3); ch.root.rotation.y = 0;
    await sleep(1000);
    doorsAnim(to, true); await sleep(400); ch.root.visible = true;
    await walk(ch, [ELEVATOR.in, ELEVATOR.out], 1.6); doorsAnim(to, false);
  }

  // ---- balões
  function findChar(id) { return npcById.get(id)?.character || users.get(id)?.ch || null; }
  function bubble(agentId, text, kind = 'info') {
    const ch = findChar(agentId); if (!ch) return;
    const sp = sign(String(text), BUBBLE[kind] || BUBBLE.info, 0.42, { renderOrder: 12 });
    sp.position.set(0, 2.35, 0); ch.root.add(sp);
    bubbles.push({ sp, t: 0, life: 3.2 });
    return sp;
  }
  function stepBubbles(dt) {
    for (let i = bubbles.length - 1; i >= 0; i--) {
      const b = bubbles[i]; b.t += dt;
      b.sp.position.y = 2.35 + Math.min(1, b.t * 4) * 0.1;
      b.sp.material.opacity = b.t > b.life - 0.5 ? Math.max(0, (b.life - b.t) / 0.5) : 1;
      if (b.t >= b.life) { b.sp.parent?.remove(b.sp); disposeSprite(b.sp); bubbles.splice(i, 1); }
    }
  }

  // ---- trava por agente (entregas e reuniões em sequência)
  function withLock(id, fn) {
    const prev = locks.get(id) || Promise.resolve();
    const p = prev.then(fn, fn).finally(() => { if (locks.get(id) === p) locks.delete(id); });
    locks.set(id, p); return p;
  }
  async function claim(id) {
    const n = npcById.get(id); if (!n) throw new Error('Agente sem personagem: ' + id);
    let timer;
    const ch = await Promise.race([
      Promise.resolve(life.claim(id)),
      new Promise((r) => { timer = setTimeout(() => { console.warn('[3D] claim demorou; assumindo o personagem', id); r(n.character); }, 6000); }),
    ]).finally(() => clearTimeout(timer));
    const c = ch || n.character; c.setPose?.('standing'); return c;
  }
  function release(id) {
    const n = npcById.get(id); if (!n) return;
    if (n.character.root.parent !== B.groups[n.floor]) B.groups[n.floor].add(n.character.root);
    n.character.root.visible = true;
    try { life.release(id); } catch (e) { console.warn(e); }
  }

  // ---- entrega de documento
  const paperMat = C.paper();
  async function doDeliver(agentId, dest) {
    const destId = dest === 'diretor' ? 'diretor' : 'coord_juridico';
    const seat = B.seats[agentId], dseat = B.seats[destId];
    if (!dseat) return;
    if (!seat || agentId === destId || !npcById.has(agentId)) { setFloor(dseat.floor); bubble(destId, '📄 RECEBIDO', 'ok'); return; }
    const home = seat.floor, tf = dseat.floor, visitor = B.extras.visitors[destId];
    setFloor(home);
    const ch = await claim(agentId);
    const doc = M(G.box(0.24, 0.32, 0.03), paperMat, 0.2, 1.05, 0.28, { rx: -0.3 }); ch.root.add(doc);
    rig.follow = ch.root; rig.followZoom = 1.3;
    try {
      await walkNav(ch, home, tf === home ? visitor : ELEVATOR.out, 2.0);
      if (tf !== home) { await rideElevator(ch, home, tf); await walkNav(ch, tf, visitor, 2.0); }
      ch.root.rotation.y = Math.atan2(dseat.pos[0] - ch.root.position.x, dseat.pos[1] - ch.root.position.z);
      ch.root.remove(doc); ch.setActivity?.('talking');
      bubble(destId, '📄 RECEBIDO', 'ok');
      await sleep(1800);
      if (tf !== home) { await walkNav(ch, tf, ELEVATOR.out, 2.0); await rideElevator(ch, tf, home); }
      await walkNav(ch, home, seat.stand, 2.0);
    } finally {
      ch.root.remove(doc); rig.follow = null; release(agentId); setFloor(home);
    }
  }

  // ---- reunião de setor
  async function doMeeting(sectorId) {
    const sec = sectors.find((s) => s.id === sectorId); if (!sec) return;
    const f = sec.floor, spot = B.extras.meeting[f]; if (!spot) return;
    const ids = people.filter((a) => a.sector === sectorId && npcById.has(a.id) && !locks.has(a.id)).map((a) => a.id);
    setFloor(f); if (!ids.length) return;
    const [cx, cz] = spot.center, used = [];
    const ring = ids.map((_, k) => {
      const a0 = k / ids.length * Math.PI * 2 + 0.4;
      for (let r = spot.r; r < spot.r + 1.6; r += 0.12) for (const da of [0, 0.25, -0.25, 0.5, -0.5]) {
        const x = cx + Math.sin(a0 + da) * r, z = cz + Math.cos(a0 + da) * r;
        if (nav.isFree(f, x, z) && used.every((u) => Math.hypot(u[0] - x, u[1] - z) > 0.6)) { used.push([x, z]); return [x, z]; }
      }
      const p = nav.nearestFree(f, cx, cz + spot.r); used.push(p); return p;
    });
    await Promise.all(ids.map((id, k) => withLock(id, async () => {
      await sleep(k * 300);
      const ch = await claim(id);
      try {
        await walkNav(ch, f, ring[k], 1.6);
        ch.root.rotation.y = Math.atan2(cx - ch.root.position.x, cz - ch.root.position.z); ch.setActivity?.('talking');
        if (k === 0) bubble(id, 'Reunião · ' + sec.name, 'info');
        await sleep(6500 - k * 300);
        await walkNav(ch, f, B.seats[id].stand, 1.6);
      } finally { release(id); }
    })));
  }

  // ---- entrada do usuário
  let entrance = null;
  async function enterUser({ id, name, avatar, deskIndex = 0 } = {}) {
    if (!id) id = 'usuario';
    if (entrance) skipEntrance();
    const desk = B.extras.teamDesks[((deskIndex | 0) % 3 + 3) % 3];
    const old = users.get(id); if (old) { cancelWalk(old.ch); old.ch.dispose?.(); old.ch.root.parent?.remove(old.ch.root); if (old.tag) { old.tag.parent?.remove(old.tag); disposeSprite(old.tag); } }
    const ch = makeChar(avatar || FB_AVATAR, { pose: 'standing', lod: 'high' });
    const tag = nameTag(name || 'Você', '#84BD00'); tag.position.set(desk.pos[0], 1.95, desk.pos[1] + 0.9); B.groups[0].add(tag);
    const u = { id, ch, desk, tag }; users.set(id, u);
    B.groups[0].add(ch.root); ch.setPose?.('standing');
    ch.root.position.set(ENTRANCE.spawn[0], 0, ENTRANCE.spawn[1]); ch.root.rotation.y = Math.PI;
    view = 'interior'; setFloor(0, { keepCamera: true });
    const ent = entrance = { id, skipped: false, done: null };
    const finish = () => {
      if (entrance === ent) entrance = null; entryTarget = 0;
      cancelWalk(ch); seatChar(ch, desk); ch.root.visible = true;
      if (rig.follow === ch.root) rig.follow = null;
      camTo(floorTarget(0), 1);
    };
    ent.done = (async () => {
      rig.follow = ch.root; rig.followZoom = 1.7;
      entryTarget = 1;
      await walk(ch, [ENTRANCE.door, ENTRANCE.inside], 1.7); entryTarget = 0; if (ent.skipped) return;
      await walkNav(ch, 0, desk.stand, 1.7); if (ent.skipped) return;
      await walk(ch, [desk.pos], 1.0); if (ent.skipped) return;
      finish();
    })();
    ent.finish = finish;
    await ent.done;
  }
  function skipEntrance() {
    const ent = entrance; if (!ent) return;
    ent.skipped = true; ent.finish();
  }
  function updateUserAvatar(id, avatar) {
    const u = users.get(id) || (users.size === 1 && !id ? [...users.values()][0] : null);
    if (u) u.ch.setAvatar?.(normalize(avatar));
  }

  // ---- qualidade
  function setQuality(nq) {
    q = nq === 'economica' ? 'economica' : 'alta';
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q === 'alta' ? 2 : 1.5));
    const size = q === 'alta' ? 2048 : 1024;
    if (sun.shadow.mapSize.x !== size) { sun.shadow.mapSize.set(size, size); sun.shadow.map?.dispose(); sun.shadow.map = null; }
    renderer.shadowMap.type = q === 'alta' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    neon.setQuality(q); life.setDensity?.(q === 'economica' ? 0.3 : 1);
    fit(); renderer.shadowMap.needsUpdate = true;
  }

  // ---- laço
  const clock = new THREE.Clock();
  function loop() {
    if (disposed) return;
    raf = requestAnimationFrame(loop);
    const dt = Math.min(clock.getDelta(), 0.1); frame++;
    fpsAcc += dt; fpsN++; if (fpsAcc >= 0.5) { fps = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0; }
    try { life.update(dt); } catch (e) { console.error('[3D] life.update', e); }
    stepMovers(dt);
    for (const n of npcById.values()) n.character.update(dt);
    for (const u of users.values()) u.ch.update(dt);
    stepBubbles(dt); stepDoors(dt); updateBlobs();
    if (neon.group.visible) neon.update(dt);
    stepCamera(dt); controls.update();
    renderer.render(scene, camera);
  }

  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => fit()) : null;
  ro?.observe(container); window.addEventListener('resize', fit);
  setQuality(q); setFloor(0); camera.zoom = 1; camera.updateProjectionMatrix();
  controls.target.copy(floorTarget(0)); camera.position.copy(controls.target).addScaledVector(CAM_DIR, 60); controls.update();
  loop();

  const api = {
    setFloor: (n) => setFloor(n),
    getFloor: () => floor,
    onFloorChange(cb) { floorCbs.add(cb); return () => floorCbs.delete(cb); },
    setView,
    enterUser,
    skipEntrance,
    updateUserAvatar,
    deliver: (agentId, dest) => withLock(agentId, () => doDeliver(agentId, dest)),
    bubble: (id, text, kind) => { bubble(id, text, kind); },
    meeting: (sectorId) => doMeeting(sectorId),
    setQuality,
    stats() {
      let meshes = 0; const mats = new Set();
      const vt = (o) => { if (!o.visible) return; if (o.isMesh || o.isSprite) { meshes++; (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => mats.add(m)); } o.children.forEach(vt); };
      vt(scene);
      return { drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles, meshes, materials: mats.size, fps: Math.round(fps * 10) / 10 };
    },
    dispose() {
      if (disposed) return; disposed = true;
      cancelAnimationFrame(raf); ro?.disconnect(); window.removeEventListener('resize', fit);
      try { life.stop?.(); } catch { /* ignora */ }
      for (const m of movers.values()) m.res(false); movers.clear();
      for (const n of npcById.values()) n.character.dispose?.();
      for (const u of users.values()) u.ch.dispose?.();
      controls.dispose(); neon.dispose();
      const geos = new Set(), texs = new Set();
      scene.traverse((o) => {
        if (o.geometry) geos.add(o.geometry);
        if (o.isSprite) { if (o.material.map) texs.add(o.material.map); o.material.dispose(); }
      });
      geos.forEach((g) => g.dispose()); texs.forEach((t) => t.dispose());
      disposeAtlas();
      renderer.dispose(); renderer.forceContextLoss?.();
      renderer.domElement.remove();
    },
    // auxiliares para testes/integração (fora do contrato)
    _world: world, _lod: () => lod, _hasCharacters: !!charMod?.createCharacter, _hasLife: !!lifeMod?.startLife,
    _neonText: () => neon.text(),
  };
  return api;
}
