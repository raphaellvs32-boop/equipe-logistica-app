#!/usr/bin/env node
// Testes do motor pixel art (Playwright). Uso: node tests/pixel/run.cjs [filtro]
// Sobe um servidor http local servindo o repositório e abre tests/pixel/demo.html (cena pixel sozinha).
// Screenshots em tests/pixel/shots/.
const http = require('http');
const fs = require('fs');
const path = require('path');
let chromium;
try { ({ chromium } = require('playwright')); }
catch { ({ chromium } = require(require('child_process').execSync('npm root -g').toString().trim() + '/playwright')); }

const ROOT = path.resolve(__dirname, '../..');
const SHOTS = path.join(__dirname, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
const FILTER = process.argv[2] || '';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const f = path.join(ROOT, u);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(f).pipe(res);
});

let ORIGIN;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function assert(cond, msg) { if (!cond) throw new Error('Falhou: ' + msg); }
const T = [];
const test = (name, fn) => T.push({ name, fn });

async function open(browser, { width = 1280, height = 832, speed = 3 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await page.route('**/api/weather', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ name: 'Ipatinga', ok: true, tempC: 24, code: 95, isDay: true, cond: 'tempestade', label: 'Tempestade' }) }));
  await page.goto(`${ORIGIN}/tests/pixel/demo.html?clean&speed=${speed}`);
  await page.waitForFunction(() => window.sceneReady || window.sceneError);
  const err = await page.evaluate(() => window.sceneError);
  assert(!err, 'createScene sem erro: ' + err);
  await page.evaluate(() => { window.__floors = []; sceneAPI.onFloorChange((n) => window.__floors.push(n)); });
  return { ctx, page, errors };
}
const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, name + '.png') });
const people = (page) => page.evaluate(() => sceneAPI.__debug.people());
const person = async (page, id) => (await people(page)).find((p) => p.id === id);
const hasBubble = (page, who, text) => page.evaluate(({ who, text }) => [...document.querySelectorAll('.px-b')].some((b) => b.dataset.who === who && (!text || b.textContent.includes(text))), { who, text });

// Placas: dentro do palco, sem sobrepor outras placas
async function checkSigns(page, label) {
  const r = await page.evaluate(() => {
    const st = document.querySelector('.px-stage').getBoundingClientRect();
    const signs = [...document.querySelectorAll('.px-sign, .px-flr, .px-neon')].map((e) => ({ t: e.textContent, r: e.getBoundingClientRect() }));
    return { st: { l: st.left, t: st.top, r: st.right, b: st.bottom }, signs: signs.map((s) => ({ t: s.t, l: s.r.left, t2: s.r.top, r: s.r.right, b: s.r.bottom })) };
  });
  for (const s of r.signs) assert(s.l >= r.st.l - 1 && s.r <= r.st.r + 1 && s.t2 >= r.st.t - 1 && s.b <= r.st.b + 1, `${label}: placa "${s.t}" cortada pela borda`);
  for (let i = 0; i < r.signs.length; i++) for (let j = i + 1; j < r.signs.length; j++) {
    const a = r.signs[i], b = r.signs[j];
    const ov = Math.min(a.r, b.r) - Math.max(a.l, b.l) > 1 && Math.min(a.b, b.b) - Math.max(a.t2, b.t2) > 1;
    assert(!ov, `${label}: placas "${a.t}" e "${b.t}" sobrepostas`);
  }
  return r.signs.length;
}

// ============================================================================ testes
test('planta válida, 4 andares e vista externa', async (b) => {
  const s = await open(b);
  const { page } = s;
  const issues = await page.evaluate(() => sceneAPI.__debug.validate());
  assert(issues.length === 0, 'planta sem problemas:\n    ' + issues.join('\n    '));
  const counts = [];
  for (const f of [0, 1, 2, 3]) {
    await page.evaluate((f) => sceneAPI.setFloor(f), f);
    await sleep(700);
    assert(await page.evaluate(() => sceneAPI.getFloor()) === f, 'getFloor ' + f);
    const n = await checkSigns(page, 'andar ' + f);
    counts.push(n);
    await shot(page, `0${f + 1}-andar-${f}`);
  }
  assert(counts.every((n) => n >= 4), 'todas as salas com placa: ' + counts);
  const teams = await page.evaluate(() => [0, 1, 2, 3].map((f) => sceneAPI.getTeam(f).length));
  assert(JSON.stringify(teams) === JSON.stringify([6, 6, 9, 1]), 'equipe por andar 6/6/9/1: ' + teams);
  assert(await page.evaluate(() => !!document.querySelector('.px-neon')?.textContent.match(/\d\d:\d\d/)), 'letreiro do terraço com hora');
  await page.evaluate(() => sceneAPI.setView('exterior'));
  await sleep(600);
  await checkSigns(page, 'fachada');
  const neon = await page.evaluate(() => document.querySelector('.px-neon.ext')?.textContent || '');
  assert(/\d\d:\d\d · (DOM|SEG|TER|QUA|QUI|SEX|SAB|SÁB) \d\d\/\d\d/.test(neon), 'letreiro neon com hora e dia: ' + neon);
  await shot(page, '05-fachada');
  // clicar num andar da fachada volta ao interior
  await page.click('.px-flr[data-floor="2"]');
  assert(await page.evaluate(() => sceneAPI.getFloor() === 2 && sceneAPI.getView() === 'interior'), 'clique no andar da fachada abre o andar');
  const st = await page.evaluate(() => sceneAPI.stats());
  assert(st.drawCalls === 1 && st.triangles === 0 && st.materials === 0 && st.meshes > 20 && typeof st.fps === 'number', 'stats(): ' + JSON.stringify(st));
  // rotina: com o tempo, há gente circulando, mas no máximo 30% em pé por andar
  let maxStand = [0, 0, 0, 0];
  for (let i = 0; i < 12; i++) {
    const sb = await page.evaluate(() => [0, 1, 2, 3].map((f) => sceneAPI.__debug.standing(f)));
    maxStand = maxStand.map((m, k) => Math.max(m, sb[k]));
    await sleep(400);
  }
  assert(maxStand[0] <= 2 && maxStand[1] <= 2 && maxStand[2] <= 2 && maxStand[3] === 0, 'no máximo 30% em pé: ' + maxStand);
  assert(maxStand.some((n) => n > 0), 'alguém circula');
  return s;
});

test('enterUser: nasce na porta, anda até a mesa; skipEntrance', async (b) => {
  const s = await open(b);
  const { page } = s;
  await page.evaluate(() => sceneAPI.setFloor(2));
  await page.evaluate(() => { window.__ent = 0; sceneAPI.enterUser({ id: 'ana@x', name: 'Ana Souza', avatar: { skin: '#95603C', hairColor: '#241A14', hairLength: 'long', hairType: 'coily', top: 'dress', topColor: '#C0566B', bottom: 'pants', bottomColor: '#2C313A', glasses: true }, deskIndex: 0 }).then(() => { window.__ent = 1; }); });
  assert(await page.evaluate(() => sceneAPI.getFloor()) === 0, 'câmera no térreo');
  let u = await person(page, 'ana@x');
  assert(u.tile[0] >= 19 && u.tile[0] <= 21 && u.tile[1] >= 23, 'nasce na porta da portaria: ' + u.tile);
  await sleep(500);
  assert(await hasBubble(page, 'ana@x', 'Bom dia, equipe!'), 'balão Bom dia, equipe!');
  await sleep(1200);
  await shot(page, '06-entrada');
  await page.waitForFunction(() => window.__ent === 1, null, { timeout: 20000 });
  u = await person(page, 'ana@x');
  assert(u.state === 'seated' && u.tile[1] === 20, 'sentada na mesa 0 da sala da equipe: ' + JSON.stringify(u));
  // segundo usuário: pular entrada
  const t0 = Date.now();
  await page.evaluate(async () => { const p = sceneAPI.enterUser({ id: 'bruno@x', name: 'Bruno', avatar: { hairLength: 'buzz', top: 'shirt_tie', topColor: '#27314A', beard: true, headset: true }, deskIndex: 2 }); sceneAPI.skipEntrance(); await p; });
  assert(Date.now() - t0 < 1500, 'skipEntrance resolve na hora');
  u = await person(page, 'bruno@x');
  assert(u.state === 'seated', 'Bruno sentado');
  await page.evaluate(() => sceneAPI.updateUserAvatar('bruno@x', { hairLength: 'long', hairType: 'wavy', top: 'blouse', topColor: '#7E6BB0', bottom: 'skirt', bottomColor: '#5F6B79' }));
  await sleep(300);
  await shot(page, '07-sala-equipe');
  return s;
});

test('deliver adv_tributario → coord (mesmo andar)', async (b) => {
  const s = await open(b);
  const { page } = s;
  await page.evaluate(() => sceneAPI.setFloor(3));
  await page.evaluate(() => { window.__d = 0; sceneAPI.deliver('adv_tributario', 'coord').then(() => { window.__d = 1; }); });
  await sleep(200);
  assert(await page.evaluate(() => sceneAPI.getFloor()) === 1, 'vai para o andar do advogado');
  await page.waitForFunction(() => [...document.querySelectorAll('.px-b')].some((b) => b.dataset.who === 'adv_tributario' && b.textContent.includes('validação')), null, { timeout: 20000 });
  const at = await person(page, 'adv_tributario');
  assert(at.tile[0] === 5 && at.tile[1] === 6, 'em frente à mesa do Coordenador: ' + at.tile);
  assert(await page.evaluate(() => sceneAPI.getTeam(1).find((t) => t.id === 'adv_tributario').status) === 'Em conversa', 'status Em conversa na entrega');
  await page.waitForFunction(() => [...document.querySelectorAll('.px-b')].some((b) => b.dataset.who === 'coord_juridico' && b.textContent.includes('Recebido')), null, { timeout: 8000 });
  await shot(page, '08-entrega-coord');
  await page.waitForFunction(() => window.__d === 1, null, { timeout: 25000 });
  const back = await person(page, 'adv_tributario');
  assert(back.state === 'seated' && back.floor === 1 && !back.locked, 'volta e senta');
  return s;
});

test('deliver comprador → diretor (elevador, troca de andar)', async (b) => {
  const s = await open(b, { speed: 4 });
  const { page } = s;
  await page.evaluate(() => { window.__d = 0; window.__floors = []; sceneAPI.deliver('comprador', 'diretor').then(() => { window.__d = 1; }); });
  await page.waitForFunction(() => sceneAPI.__debug.people().find((p) => p.id === 'comprador').hidden, null, { timeout: 20000 });
  await shot(page, '09-elevador');
  await page.waitForFunction(() => sceneAPI.getFloor() === 3, null, { timeout: 10000 });
  await page.waitForFunction(() => [...document.querySelectorAll('.px-b')].some((b) => b.dataset.who === 'comprador' && b.textContent.includes('aval')), null, { timeout: 20000 });
  const at = await person(page, 'comprador');
  assert(at.floor === 3 && at.tile[0] === 7 && at.tile[1] === 7, 'em frente à mesa do Diretor: ' + JSON.stringify(at));
  await page.waitForFunction(() => [...document.querySelectorAll('.px-b')].some((b) => b.dataset.who === 'diretor' && b.textContent.includes('Recebido')), null, { timeout: 8000 });
  await shot(page, '10-entrega-diretor');
  await page.waitForFunction(() => window.__d === 1, null, { timeout: 40000 });
  const fl = await page.evaluate(() => window.__floors);
  assert(fl.includes(3) && fl[fl.length - 1] === 0, 'andar visível segue o especialista e volta: ' + fl);
  const back = await person(page, 'comprador');
  assert(back.state === 'seated' && back.floor === 0 && !back.hidden, 'comprador de volta à mesa');
  // coord → diretor (fluxo do app após validar) e entrega ao próprio destinatário
  await page.evaluate(() => sceneAPI.deliver('diretor', 'diretor'));
  assert(await page.evaluate(() => sceneAPI.getFloor()) === 3, 'entrega ao próprio diretor só mostra a cobertura');
  await page.evaluate(() => sceneAPI.bubble('diretor', '✓ APROVADO', 'ok'));
  await sleep(100);
  assert(await page.evaluate(() => [...document.querySelectorAll('.px-b.ok')].some((b) => b.dataset.who === 'diretor')), 'bubble ok verde');
  for (const k of ['info', 'warn', 'crit']) await page.evaluate((k) => sceneAPI.bubble('diretor', 'Teste ' + k, k), k);
  await sleep(100);
  assert(await page.evaluate(() => !!document.querySelector('.px-b.crit')), 'bubble crit');
  return s;
});

test('meeting(juridico) e painel da equipe (getTeam/onTeamChange/select)', async (b) => {
  const s = await open(b);
  const { page } = s;
  await page.evaluate(() => { window.__tc = 0; sceneAPI.onTeamChange(() => window.__tc++); });
  await page.evaluate(() => { window.__m = 0; sceneAPI.meeting('juridico').then(() => { window.__m = 1; }); });
  assert(await page.evaluate(() => sceneAPI.getFloor()) === 1, 'reunião no 1º andar');
  await page.waitForFunction(() => sceneAPI.getTeam(1).filter((t) => t.status === 'Em conversa').length >= 5, null, { timeout: 20000 });
  await page.waitForFunction(() => [...document.querySelectorAll('.px-b')].some((b) => b.textContent.includes('Reunião')), null, { timeout: 5000 });
  await shot(page, '11-reuniao-juridico');
  await page.waitForFunction(() => window.__m === 1, null, { timeout: 30000 });
  const ppl = (await people(page)).filter((p) => p.home === 1);
  assert(ppl.every((p) => p.state === 'seated'), 'todos de volta às mesas');
  // onTeamChange no máximo 1×/s
  const c0 = await page.evaluate(() => window.__tc);
  await sleep(3000);
  const c1 = await page.evaluate(() => window.__tc);
  assert(c1 - c0 <= 4, `onTeamChange limitado a 1×/s (${c1 - c0} em 3 s)`);
  assert(c1 > 0, 'onTeamChange disparou');
  const team = await page.evaluate(() => sceneAPI.getTeam(2));
  assert(team.length === 9 && team.every((t) => t.id && t.name && t.sector && t.task && ['Trabalhando', 'No café', 'Em conversa', 'Andando'].includes(t.status)), 'getTeam(2) com 9 especialistas e status válidos');
  await page.evaluate(() => sceneAPI.select('dados'));
  await sleep(150);
  assert(await page.evaluate(() => sceneAPI.getFloor()) === 2, 'select muda para o andar do especialista');
  assert(await hasBubble(page, 'dados'), 'balão da tarefa de Dados');
  assert(await page.evaluate(() => sceneAPI.getTeam(2).find((t) => t.id === 'dados').selected), 'Dados marcado como selecionado');
  await shot(page, '12-selecao');
  return s;
});

test('redimensionamento: preenche o container mantendo proporção', async (b) => {
  const s = await open(b, { width: 1280, height: 832 });
  const { page } = s;
  const box = () => page.evaluate(() => { const r = document.querySelector('.px-stage').getBoundingClientRect(); return { w: r.width, h: r.height, l: r.left, t: r.top }; });
  let r = await box();
  assert(Math.abs(r.w / r.h - 320 / 208) < 0.02 && Math.abs(r.h - 832) <= 2, 'desktop: altura cheia ' + JSON.stringify(r));
  await page.setViewportSize({ width: 360, height: 740 });
  await sleep(300);
  r = await box();
  assert(Math.abs(r.w - 360) <= 2 && Math.abs(r.w / r.h - 320 / 208) < 0.02, 'celular 360 px: largura cheia ' + JSON.stringify(r));
  await page.evaluate(() => sceneAPI.setFloor(2));
  await sleep(400);
  await checkSigns(page, 'celular');
  const ovf = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  assert(!ovf, 'sem rolagem horizontal no celular');
  await shot(page, '13-celular');
  // container muda de tamanho sem evento de janela (guia lateral abre/fecha)
  await page.setViewportSize({ width: 1280, height: 832 });
  await page.evaluate(() => { const a = document.getElementById('app'); a.style.left = '384px'; });
  await sleep(300);
  r = await box();
  assert(r.l >= 384 && r.w <= 1280 - 384 + 2, 'acompanha o container (ResizeObserver) ' + JSON.stringify(r));
  await page.evaluate(() => sceneAPI.setQuality('economica'));
  await sleep(1500);
  const fps = (await page.evaluate(() => sceneAPI.stats())).fps;
  assert(fps <= 32, 'econômica limita a ~30 fps: ' + fps);
  await page.evaluate(() => sceneAPI.dispose());
  assert(await page.evaluate(() => !document.querySelector('.px-stage')), 'dispose remove a cena');
  return s;
});

test('personagens: todas as combinações do avatar e retratos', async (b) => {
  const ctx = await b.newContext({ viewport: { width: 1500, height: 980 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.route('**/api/weather', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ name: 'Ipatinga', ok: true, tempC: 24, code: 95, isDay: true, cond: 'tempestade', label: 'Tempestade' }) }));
  await page.goto(ORIGIN + '/tests/pixel/demo.html?clean');
  await page.waitForFunction(() => window.sceneReady);
  const ok = await page.evaluate(async () => {
    const { drawPerson, useCtx, normalizeLook, drawAvatarPortrait } = await import('../../js/scene/pixel/sprites.js');
    const { AGENTS } = await import('../../js/config.js');
    document.body.innerHTML = '';
    document.body.style.cssText = 'margin:0;background:#3a2f47';
    const c = document.createElement('canvas'); c.width = 300; c.height = 180;
    c.style.cssText = 'width:1500px;height:900px;image-rendering:pixelated;display:block';
    document.body.append(c);
    const g = c.getContext('2d'); useCtx(g);
    g.fillStyle = '#E3D8C7'; g.fillRect(0, 0, 300, 180);
    const lens = ['buzz', 'short', 'medium', 'long'], types = ['straight', 'wavy', 'curly', 'coily', 'bun', 'ponytail'], tops = ['shirt', 'tshirt', 'blouse', 'shirt_tie', 'blazer', 'dress'];
    let x = 8;
    // linha 1: comprimento × tipo de cabelo (de frente)
    for (const t of types) for (const l of lens) { drawPerson(normalizeLook({ hairLength: l, hairType: t, hairColor: '#5A3A22', skin: '#E0AC7E' }), x, 20, { dir: 'down' }); x += 12; if (x > 292) break; }
    // linha 2: roupas × direções
    x = 8; const dirs = ['down', 'up', 'left', 'right'];
    for (const top of tops) for (const d of dirs.slice(0, 2)) { drawPerson(normalizeLook({ top, topColor: '#2F6F8A', bottom: top === 'blazer' ? 'skirt' : 'pants', hairLength: 'medium', hairType: 'ponytail' }), x, 46, { dir: d }); x += 12; }
    for (const d of dirs) for (const f of [0, 1]) { drawPerson(normalizeLook({ top: 'dress', topColor: '#D1A93F', hairLength: 'long', hairType: 'wavy', glasses: true, headset: true }), x, 46, { dir: d, frame: f }); x += 12; }
    // linha 3: acessórios e sentados
    x = 8;
    for (const ex of [{ beard: true }, { glasses: true }, { headset: true }, { beard: true, glasses: true, headset: true }]) for (const d of dirs) { drawPerson(normalizeLook({ ...ex, hairLength: 'short', hairType: 'curly' }), x, 72, { dir: d }); x += 12; }
    for (const d of dirs) { drawPerson(normalizeLook({ top: 'shirt_tie', hairType: 'bun', hairLength: 'long' }), x, 72, { dir: d, seated: true }); x += 12; }
    // linha 4–5: os 22 especialistas andando
    x = 8; let y = 100;
    for (const a of AGENTS) { for (const f of [0, 1]) { drawPerson(normalizeLook(a.look), x, y, { dir: f ? 'right' : 'down', frame: f }); x += 12; } if (x > 280) { x = 8; y += 22; } }
    // retratos
    const row = document.createElement('div'); row.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;padding:8px';
    for (const a of AGENTS) { const p = document.createElement('canvas'); drawAvatarPortrait(a.look, p); p.style.cssText = 'width:36px;height:42px;image-rendering:pixelated;background:#F7F9FB;border-radius:6px'; row.append(p); }
    document.body.append(row);
    return true;
  });
  assert(ok, 'galeria desenhada');
  await shot(page, '14-galeria-avatares');
  await page.screenshot({ path: path.join(SHOTS, '14b-galeria-detalhe.png'), clip: { x: 0, y: 0, width: 760, height: 420 } });
  return { ctx, page, errors };
});

// ============================================================================ execução
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  ORIGIN = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const results = [];
  for (const t of T) {
    if (FILTER && !t.name.includes(FILTER)) continue;
    const t0 = Date.now();
    try {
      const s = await t.fn(browser);
      if (s?.errors?.length) throw new Error('Erros de console:\n    ' + s.errors.join('\n    '));
      results.push(true);
      console.log(`✔ ${t.name} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    } catch (e) {
      results.push(false);
      console.log(`✘ ${t.name}\n    ${e.message.split('\n').join('\n    ')}`);
      try { const pages = browser.contexts().flatMap((c) => c.pages()); if (pages.length) await pages[pages.length - 1].screenshot({ path: path.join(SHOTS, 'FALHA-' + T.indexOf(t) + '.png') }); } catch { /* ignora */ }
    } finally {
      for (const c of browser.contexts()) await c.close();
    }
  }
  await browser.close();
  server.close();
  const bad = results.filter((r) => !r).length;
  console.log(`\n${results.length - bad}/${results.length} testes passaram.`);
  process.exit(bad ? 1 : 0);
})();
