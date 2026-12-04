// Motor pixel art do Prédio — vista de cima, canvas 2D de 320×208 ampliado (image-rendering: pixelated).
// Mesma SceneAPI do motor 3D (docs/ARQUITETURA.md §6.1) + extensão do painel da equipe (getTeam/onTeamChange/select).
// Sem three.js. Simula todos os andares e desenha só o visível.
import { T, R, useCtx, drawPerson, drawObj, drawFloorTile, drawWall, normalizeLook, drawAvatarPortrait, luminance, shade } from './sprites.js';
import { LAYOUT, COLS, ROWS, ELEV_IN, ENTRY, SIZE, FLAT, ON_WALL } from './layout.js';

export { drawAvatarPortrait };

const W = COLS * T, H = ROWS * T;              // 320 × 208
const STATUS = { work: 'Trabalhando', coffee: 'No café', meet: 'Em conversa', walk: 'Andando' };
const SPEED_ROUTINE = 26, SPEED_SCRIPT = 34;      // px/s

const TASKS = {
  suprimentos: ['Diligenciando pedidos', 'Cobrando fornecedor', 'Atualizando o PEP'],
  comprador: ['Equalizando 3 cotações', 'Negociando prazo', 'Montando o mapa comparativo'],
  estoque: ['Curva ABC do mês', 'Conferindo o giro', 'Ajustando o cadastro'],
  mrp: ['Calculando ponto de pedido', 'Rodando o MRP', 'Revendo lead time'],
  contratos: ['Medição do contrato', 'Minuta de aditivo', 'Checando o SLA'],
  logistica: ['Roteirizando cargas', 'Cotando frete', 'Agendando coleta'],
  coord_juridico: ['Validando parecer', 'Revisando riscos', 'Definindo estratégia'],
  adv_contratual: ['Cláusula de multa', 'Minuta de fornecimento', 'Revisando garantias'],
  adv_trabalhista: ['Riscos da terceirização', 'Passivo trabalhista', 'Revendo acordo coletivo'],
  adv_tributario: ['Parecer sobre ICMS-ST', 'Créditos de PIS/COFINS', 'Revendo retenções'],
  adv_societario: ['Due diligence de fornecedor', 'Ajuste à LGPD', 'Programa de compliance'],
  adv_ambiental: ['Condicionantes da licença', 'Resíduos na cadeia', 'Revendo o PGRS'],
  planejamento: ['Atualizando a Curva S', 'Replanejando o cronograma', 'Calculando o avanço físico'],
  dados: ['Atualizando o painel de BI', 'Limpando a base', 'Cruzando indicadores'],
  custos: ['Fechando a ETC', 'Orçado × realizado', 'Revendo rateios'],
  financeiro: ['Fluxo de caixa da semana', 'Conciliando pagamentos', 'Projeção de desembolso'],
  solda: ['Revisando a EPS', 'Qualificação de soldador', 'Analisando o ensaio'],
  qualidade: ['Tratando uma RNC', 'Plano de inspeção', 'Auditoria de fornecedor'],
  seguranca: ['Análise de risco da tarefa', 'Inspeção de EPIs', 'Atualizando a APR'],
  editor: ['Revisando o relatório', 'Padronizando o modelo', 'Montando a apresentação'],
  humanizer: ['Deixando o texto mais claro', 'Revisando o tom', 'Resumo executivo'],
  diretor: ['Avaliando pedidos', 'Revendo indicadores', 'Preparando a reunião'],
};
const POI_SAY = { coffee: 'Pausa para o café', vending: 'Um lanche rápido', water: 'Água', sofa: 'Alinhando com o time', chat: 'Alinhando com o time', printer: 'Imprimindo o relatório',
  library: 'Consultando a doutrina', window: 'Pensando…', terrace: 'Respirando um pouco', epi: 'Conferindo os EPIs', curva: 'Atualizando a Curva S' };
const POI_STATUS = { coffee: 'coffee', vending: 'coffee', water: 'coffee', sofa: 'meet', chat: 'meet', terrace: 'coffee', window: 'coffee', printer: 'work', library: 'work', epi: 'work', curva: 'work' };
const MEET_SAY = ['Pauta: prazos da semana', 'Concordo', 'Vou atualizar a planilha', 'Fechado!', 'Tenho um ponto de atenção', 'Combinado'];

const CSS = `
.px-host{background:#1B1622 !important}
.px-stage{position:absolute;overflow:hidden;background:#0F0B14;--u:2px}
.px-stage canvas{position:absolute;inset:0;display:block;width:100%;height:100%;image-rendering:pixelated;image-rendering:crisp-edges;cursor:pointer}
.px-ov{position:absolute;inset:0;pointer-events:none;font-family:VT323,ui-monospace,"Cascadia Mono",Menlo,monospace}
.px-sign{position:absolute;transform:translateY(-50%);font-size:max(9px,calc(var(--u)*6.2));line-height:1;padding:.08em .35em .02em;border-radius:2px;white-space:nowrap;box-shadow:0 0 0 1px #00000040}
.px-b{position:absolute;transform:translate(var(--tx,-50%),-100%);background:#FFFDF7;color:#1C1420;border:max(1px,calc(var(--u)*.6)) solid #1C1420;border-radius:3px;padding:0 .35em;font-size:max(12px,calc(var(--u)*7.2));line-height:1.05;white-space:nowrap;max-width:62%;overflow:hidden;text-overflow:ellipsis;box-shadow:1px 1px 0 #1C142066}
.px-b.sys{background:#EAF6D2}.px-b.ok{background:#E3F2E3;border-color:#2A6129;color:#1E4A1D}.px-b.info{background:#E1EEF3;border-color:#1F4E61;color:#173E4E}
.px-b.warn{background:#FBEFD9;border-color:#6B470E;color:#563A0B}.px-b.crit{background:#F8E1DE;border-color:#8E2A20;color:#6E1F17}.px-b.sel{background:#FFF6C9;border-color:#6B470E}
.px-tag{position:absolute;transform:translate(-50%,0);background:#1C1420;color:#fff;font-size:max(11px,calc(var(--u)*6));line-height:1;padding:.1em .35em;border-radius:2px;white-space:nowrap}
.px-neon{position:absolute;transform:translate(-50%,-50%);font-size:max(13px,calc(var(--u)*11));line-height:1;color:#19E3FF;background:#120B1FDD;border:max(1px,calc(var(--u)*.7)) solid #FF2BD6;border-radius:4px;padding:.06em .4em 0;white-space:nowrap;text-shadow:0 0 4px #19E3FF,0 0 10px #FF2BD6;box-shadow:0 0 calc(var(--u)*4) #FF2BD666}
.px-neon b{color:#9BE000;font-weight:400;text-shadow:0 0 4px #84BD00}
.px-neon.ext{background:transparent;border:0;box-shadow:none;font-size:max(14px,calc(var(--u)*12.5))}
.px-flr{position:absolute;transform:translateY(-50%);font-size:max(10px,calc(var(--u)*6.4));line-height:1.1;color:#F3EDE4;white-space:nowrap;pointer-events:auto;cursor:pointer;background:#1C142099;padding:.05em .35em;border-radius:2px;border-left:max(2px,calc(var(--u)*1.2)) solid var(--c,#84BD00)}
.px-flr:hover{background:#1C1420}
@media (prefers-reduced-motion:reduce){.px-neon{text-shadow:none}}
`;

let fontReady = false;
function injectStyle() {
  if (!document.getElementById('px-style')) {
    const st = document.createElement('style'); st.id = 'px-style'; st.textContent = CSS; document.head.append(st);
  }
  if (!fontReady && typeof FontFace === 'function') {
    fontReady = true;
    try {
      const url = new URL('../../../vendor/fonts/VT323-latin.woff2', import.meta.url).href;
      const ff = new FontFace('VT323', `url(${url}) format("woff2")`);
      document.fonts.add(ff); ff.load().catch(() => { /* sem a fonte: cai no monoespaçado */ });
    } catch { /* ignora */ }
  }
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function clockText() {
  const d = new Date(), tz = { timeZone: 'America/Sao_Paulo' };
  try {
    const hm = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', ...tz });
    const wd = d.toLocaleDateString('pt-BR', { weekday: 'short', ...tz }).replace('.', '').toUpperCase().slice(0, 3);
    const dm = d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', ...tz });
    return { hm, rest: `${wd} ${dm}` };
  } catch { return { hm: '--:--', rest: '' }; }
}

// ====================================================================== montagem
function buildFloor(def, id) {
  const tile = [], walk = [], roomOf = [];
  for (let y = 0; y < ROWS; y++) {
    tile.push([]); walk.push([]); roomOf.push([]);
    for (let x = 0; x < COLS; x++) {
      const b = x === 0 || y === 0 || x === COLS - 1 || y === ROWS - 1;
      tile[y].push(b ? 'W' : 'hall'); walk[y].push(!b); roomOf[y].push(-1);
    }
  }
  def.rooms.forEach((r, ri) => {
    for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) {
      const edge = x === r.x0 || x === r.x1 || y === r.y0 || y === r.y1;
      tile[y][x] = edge ? 'W' : r.st; walk[y][x] = !edge; if (!edge) roomOf[y][x] = ri;
    }
  });
  const doors = [];
  def.rooms.forEach((r) => r.doors.forEach(([x, y]) => { tile[y][x] = 'D:' + r.st; walk[y][x] = y < ROWS - 1; doors.push([x, y]); }));
  const objs = def.objs.map(([k, x, y, w, h, extra]) => {
    const o = { k, x, y, w: w || SIZE[k]?.[0] || 1, h: h || SIZE[k]?.[1] || 1, ...(extra || {}) };
    o.flat = FLAT.has(k); o.wall = ON_WALL.has(k);
    if (!o.flat && !o.wall) for (let j = 0; j < o.h; j++) for (let i = 0; i < o.w; i++) if (walk[y + j]) walk[y + j][x + i] = false;
    return o;
  });
  const seats = {}, team = [];
  for (const o of objs) {
    if (o.k !== 'desk' && o.k !== 'bossdesk') continue;
    const boss = o.k === 'bossdesk';
    const seat = boss ? [o.x + 1, o.y - 1] : [o.x, o.y + 1];
    const stand = boss ? [o.x + 1, o.y + 2] : [o.x, o.y + 2];
    walk[seat[1]][seat[0]] = true; walk[stand[1]][stand[0]] = true;
    const s = { seat, stand, face: boss ? 'down' : 'up', boss, desk: o };
    if (o.agent) seats[o.agent] = s; else if (o.team !== undefined) team[o.team] = s;
  }
  return {
    id, def, tile, walk, roomOf, objs, seats, team, doors,
    pois: def.pois.map(([t, x, y]) => ({ t, x, y, busy: 0 })),
    elevOpen: 0, elevTarget: 0, staticLayer: null,
  };
}

function findPath(F, a, b) {
  const key = (x, y) => y * COLS + x, prev = new Map([[key(a[0], a[1]), null]]), q = [a];
  let head = 0, found = a[0] === b[0] && a[1] === b[1];
  while (head < q.length && !found) {
    const [x, y] = q[head++];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
      const k = key(nx, ny);
      if (prev.has(k)) continue;
      const goal = nx === b[0] && ny === b[1];
      if (!F.walk[ny][nx] && !goal) continue;
      prev.set(k, [x, y]); q.push([nx, ny]);
      if (goal) { found = true; break; }
    }
  }
  if (!prev.has(key(b[0], b[1]))) return null;
  const out = []; let c = [b[0], b[1]];
  while (c) { out.unshift([c[0] * T + 4, c[1] * T + 7]); c = prev.get(key(c[0], c[1])); }
  return out;
}

// ====================================================================== cena
export async function createScene(container, { agents = [], sectors = [], floors = [], quality = 'alta', speed = 1 } = {}) {
  if (!container) throw new Error('container ausente');
  const probe = document.createElement('canvas').getContext('2d');
  if (!probe) throw new Error('Canvas 2D indisponível');
  injectStyle();

  let seed = 7;
  const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const sectorById = Object.fromEntries(sectors.map((s) => [s.id, s]));
  const NF = Math.min(LAYOUT.length, Math.max(1, floors.length || LAYOUT.length));
  const F = LAYOUT.slice(0, NF).map((d, i) => buildFloor(d, i));

  // ---------------------------------------------------------------- DOM
  container.classList.add('px-host');
  const stage = document.createElement('div'); stage.className = 'px-stage';
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  cv.setAttribute('aria-hidden', 'true');
  const ctx = cv.getContext('2d'); ctx.imageSmoothingEnabled = false;
  const ov = document.createElement('div'); ov.className = 'px-ov';
  const signLayer = document.createElement('div'), dynLayer = document.createElement('div');
  ov.append(signLayer, dynLayer); stage.append(cv, ov); container.append(stage);

  function fit() {
    const cw = container.clientWidth, ch = container.clientHeight;
    if (!cw || !ch) return;
    const s = Math.min(cw / W, ch / H);
    const w = Math.floor(W * s), hh = Math.floor(H * s);
    Object.assign(stage.style, { width: w + 'px', height: hh + 'px', left: Math.floor((cw - w) / 2) + 'px', top: Math.floor((ch - hh) / 2) + 'px' });
    stage.style.setProperty('--u', (w / W).toFixed(3) + 'px');
  }
  fit();
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(fit) : null;
  ro?.observe(container);
  addEventListener('resize', fit);

  // ---------------------------------------------------------------- pessoas
  const people = [];               // especialistas + usuários
  const byId = new Map();
  for (const a of agents) {
    const f = Math.min(NF - 1, Math.max(0, a.floor ?? sectorById[a.sector]?.floor ?? 0));
    let s = F[f].seats[a.id];
    if (!s) continue;              // especialista sem mesa nesta planta
    const tasks = TASKS[a.id] || ['Trabalhando no pedido'];
    const p = {
      id: a.id, name: a.name, short: a.short || a.name, sector: a.sector, kind: 'agent', look: normalizeLook(a.look), home: f, floor: f,
      seat: s.seat, stand: s.stand, face: s.face, boss: s.boss, tasks, task: tasks[0], status: 'work', state: 'seated',
      timer: 3 + rnd() * 12, dir: s.face, anim: 0, px: 0, py: 0, hidden: false, locked: 0,
    };
    sitDown(p); people.push(p); byId.set(p.id, p);
  }
  const users = new Map();

  function seatXY(p) { return [p.seat[0] * T + (p.boss ? 4 : 8), p.seat[1] * T + 7]; }
  function sitDown(p) {
    [p.px, p.py] = seatXY(p); p.state = 'seated'; p.dir = p.face; p.route = null; p.status = 'work'; p.carry = false;
  }
  function standUp(p) {
    if (p.state === 'seated') { p.px = p.stand[0] * T + 4; p.py = p.stand[1] * T + 7; p.state = 'idle'; }
  }
  const tileOf = (p) => [Math.max(0, Math.min(COLS - 1, Math.round((p.px - 4) / T))), Math.max(0, Math.min(ROWS - 1, Math.round((p.py - 7) / T)))];

  // ---------------------------------------------------------------- tempo de simulação
  const timers = [];
  const wait = (sec) => new Promise((res) => timers.push({ t: sec, res }));
  let disposed = false;

  // ---- clima de Ipatinga (Open-Meteo via /api/weather): alimenta o letreiro e a fachada
  let weather = { ok: false };
  let weatherTimer = 0;
  async function loadWeather() {
    try {
      const r = await fetch('/api/weather', { headers: { accept: 'application/json' } });
      if (r.ok) { const d = await r.json(); if (d && d.ok && typeof d.tempC === 'number') weather = d; }
    } catch (e) { /* sem rede: mantém o último valor e cai no relógio simples */ }
  }
  function localHour() {
    try {
      const t = new Date().toLocaleTimeString('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hour12: false });
      const [h, m] = t.split(':').map(Number); return h + m / 60;
    } catch (e) { const d = new Date(); return d.getHours() + d.getMinutes() / 60; }
  }
  loadWeather();
  weatherTimer = setInterval(() => { if (!disposed) loadWeather(); }, 900000);

  function cancelWalk(p) { p.route = null; const f = p.onArrive; p.onArrive = null; f && f(); }
  function walkTo(p, tile, sp = SPEED_SCRIPT) {
    return new Promise((res) => {
      if (disposed) return res();
      const prevArrive = p.onArrive; p.onArrive = null; prevArrive && prevArrive();
      const pts = findPath(F[p.floor], tileOf(p), tile);
      if (!pts) { p.px = tile[0] * T + 4; p.py = tile[1] * T + 7; return res(); }
      p.route = pts; p.speed = sp; p.onArrive = res;
    });
  }
  function stepWalk(p, dt) {
    if (!p.route) return;
    if (!p.route.length) { p.route = null; const f = p.onArrive; p.onArrive = null; f && f(); return; }
    const [tx, ty] = p.route[0], dx = tx - p.px, dy = ty - p.py, d = Math.hypot(dx, dy), sp = (p.speed || SPEED_ROUTINE) * dt;
    if (Math.abs(dx) > Math.abs(dy)) p.dir = dx > 0 ? 'right' : 'left'; else if (d > 0.1) p.dir = dy > 0 ? 'down' : 'up';
    if (d <= sp) { p.px = tx; p.py = ty; p.route.shift(); } else { p.px += dx / d * sp; p.py += dy / d * sp; }
    p.anim += dt;
  }

  // ---------------------------------------------------------------- balões
  let bubbles = [], bid = 0;
  function say(p, text, kind = '', life = 3.6) {
    if (!p) return;
    bubbles = bubbles.filter((b) => b.who !== p.id);
    bubbles.push({ id: ++bid, who: p.id, text: String(text), kind, t: life });
    const mine = bubbles.filter((b) => (byId.get(b.who) || users.get(b.who))?.floor === p.floor);
    if (mine.length > 5) { const drop = mine.find((b) => !b.kind || b.kind === 'sys') || mine[0]; bubbles = bubbles.filter((b) => b !== drop); }
  }
  const who = (id) => byId.get(id) || users.get(id) || null;

  // ---------------------------------------------------------------- vista / andar
  let floor = 0, view = 'interior', follow = null, sel = null;
  const floorCbs = new Set(), viewCbs = new Set(), teamCbs = new Set();
  let signsKey = '';
  function showFloor(n) {
    n = Math.max(0, Math.min(NF - 1, n | 0));
    if (n === floor) return;
    floor = n; signsKey = '';
    for (const cb of floorCbs) { try { cb(n); } catch (e) { console.warn(e); } }
  }
  function setViewInternal(v) {
    v = v === 'exterior' ? 'exterior' : 'interior';
    if (v === view) return;
    view = v; signsKey = '';
    for (const cb of viewCbs) { try { cb(v); } catch (e) { console.warn(e); } }
  }

  // ---------------------------------------------------------------- rotina (vida)
  function standingOn(f) { let n = 0; for (const p of people) if (p.floor === f && p.state !== 'seated') n++; return n; }
  const perFloor = F.map((_, f) => people.filter((p) => p.home === f).length);
  function routine(p, dt) {
    const Fl = F[p.floor];
    if (p.state === 'seated') {
      p.timer -= dt;
      if (p.timer > 0) return;
      const free = Fl.pois.filter((o) => !o.busy);
      if (rnd() < 0.45 || p.boss || !free.length || standingOn(p.floor) + 1 > Math.max(1, Math.floor(perFloor[p.floor] * 0.3))) {
        p.task = p.tasks[(rnd() * p.tasks.length) | 0];
        if (rnd() < 0.55) say(p, p.task + '…');
        p.timer = 6 + rnd() * 10;
        return;
      }
      const poi = free[(rnd() * free.length) | 0];
      poi.busy = 1; p.poi = poi; standUp(p); p.status = 'walk'; p.state = 'walking';
      walkTo(p, [poi.x, poi.y], SPEED_ROUTINE).then(() => {
        if (p.state !== 'walking') return;
        p.state = 'atpoi'; p.timer = 3 + rnd() * 4; p.dir = 'up'; p.status = POI_STATUS[poi.t] || 'walk';
        if (rnd() < 0.7) say(p, POI_SAY[poi.t] || '…');
      });
    } else if (p.state === 'atpoi') {
      p.timer -= dt;
      if (p.timer > 0) return;
      if (p.poi) p.poi.busy = 0; p.poi = null;
      p.status = 'walk'; p.state = 'returning';
      walkTo(p, p.stand, SPEED_ROUTINE).then(() => { if (p.state === 'returning') { sitDown(p); p.timer = 8 + rnd() * 14; } });
    }
  }

  // ---------------------------------------------------------------- controle por roteiro (entrega, reunião)
  const locks = new Map();
  function withLock(id, fn) {
    const prev = locks.get(id) || Promise.resolve();
    const run = prev.then(fn, fn).catch((e) => console.warn('[pixel]', e));
    const p = run.finally(() => { if (locks.get(id) === p) locks.delete(id); });
    locks.set(id, p); return p;
  }
  function claim(p) {
    p.locked++;
    if (p.poi) { p.poi.busy = 0; p.poi = null; }
    if (p.state !== 'seated') { cancelWalk(p); p.state = 'script'; }
    else { standUp(p); p.state = 'script'; }
    p.status = 'walk';
  }
  function release(p) { p.locked = Math.max(0, p.locked - 1); if (p.state !== 'seated') sitDown(p); p.timer = 8 + rnd() * 10; }

  async function ride(p, to) {
    const from = p.floor;
    await walkTo(p, ELEV_IN); p.dir = 'up';
    F[from].elevTarget = 1; await wait(0.5);
    p.hidden = true; await wait(0.3); F[from].elevTarget = 0;
    await wait(0.9);
    if (disposed) return;
    p.floor = to; p.px = ELEV_IN[0] * T + 4; p.py = ELEV_IN[1] * T + 7;
    if (follow === p) showFloor(to);
    F[to].elevTarget = 1; await wait(0.5);
    p.hidden = false; p.dir = 'down'; await wait(0.2);
    F[to].elevTarget = 0;
  }
  async function goHome(p) {
    if (p.floor !== p.home) await ride(p, p.home);
    await walkTo(p, p.stand);
    sitDown(p);
  }

  async function doDeliver(agentId, dest) {
    const boss = byId.get(dest === 'diretor' ? 'diretor' : 'coord_juridico');
    if (!boss) return;
    const p = byId.get(agentId);
    const docTxt = dest === 'diretor' ? '📄 Documento para o seu aval' : '📄 Parecer para validação';
    if (!p || p === boss) { showFloor(boss.floor); say(boss, '📄 Recebido', 'ok', 3.5); await wait(1.5); return; }
    follow = p; showFloor(p.floor);
    claim(p);
    try {
      p.carry = true; say(p, 'Levando o documento…', 'info', 2.5);
      if (p.floor !== boss.floor) await ride(p, boss.floor);
      await walkTo(p, boss.stand);
      p.dir = 'up'; p.status = 'meet'; p.carry = false;
      say(p, docTxt, 'info', 3.2);
      await wait(1.7);
      say(boss, dest === 'diretor' ? 'Recebido. Vou avaliar.' : 'Recebido. Vou validar.', 'ok', 3.2);
      await wait(1.6);
      p.status = 'walk';
      await goHome(p);
    } finally {
      if (follow === p) follow = null;
      release(p);
    }
  }

  // Lugares de reunião: em volta da mesa (ou sofás) mais próxima do ponto de reunião, espaçados.
  function meetingSpots(Fl, center, n) {
    const ri = Fl.roomOf[center[1]]?.[center[0]] ?? -1;
    const near = Fl.objs.filter((o) => ['table', 'ctable', 'sofa'].includes(o.k) && (ri < 0 || Fl.roomOf[o.y][o.x] === ri))
      .sort((a, b) => Math.hypot(a.x + a.w / 2 - center[0], a.y + a.h / 2 - center[1]) - Math.hypot(b.x + b.w / 2 - center[0], b.y + b.h / 2 - center[1]));
    const table = near[0];
    const focus = table ? [table.x + (table.w - 1) / 2, table.y + (table.h - 1) / 2] : center;
    const taken = new Set();
    for (const p of [...people, ...users.values()]) if (p.floor === Fl.id) taken.add(p.seat[1] * COLS + p.seat[0]);
    for (const [x, y] of Fl.doors) taken.add(y * COLS + x);
    const blockedBy = (x, y, o) => x >= o.x && x < o.x + o.w && y >= o.y && y < o.y + o.h;
    const cand = [];
    for (let y = 1; y < ROWS - 1; y++) for (let x = 1; x < COLS - 1; x++) {
      if (!Fl.walk[y][x] || taken.has(y * COLS + x) || (ri >= 0 && Fl.roomOf[y][x] !== ri)) continue;
      const adj = table && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => blockedBy(x + dx, y + dy, table));
      cand.push({ x, y, adj, d: Math.hypot(x - focus[0], y - focus[1]) });
    }
    cand.sort((a, b) => (b.adj - a.adj) || (a.d - b.d));
    const out = [];
    for (const pass of [true, false]) for (const c of cand) {
      if (out.length >= n) break;
      if (out.some((o) => o[0] === c.x && o[1] === c.y)) continue;
      if (pass && out.some((o) => Math.abs(o[0] - c.x) + Math.abs(o[1] - c.y) < 2)) continue;
      out.push([c.x, c.y]);
    }
    while (out.length < n) out.push(center);
    return { spots: out, focus };
  }
  async function doMeeting(sectorId) {
    const sec = sectorById[sectorId]; if (!sec) return;
    const f = Math.min(NF - 1, sec.floor | 0), Fl = F[f];
    showFloor(f);
    const team = people.filter((p) => p.sector === sectorId && p.home === f && !locks.has(p.id));
    if (!team.length) return;
    const { spots, focus } = meetingSpots(Fl, Fl.def.meet || ELEV_IN, team.length);
    await Promise.all(team.map((p, k) => withLock(p.id, async () => {
      await wait(k * 0.3);
      claim(p);
      try {
        if (p.floor !== f) await ride(p, f);
        await walkTo(p, spots[k]);
        const dx = focus[0] - spots[k][0], dy = focus[1] - spots[k][1];
        p.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
        p.status = 'meet';
        if (k === 0) say(p, 'Reunião · ' + sec.name, 'info', 3.2);
        await wait(1.6 + k * 0.9);
        if (k > 0 || team.length === 1) say(p, MEET_SAY[(k + bid) % MEET_SAY.length], '', 2.4);
        await wait(Math.max(0.8, 5 - k * 0.9));
        p.status = 'walk';
        await goHome(p);
      } finally { release(p); }
    })));
  }

  // ---------------------------------------------------------------- usuários (sala da equipe)
  let entrance = null;
  function makeUser(id, name, avatar, deskIndex) {
    const d = F[0].team[((deskIndex | 0) % 3 + 3) % 3] || F[0].team[0];
    let u = users.get(id);
    if (!u) {
      u = { id, kind: 'user', sector: 'equipe', home: 0, floor: 0, boss: false, tasks: ['Trabalhando'], task: 'Trabalhando', status: 'work', anim: 0, locked: 1, hidden: false };
      users.set(id, u);
    }
    Object.assign(u, { name: name || 'Você', short: (name || 'Você').split(' ')[0], look: normalizeLook(avatar), seat: d.seat, stand: d.stand, face: d.face });
    return u;
  }
  function enterUser({ id, name, avatar, deskIndex = 0 } = {}) {
    if (!id) id = 'usuario';
    if (entrance) skipEntrance();
    const u = makeUser(id, name, avatar, deskIndex);
    cancelWalk(u);
    u.floor = 0; u.state = 'script'; u.status = 'walk'; u.hidden = false;
    u.px = ENTRY[0] * T + 8; u.py = ENTRY[1] * T + 7; u.dir = 'up';
    setViewInternal('interior'); showFloor(0); follow = u;
    say(u, 'Bom dia, equipe!', 'sys', 4);
    let done;
    const promise = new Promise((res) => { done = res; });
    const ent = entrance = { u, done, over: false };
    F[0].doorOpen = 1;
    (async () => {
      await wait(0.4);
      if (ent.over) return;
      await walkTo(u, u.stand, 30);
      if (ent.over) return;
      finishEntrance(ent);
    })();
    return promise;
  }
  function finishEntrance(ent) {
    if (!ent || ent.over) return;
    ent.over = true;
    if (entrance === ent) entrance = null;
    sitDown(ent.u); F[0].doorOpen = 0;
    if (follow === ent.u) follow = null;
    ent.done();
  }
  function skipEntrance() {
    const ent = entrance; if (!ent) return;
    cancelWalk(ent.u);
    finishEntrance(ent);
  }

  // ---------------------------------------------------------------- equipe (painel)
  function teamOf(f) {
    return people.filter((p) => p.home === f).map((p) => ({
      id: p.id, name: p.name, sector: p.sector,
      status: STATUS[p.status] || STATUS.work, task: p.task, floor: p.floor, selected: sel === p.id,
    }));
  }
  let teamSig = '', teamT = 0;          // teamT: próximo instante (relógio real) em que pode avisar
  function teamTick() {
    const now = performance.now();
    if (now < teamT || !teamCbs.size) return;
    teamT = now + 1000;
    const sig = people.map((p) => p.id + p.status + p.task + (sel === p.id ? '*' : '')).join('|');
    if (sig === teamSig) return;
    teamSig = sig;
    for (const cb of teamCbs) { try { cb(floor); } catch (e) { console.warn(e); } }
  }
  function select(agentId) {
    const p = byId.get(agentId);
    sel = p ? p.id : null;
    if (!p) return;
    if (view !== 'interior') setViewInternal('interior');
    follow = null; showFloor(p.floor);
    say(p, p.task + '…', 'sel', 4);
    teamSig = '';
  }

  // ---------------------------------------------------------------- simulação
  function tick(dt) {
    for (const p of people) {
      if (p.route) stepWalk(p, dt);
      if (!p.locked) routine(p, dt);
    }
    for (const u of users.values()) if (u.route) stepWalk(u, dt);
    for (let i = timers.length - 1; i >= 0; i--) { const t = timers[i]; t.t -= dt; if (t.t <= 0) { timers.splice(i, 1); t.res(); } }
    for (const Fl of F) Fl.elevOpen += Math.sign(Fl.elevTarget - Fl.elevOpen) * Math.min(Math.abs(Fl.elevTarget - Fl.elevOpen), dt * 2.5);
    for (const b of bubbles) b.t -= dt;
    bubbles = bubbles.filter((b) => b.t > 0);
    if (follow && !follow.hidden && follow.floor !== floor) showFloor(follow.floor);
    teamTick();
  }
  for (let i = 0; i < 140; i++) tick(0.05);   // pré-aquecimento: abre com gente circulando
  bubbles = [];

  // ---------------------------------------------------------------- desenho do interior
  function staticLayer(Fl) {
    if (Fl.staticLayer) return Fl.staticLayer;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'); const old = useCtx(g);
    try {
      for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
        let t = Fl.tile[y][x];
        if (t === 'W') {
          const below = y < ROWS - 1 && Fl.tile[y + 1][x] !== 'W';
          drawWall(x, y, below, y === 0 && x % 5 === 2);
          continue;
        }
        const door = t.startsWith('D:'); if (door) t = t.slice(2);
        drawFloorTile(t, x, y);
        if (door) { R(x * T, y * T, T, 1, '#00000022'); R(x * T + 1, y * T + 3, T - 2, 2, '#00000014'); }
      }
      for (const o of Fl.objs) if (o.flat) drawObj(o);
    } finally { useCtx(old); }
    return (Fl.staticLayer = c);
  }

  let time = 0;
  function drawInterior() {
    const Fl = F[floor];
    ctx.drawImage(staticLayer(Fl), 0, 0);
    const draw = [];
    for (const o of Fl.objs) {
      if (o.flat) continue;
      const key = o.wall ? -1 : (o.y + o.h) * T - (o.k === 'desk' ? 6 : 0);
      draw.push({ y: key, f: () => drawObj(o, time, { elevOpen: Fl.elevOpen }) });
    }
    const list = [...people, ...users.values()].filter((p) => p.floor === floor && !p.hidden);
    for (const p of list) {
      const seated = p.state === 'seated';
      const chair = seated && !p.boss;
      draw.push({ y: p.py + (chair ? -8 : seated ? -1 : 0), f: () => {
        if (sel === p.id) { R(Math.round(p.px) - 5, Math.round(p.py) - 1, 10, 3, '#F0D24A'); }
        if (chair) R(p.px - 4, p.py - 4, 8, 4, '#B5523D');
        const moving = !!(p.route && p.route.length);
        drawPerson(p.look, p.px, p.py - (chair ? 2 : 0), { dir: seated ? p.face : p.dir, seated, frame: moving ? ((p.anim * 6) | 0) % 2 : 0 });
        if (chair) R(p.px - 4, p.py - 1, 8, 2, '#8A3E2E');
        if (p.carry) { R(Math.round(p.px) + 3, Math.round(p.py) - 6, 3, 4, '#FFFDF7'); R(Math.round(p.px) + 3, Math.round(p.py) - 6, 3, 1, '#84BD00'); }
      } });
    }
    draw.sort((a, b) => a.y - b.y);
    const old = useCtx(ctx);
    try { for (const d of draw) d.f(); } finally { useCtx(old); }
  }

  // ---------------------------------------------------------------- fachada (vista externa)
  const stars = Array.from({ length: 46 }, () => [rnd() * W, rnd() * 120, rnd()]);
  const rainDrops = Array.from({ length: 96 }, () => [rnd() * (W + 40), rnd() * 210, 0.55 + rnd() * 0.8]);
  const snowFlakes = Array.from({ length: 70 }, () => [rnd() * W, rnd() * 210, 0.4 + rnd() * 0.8, rnd() * 6.28]);
  const skyline = []; for (let x = -4; x < W; ) { const w = 14 + (rnd() * 22 | 0); skyline.push([x, w, 40 + (rnd() * 60 | 0)]); x += w + 2; }
  const walkers = [0, 1, 2].map((i) => ({ look: normalizeLook(agents[(i * 7 + 3) % Math.max(1, agents.length)]?.look), x: rnd() * W, v: (i % 2 ? -1 : 1) * (10 + rnd() * 8), y: 190 + i * 3 }));
  const BX = 96, BW = 128;
  const lerp = (a, b, t) => a.map((v, k) => Math.round(v + (b[k] - v) * t));
  let skyStops = [[0, [20, 15, 36]], [182, [60, 40, 80]]];
  function skyColor(y) {
    let i = 0; while (i < skyStops.length - 2 && y > skyStops[i + 1][0]) i++;
    const [y0, a] = skyStops[i], [y1, b] = skyStops[i + 1], t = Math.max(0, Math.min(1, (y - y0) / (y1 - y0)));
    const c = lerp(a, b, t); return `rgb(${c[0]},${c[1]},${c[2]})`;
  }
  // decide céu (cor, dia/noite) a partir do clima atual e da hora local
  // ícone pixel do tempo para o letreiro (SVG inline; 1em de altura, alinhado ao texto)
  const WICON = {
    sun:   '<rect x="3" y="3" width="4" height="4" fill="#FFD23F"/><rect x="4" y="4" width="2" height="2" fill="#FFE27A"/><rect x="4" y="1" width="2" height="1" fill="#FFE27A"/><rect x="4" y="8" width="2" height="1" fill="#FFE27A"/><rect x="1" y="4" width="1" height="2" fill="#FFE27A"/><rect x="8" y="4" width="1" height="2" fill="#FFE27A"/>',
    moon:  '<path d="M3 2 h3 v1 h-2 v4 h2 v1 h-3 z" fill="#F3EDE4"/><rect x="5" y="2" width="2" height="6" fill="#F3EDE4"/><rect x="7" y="3" width="1" height="4" fill="#D9D0C2"/>',
    cloud: '<rect x="2" y="5" width="6" height="2" fill="#E9ECF2"/><rect x="3" y="3" width="4" height="2" fill="#F6F8FC"/><rect x="2" y="6" width="6" height="1" fill="#C3C9D6"/>',
    rain:  '<rect x="2" y="3" width="6" height="2" fill="#D7DBE6"/><rect x="3" y="2" width="4" height="1" fill="#F2F5FA"/><rect x="3" y="6" width="1" height="2" fill="#7FC4E0"/><rect x="5" y="6" width="1" height="2" fill="#7FC4E0"/><rect x="7" y="6" width="1" height="2" fill="#7FC4E0"/>',
    storm: '<rect x="2" y="2" width="6" height="2" fill="#8A8E9A"/><rect x="3" y="1" width="4" height="1" fill="#AAB0BC"/><path d="M5 4 h2 l-1 2 h1 l-2 3 v-2 h-1 z" fill="#FFD23F"/>',
    snow:  '<rect x="2" y="3" width="6" height="2" fill="#E9ECF2"/><rect x="3" y="2" width="4" height="1" fill="#FBFCFE"/><rect x="3" y="7" width="1" height="1" fill="#fff"/><rect x="5" y="7" width="1" height="1" fill="#fff"/><rect x="7" y="7" width="1" height="1" fill="#fff"/>',
  };
  function iconKey(cond, isDay) {
    if (cond === 'limpo') return isDay ? 'sun' : 'moon';
    if (cond === 'nuvens' || cond === 'nublado' || cond === 'neblina') return 'cloud';
    if (cond === 'garoa' || cond === 'chuva' || cond === 'chuva_forte') return 'rain';
    if (cond === 'tempestade') return 'storm';
    if (cond === 'neve') return 'snow';
    return 'cloud';
  }
  function weatherIcon() {
    if (!weather.ok) return '';
    const k = iconKey(weather.cond, weather.isDay);
    return `<svg viewBox="0 0 10 10" shape-rendering="crispEdges" style="height:.8em;width:.8em;vertical-align:-.05em;margin:0 .15ch 0 .1ch">${WICON[k]}</svg>`;
  }
  function computeSky() {
    const hr = localHour();
    const cond = weather.ok ? weather.cond : 'limpo';
    const night = weather.ok ? !weather.isDay : (hr < 6 || hr >= 18.5);
    const dawn = hr >= 5 && hr < 7.5, dusk = hr >= 17 && hr < 19;
    let top, bot;
    if (night) { top = [16, 16, 34]; bot = [44, 32, 66]; }
    else if (dawn || dusk) { top = [74, 52, 100]; bot = [242, 150, 108]; }
    else { top = [84, 160, 226]; bot = [198, 226, 242]; }
    const grey = cond === 'nublado' ? 0.55 : (cond === 'chuva' ? 0.6 : (cond === 'chuva_forte' || cond === 'tempestade') ? 0.82 : (cond === 'nuvens' || cond === 'garoa' || cond === 'neblina') ? 0.32 : (cond === 'neve') ? 0.4 : 0);
    if (grey) { const g = night ? [50, 52, 64] : [116, 120, 130]; top = lerp(top, g, grey * 0.7); bot = lerp(bot, lerp(g, night ? [70, 72, 86] : [168, 172, 180], 0.4), grey); }
    skyStops = [[0, top], [182, bot]];
    return { hr, cond, night };
  }
  function puff(x, y, c, c2) { R(x, y + 6, 34, 6, c); R(x + 6, y + 2, 22, 6, c); R(x + 12, y, 12, 5, c); R(x + 2, y + 6, 30, 2, c2); R(x + 8, y + 2, 16, 2, c2); }
  function drawCelestial(sky) {
    const covered = ['nublado', 'chuva', 'chuva_forte', 'tempestade'].includes(sky.cond);
    if (sky.night) { const mx = 40, my = 20; R(mx + 1, my - 4, 6, 1, '#F3EDE4'); R(mx, my - 3, 8, 6, '#F3EDE4'); R(mx + 1, my + 3, 6, 1, '#F3EDE4'); R(mx + 2, my - 3, 4, 2, '#FFFDF7'); R(mx + 1, my + 1, 2, 2, '#D9D0C2'); return; }
    if (covered) return;
    const t = Math.max(0, Math.min(1, (sky.hr - 6) / 12)), sx = Math.round(20 + t * (W - 40)), sy = Math.round(150 - Math.sin(t * Math.PI) * 120);
    R(sx - 6, sy - 1, 14, 3, '#FFE27A'); R(sx - 1, sy - 6, 3, 14, '#FFE27A');
    R(sx - 4, sy - 4, 9, 9, '#FFD23F'); R(sx - 3, sy - 3, 7, 7, '#FFE27A'); R(sx - 2, sy - 2, 3, 3, '#FFF3C4');
  }
  function drawClouds(sky) {
    const n = (sky.cond === 'nuvens' || sky.cond === 'garoa') ? 2 : (sky.cond === 'nublado' || sky.cond === 'chuva') ? 4 : (sky.cond === 'chuva_forte' || sky.cond === 'tempestade') ? 5 : (sky.cond === 'neblina' || sky.cond === 'neve') ? 3 : 0;
    if (!n) return;
    const dark = sky.cond === 'tempestade' || sky.cond === 'chuva_forte';
    const c = dark ? '#43434F' : sky.night ? '#565264' : '#E9ECF2', c2 = dark ? '#35353F' : sky.night ? '#656074' : '#FBFCFE';
    for (let i = 0; i < n; i++) { const base = (i * 83 + 17) % 260; const x = Math.round(((base + time * (6 + i * 2)) % (W + 80)) - 40); const y = 12 + (i * 11) % 46; puff(x, y, c, c2); }
  }
  function drawWeatherFront(sky) {
    const c = sky.cond;
    if (['garoa', 'chuva', 'chuva_forte', 'tempestade'].includes(c)) {
      const heavy = c === 'chuva_forte' || c === 'tempestade', cnt = c === 'garoa' ? 28 : heavy ? 96 : 60, spd = heavy ? 300 : 190, len = heavy ? 7 : 5;
      ctx.globalAlpha = heavy ? 0.7 : 0.5;
      for (let i = 0; i < cnt; i++) { const d = rainDrops[i % rainDrops.length]; const x = Math.round((d[0] + time * 40 + (1 - d[2]) * 6) % (W + 40) - 20); const y = Math.round((d[1] + time * spd * d[2]) % 212); R(x, y, 1, len, '#BFE8FF'); }
      ctx.globalAlpha = 1;
    }
    if (c === 'neve') { ctx.globalAlpha = 0.9; for (let i = 0; i < snowFlakes.length; i++) { const f = snowFlakes[i]; const y = Math.round((f[1] + time * 40 * f[2]) % 212); const x = Math.round((f[0] + Math.sin(time * 0.7 + f[3]) * 6 + W) % W); R(x, y, 2, 2, '#FFFFFF'); } ctx.globalAlpha = 1; }
    if (c === 'neblina') { ctx.globalAlpha = 0.22; for (let y = 150; y < 204; y += 6) R(0, Math.round(y + (time * 4) % 6), W, 3, '#E8ECF2'); ctx.globalAlpha = 1; }
    if (c === 'tempestade' && ((time * 0.7) % 4) < 0.12) { ctx.globalAlpha = 0.5; R(0, 0, W, 212, '#FFFFFF'); ctx.globalAlpha = 1; }
  }
  const FLOOR_BANDS = [[152, 182], [124, 152], [96, 124], [70, 96]];   // y0, y1 por andar (térreo → cobertura)
  function drawExterior(dt) {
    const old = useCtx(ctx);
    try {
      // céu conforme o clima e a hora de Ipatinga
      const sky = computeSky();
      for (let y = 0; y < 182; y += 2) R(0, y, W, 2, skyColor(y));
      if (sky.night) for (const [x, y, k] of stars) if (((time * 0.8 + k * 7) % 5) > 0.4) R(x, y, 1, 1, k > 0.7 ? '#FFF6C9' : '#BFB3D6');
      drawCelestial(sky);
      drawClouds(sky);
      // cidade ao fundo
      for (const [x, w, hh] of skyline) {
        R(x, 182 - hh, w, hh, '#2A2040'); R(x, 182 - hh, w, 1, '#3A2E55');
        for (let yy = 182 - hh + 4; yy < 176; yy += 6) for (let xx = x + 2; xx < x + w - 2; xx += 4) if (((xx * 13 + yy * 7) % 11) < 3) R(xx, yy, 2, 2, '#E8C46A88');
      }
      // calçada e rua
      R(0, 182, W, 12, '#6B6470'); for (let x = 0; x < W; x += 16) R(x, 182, 1, 12, '#5A5360'); R(0, 182, W, 1, '#8A8290');
      R(0, 194, W, 14, '#2B2730'); for (let x = 0; x < W; x += 24) R(x + 4, 201, 12, 1, '#D9C66A');
      // prédio
      R(BX - 4, 66, BW + 8, 4, '#8A7A68');                        // platibanda da cobertura
      R(BX, 70, BW, 112, '#D8CBB8');
      R(BX, 70, 3, 112, '#C4B5A0'); R(BX + BW - 3, 70, 3, 112, '#C4B5A0');
      FLOOR_BANDS.forEach(([y0, y1], f) => {
        R(BX, y1 - 2, BW, 2, '#A8977F');
        const secs = sectors.filter((s) => s.floor === f);
        const sw = Math.floor((BW - 16) / Math.max(1, secs.length));
        secs.forEach((s, i) => R(BX + 8 + i * sw, y1 - 4, sw - 2, 2, s.color));
        if (f === 0) return;
        const n = f === 3 ? 4 : 6;
        for (let i = 0; i < n; i++) {
          const wx = BX + 8 + i * 20, wy = y0 + 4, wh = y1 - y0 - 11;
          const lit = ((i * 5 + f * 3 + ((time / 9) | 0)) % 7) !== 0;
          R(wx - 1, wy - 1, 14, wh + 2, '#A8977F');
          R(wx, wy, 12, wh, lit ? '#FFD772' : '#46506A');
          if (lit) { R(wx, wy, 12, 2, '#FFE9A8'); R(wx + 2, wy + wh - 4, 3, 4, '#2B2F38AA'); }
          R(wx + 6, wy, 1, wh, '#B89B7A');
        }
        if (f === 3) {                                              // terraço da cobertura
          R(BX + 88, y0 + 2, 36, y1 - y0 - 4, '#3A2350');
          for (let x = BX + 88; x < BX + 124; x += 4) R(x, y1 - 10, 1, 7, '#9AA3AE');
          R(BX + 88, y1 - 10, 36, 1, '#C3CCD6');
          for (let x = BX + 90; x < BX + 122; x += 7) { R(x, y1 - 14, 5, 4, '#3F8F5A'); R(x + 1, y1 - 16, 3, 2, '#62BF7C'); }
        }
      });
      // térreo: portaria de vidro com marquise verde
      const [g0, g1] = FLOOR_BANDS[0];
      for (const wx of [BX + 8, BX + 28, BX + 92, BX + 112]) { R(wx - 1, g0 + 5, 10, 18, '#A8977F'); R(wx, g0 + 6, 8, 16, '#FFE9A8'); R(wx, g0 + 6, 8, 2, '#FFF6C9'); }
      R(BX + 46, g0 + 2, 36, 3, '#84BD00'); R(BX + 46, g0 + 5, 36, 1, '#5F8A00');
      R(BX + 50, g0 + 6, 28, g1 - g0 - 6, '#5F8A00'); R(BX + 52, g0 + 7, 24, g1 - g0 - 7, '#CFEFFF');
      R(BX + 63, g0 + 7, 2, g1 - g0 - 7, '#5F8A00'); R(BX + 52, g0 + 7, 24, 3, '#E9F8FF');
      R(BX + 44, g1, 40, 2, '#9AA3AE');
      // estrutura e letreiro no topo
      R(BX + 22, 48, 3, 18, '#3A3F48'); R(BX + BW - 25, 48, 3, 18, '#3A3F48'); R(BX + 22, 56, BW - 44, 2, '#3A3F48');
      const glow = 0.85 + Math.sin(time * 3) * 0.05 + (((time * 7) | 0) % 37 === 0 ? -0.3 : 0);
      R(BX + 6, 24, BW - 12, 26, '#120B1F');
      ctx.globalAlpha = Math.max(0.4, glow);
      R(BX + 6, 24, BW - 12, 2, '#FF2BD6'); R(BX + 6, 48, BW - 12, 2, '#FF2BD6'); R(BX + 6, 24, 2, 26, '#FF2BD6'); R(BX + BW - 8, 24, 2, 26, '#FF2BD6');
      R(BX + 9, 27, BW - 18, 1, '#19E3FF'); R(BX + 9, 46, BW - 18, 1, '#19E3FF');
      ctx.globalAlpha = 1;
      // postes, árvores
      for (const lx of [56, 262]) {
        ctx.globalAlpha = 0.07; for (let i = 0; i < 40; i += 2) R(lx + 1 - 2 - i / 4, 141 + i, 4 + i / 2, 2, '#FFE9A8');
        ctx.globalAlpha = 0.18; R(lx - 8, 182, 18, 3, '#FFE9A8'); ctx.globalAlpha = 1;
        R(lx, 140, 2, 44, '#3A3F48'); R(lx - 3, 138, 8, 3, '#3A3F48'); R(lx - 2, 141, 6, 2, '#FFF6C9');
      }
      for (const tx of [24, 70, 246, 292]) { R(tx + 3, 166, 3, 16, '#5A3E28'); R(tx - 2, 150, 13, 14, '#2D6A4F'); R(tx, 146, 9, 6, '#3F8F5A'); R(tx + 2, 152, 4, 3, '#4FA86A'); }
      // pedestres
      for (const w of walkers) {
        w.x += w.v * dt; if (w.x > W + 8) w.x = -8; if (w.x < -8) w.x = W + 8;
        drawPerson(w.look, w.x, w.y, { dir: w.v > 0 ? 'right' : 'left', frame: ((time * 5) | 0) % 2 });
      }
      drawWeatherFront(sky);
    } finally { useCtx(old); }
  }

  // ---------------------------------------------------------------- sobreposições HTML
  const pctX = (x) => (x / W * 100).toFixed(3) + '%', pctY = (y) => (y / H * 100).toFixed(3) + '%';
  let neonEl = null, clockT = 0;
  function renderSigns() {
    const key = view + floor;
    if (key === signsKey) return;
    signsKey = key;
    let h = '';
    if (view === 'interior') {
      for (const r of F[floor].def.rooms) {
        const c = (r.sector && sectorById[r.sector]?.color) || r.color || '#3A424D';
        const fg = luminance(c) > 0.32 ? '#1C2630' : '#FFFFFF';
        const [sx, sy] = r.sign;
        h += `<div class="px-sign" data-room="${esc(r.name)}" style="left:${pctX(sx * T + 1)};top:${pctY(sy * T + 4)};background:${c};color:${fg}">${esc(r.name)}</div>`;
      }
      const nz = F[floor].def.neon;
      if (nz) h += `<div class="px-neon" style="left:${pctX(nz[0] * T)};top:${pctY(nz[1] * T)}"></div>`;
    } else {
      h += `<div class="px-neon ext" style="left:${pctX(BX + BW / 2)};top:${pctY(37.5)}"></div>`;
      FLOOR_BANDS.forEach(([y0, y1], f) => {
        if (f >= NF) return;
        const fl = floors[f] || { name: 'Andar ' + f, sub: '' };
        const c = f === 0 ? '#84BD00' : (sectors.find((s) => s.floor === f)?.color || '#84BD00');
        h += `<div class="px-flr" data-floor="${f}" title="${esc(fl.sub || '')}" style="left:${pctX(BX + BW + 8)};top:${pctY((y0 + y1) / 2)};--c:${c}">${esc(fl.name)}</div>`;
      });
    }
    signLayer.innerHTML = h;
    neonEl = signLayer.querySelector('.px-neon');
    clockT = 0;
  }
  signLayer.addEventListener('click', (e) => {
    const el = e.target.closest('.px-flr'); if (!el) return;
    setViewInternal('interior'); follow = null; showFloor(+el.dataset.floor);
  });

  const bubbleEls = new Map();
  let tagEl = null;
  function renderDyn() {
    const live = new Set();
    if (view === 'interior') {
      for (const b of bubbles) {
        const p = who(b.who);
        if (!p || p.floor !== floor || p.hidden) continue;
        live.add(b.id);
        let el = bubbleEls.get(b.id);
        if (!el) {
          el = document.createElement('div'); el.className = 'px-b' + (b.kind ? ' ' + b.kind : '');
          el.textContent = b.text; el.dataset.who = b.who; dynLayer.append(el); bubbleEls.set(b.id, el);
        }
        const seatedLift = p.state === 'seated' && !p.boss ? 2 : 0;
        const fx = p.px / W;
        el.style.left = pctX(p.px); el.style.top = pctY(p.py - 14 - seatedLift);
        el.style.setProperty('--tx', fx < 0.2 ? '-12%' : fx > 0.8 ? '-88%' : '-50%');
      }
    }
    for (const [id, el] of bubbleEls) if (!live.has(id)) { el.remove(); bubbleEls.delete(id); }
    const sp = sel && byId.get(sel);
    const showTag = view === 'interior' && sp && sp.floor === floor && !sp.hidden && !bubbles.some((b) => b.who === sel);
    if (showTag) {
      if (!tagEl) { tagEl = document.createElement('div'); tagEl.className = 'px-tag'; dynLayer.append(tagEl); }
      tagEl.textContent = sp.short; tagEl.style.left = pctX(sp.px); tagEl.style.top = pctY(sp.py + 2);
    } else if (tagEl) { tagEl.remove(); tagEl = null; }
  }

  // ---------------------------------------------------------------- laço
  let raf = 0, last = performance.now(), frames = 0, fpsT = 0, fps = 0, acc = 0;
  let minFrame = quality === 'economica' ? 1 / 30 : 0;
  function frame(now) {
    if (disposed) return;
    raf = requestAnimationFrame(frame);
    const realDt = Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now;
    const dt = Math.min(0.05, realDt) * speed;
    tick(dt);
    time += dt;
    acc += realDt;
    if (acc < minFrame) return;
    const rdt = acc; acc = 0;
    render(rdt * speed);
    frames++; fpsT += rdt;
    if (fpsT >= 1) { fps = Math.round(frames / fpsT); frames = 0; fpsT = 0; }
  }
  function render(dt = 0) {
    if (view === 'interior') drawInterior(); else drawExterior(dt);
    renderSigns();
    renderDyn();
    clockT -= dt;
    if (neonEl && clockT <= 0) {
      clockT = 1; const c = clockText();
      const w = weather.ok ? ` <b>·</b> ${weatherIcon()}${esc(weather.tempC + '°')}` : '';
      neonEl.innerHTML = `${esc(c.hm)} <b>·</b> ${esc(c.rest)}${w}`;
    }
  }
  render(0);
  raf = requestAnimationFrame(frame);

  // ---------------------------------------------------------------- clique no canvas
  cv.addEventListener('click', (e) => {
    const r = cv.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width * W, y = (e.clientY - r.top) / r.height * H;
    if (view === 'exterior') {
      if (x < BX || x > BX + BW) return;
      const f = FLOOR_BANDS.findIndex(([y0, y1]) => y >= y0 && y < y1);
      if (f >= 0 && f < NF) { setViewInternal('interior'); follow = null; showFloor(f); }
      return;
    }
    let best = null, bd = 12;
    for (const p of people) {
      if (p.floor !== floor || p.hidden) continue;
      const d = Math.hypot(p.px - x, p.py - 6 - y);
      if (d < bd) { bd = d; best = p; }
    }
    if (best) select(best.id);
  });

  // ---------------------------------------------------------------- SceneAPI
  const api = {
    setFloor(n) { follow = null; if (view !== 'interior') setViewInternal('interior'); showFloor(n); },
    getFloor: () => floor,
    onFloorChange(cb) { floorCbs.add(cb); return () => floorCbs.delete(cb); },
    onViewChange(cb) { viewCbs.add(cb); return () => viewCbs.delete(cb); },
    setView(v) { setViewInternal(v); render(0); },
    getView: () => view,
    enterUser,
    skipEntrance,
    updateUserAvatar(id, avatar) { const u = users.get(id); if (u) u.look = normalizeLook(avatar); },
    deliver: (agentId, dest) => withLock(agentId, () => doDeliver(agentId, dest)),
    bubble(agentId, text, kind = 'info') { const p = who(agentId); if (p) say(p, text, ['ok', 'info', 'warn', 'crit'].includes(kind) ? kind : 'info', 4.5); },
    meeting: (sectorId) => doMeeting(sectorId),
    setQuality(q) { minFrame = q === 'economica' ? 1 / 30 : 0; },
    stats() {
      const meshes = view === 'interior' ? F[floor].objs.length + people.filter((p) => p.floor === floor).length + [...users.values()].filter((u) => u.floor === floor).length : 1;
      return { drawCalls: 1, triangles: 0, meshes, materials: 0, fps };
    },
    getTeam(f = floor) { return teamOf(Math.max(0, Math.min(NF - 1, f | 0))); },
    onTeamChange(cb) { teamCbs.add(cb); return () => teamCbs.delete(cb); },
    select,
    drawAvatarPortrait,
    dispose() {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(raf);
      clearInterval(weatherTimer);
      ro?.disconnect(); removeEventListener('resize', fit);
      for (const p of [...people, ...users.values()]) cancelWalk(p);
      for (const t of timers.splice(0)) t.res();
      if (entrance) { entrance.over = true; entrance.done(); entrance = null; }
      stage.remove(); container.classList.remove('px-host');
      floorCbs.clear(); viewCbs.clear(); teamCbs.clear();
    },
    // diagnóstico (testes): problemas de planta, posições
    __debug: {
      validate: () => validate(F, people),
      people: () => [...people, ...users.values()].map((p) => ({ id: p.id, floor: p.floor, home: p.home, state: p.state, status: p.status, tile: tileOf(p), hidden: p.hidden, locked: p.locked })),
      standing: (f) => standingOn(f),
      render: () => render(0),
      tick: (sec) => { for (let t = 0; t < sec; t += 0.05) tick(0.05); },
    },
  };
  return api;
}

// ====================================================================== verificação da planta (testes)
function validate(F, people) {
  const issues = [];
  for (const Fl of F) {
    const tag = `andar ${Fl.id}`;
    // móveis sobrepostos (que bloqueiam passagem)
    const occ = new Map();
    for (const o of Fl.objs) {
      if (o.flat || o.wall) continue;
      for (let j = 0; j < o.h; j++) for (let i = 0; i < o.w; i++) {
        const k = (o.y + j) * COLS + o.x + i;
        if (Fl.tile[o.y + j]?.[o.x + i] === 'W' || String(Fl.tile[o.y + j]?.[o.x + i]).startsWith('D:')) issues.push(`${tag}: ${o.k} em (${o.x + i},${o.y + j}) sobre parede/porta`);
        if (occ.has(k)) issues.push(`${tag}: ${o.k} sobreposto a ${occ.get(k)} em (${o.x + i},${o.y + j})`);
        occ.set(k, o.k);
      }
    }
    // portas: os dois lados livres
    for (const [x, y] of Fl.doors) {
      if (y === ROWS - 1) { if (!Fl.walk[y - 1][x]) issues.push(`${tag}: porta de entrada (${x},${y}) bloqueada por dentro`); continue; }
      const horiz = Fl.tile[y][x - 1] === 'W' || Fl.tile[y][x + 1] === 'W';
      const sides = horiz ? [[x, y - 1], [x, y + 1]] : [[x - 1, y], [x + 1, y]];
      for (const [sx, sy] of sides) if (!Fl.walk[sy]?.[sx]) issues.push(`${tag}: porta (${x},${y}) bloqueada em (${sx},${sy})`);
    }
    // alcance: elevador → mesas, pontos de interesse, reunião
    const reach = (t) => !!findPath(Fl, ELEV_IN, t);
    for (const [id, s] of Object.entries(Fl.seats)) if (!reach(s.stand)) issues.push(`${tag}: mesa de ${id} inalcançável`);
    Fl.team.forEach((s, i) => { if (s && !reach(s.stand)) issues.push(`${tag}: mesa da equipe ${i} inalcançável`); });
    for (const p of Fl.pois) { if (!reach([p.x, p.y])) issues.push(`${tag}: ponto ${p.t} (${p.x},${p.y}) inalcançável`); if (!Fl.walk[p.y][p.x]) issues.push(`${tag}: ponto ${p.t} (${p.x},${p.y}) sobre móvel`); }
    if (Fl.def.meet && !reach(Fl.def.meet)) issues.push(`${tag}: ponto de reunião inalcançável`);
    if (Fl.id === 0 && !findPath(Fl, ENTRY, Fl.team[0].stand)) issues.push('térreo: porta de entrada sem caminho até a sala da equipe');
  }
  const seen = new Set();
  for (const p of people) { const k = p.home + ':' + p.seat; if (seen.has(k)) issues.push(`cadeira repetida: ${p.id}`); seen.add(k); }
  return issues;
}
