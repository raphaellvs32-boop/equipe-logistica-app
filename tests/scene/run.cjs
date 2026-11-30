// Teste do motor 3D: serve o repositório, abre tests/scene/demo.html no Chromium (Playwright),
// mede chamadas de desenho por andar (alta/economica), testa vista externa, entrada do usuário,
// entregas e reunião, verifica a navegação e salva screenshots em tests/scene/shots/.
// Uso: node tests/scene/run.cjs [--headed]
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..', '..');
const SHOTS = path.join(__dirname, 'shots');
const BUDGET = 300;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml' };

function serve() {
  return new Promise((res) => {
    const srv = http.createServer((req, rsp) => {
      const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      const f = path.join(ROOT, p);
      if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { rsp.writeHead(404); return rsp.end('404'); }
      rsp.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      fs.createReadStream(f).pipe(rsp);
    });
    srv.listen(0, '127.0.0.1', () => res(srv));
  });
}

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const optional = ['characters.js', 'life.js'].filter((f) => !fs.existsSync(path.join(ROOT, 'js', 'scene', f)));
  const browser = await chromium.launch({ headless: !process.argv.includes('--headed'), args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const t = m.text();
    // módulos opcionais ainda não entregues pelo agente de Personagens: 404 esperado
    if (/Failed to load resource.*404/.test(t) && optional.length) return;
    errors.push(t);
  });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  const report = { draws: {}, checks: [], optionalMissing: optional };
  const ok = (name, pass, info) => { report.checks.push({ name, pass: !!pass, info }); console.log(`${pass ? 'OK  ' : 'FALHA'} ${name}${info !== undefined ? ' — ' + JSON.stringify(info) : ''}`); };
  const shot = (name) => page.screenshot({ path: path.join(SHOTS, name + '.png') });
  const wait = (ms) => page.waitForTimeout(ms);
  const stats = () => page.evaluate(() => window.sceneAPI.stats());

  try {
    await page.goto(`${base}/tests/scene/demo.html?clean`);
    await page.waitForFunction(() => window.sceneReady || window.sceneError, null, { timeout: 120000 });
    const err = await page.evaluate(() => window.sceneError);
    if (err) throw new Error(err);
    const info = await page.evaluate(() => ({ chars: window.sceneAPI._hasCharacters, life: window.sceneAPI._hasLife, lod: window.sceneAPI._lod(), neon: window.sceneAPI._neonText() }));
    report.info = info; console.log('cena:', JSON.stringify(info));

    // ---- chamadas de desenho por andar
    for (const q of ['alta', 'economica']) {
      await page.evaluate((qq) => window.sceneAPI.setQuality(qq), q);
      report.draws[q] = [];
      for (let f = 0; f < 4; f++) {
        await page.evaluate((n) => window.sceneAPI.setFloor(n), f);
        await wait(2200);
        const s = await stats();
        report.draws[q].push(s);
        await shot(`andar${f}-${q}`);
        if (q === 'alta') ok(`andar ${f} < ${BUDGET} chamadas (alta)`, s.drawCalls < BUDGET, s);
        else console.log(`     andar ${f} (economica):`, JSON.stringify(s));
      }
    }
    await page.evaluate(() => window.sceneAPI.setQuality('alta'));

    // ---- vista externa
    await page.evaluate(() => window.sceneAPI.setView('exterior'));
    await wait(2600);
    report.draws.exterior = await stats(); await shot('exterior');
    ok('vista externa', report.draws.exterior.drawCalls > 0, report.draws.exterior);
    await page.evaluate(() => window.sceneAPI.setView('interior'));

    // ---- navegação: pontos livres e rotas até cada mesa
    const navr = await page.evaluate(() => {
      const w = window.sceneAPI._world, bad = [];
      const near = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.5;
      for (const [id, s] of Object.entries(w.seats)) {
        if (!w.nav.isFree(s.floor, s.stand[0], s.stand[1])) bad.push(`stand ocupado: ${id}`);
        const p = w.nav.findPath(s.floor, w.elevator.out, s.stand);
        if (!near(p[p.length - 1], s.stand) || p.length < 2) bad.push(`sem rota: ${id}`);
        for (let i = 1; i < p.length; i++) if (!w.nav.grids[s.floor].los(p[i - 1][0], p[i - 1][1], p[i][0], p[i][1])) { bad.push(`rota atravessa obstáculo: ${id}`); break; }
      }
      for (const p of w.pois) if (!w.nav.isFree(p.floor, p.pos[0], p.pos[1])) bad.push(`poi ocupado: ${p.type}@${p.floor} ${p.pos}`);
      for (const d of w.teamDesks) if (!w.nav.isFree(0, d.stand[0], d.stand[1])) bad.push('mesa da equipe sem acesso');
      for (const f of [0, 1, 2, 3]) for (const pt of [w.elevator.in, w.elevator.out]) if (!w.nav.isFree(f, pt[0], pt[1])) bad.push(`elevador bloqueado no andar ${f}`);
      if (!w.nav.isFree(0, w.entrance.inside[0], w.entrance.inside[1])) bad.push('entrada bloqueada');
      return { seats: Object.keys(w.seats).length, pois: w.pois.length, bad };
    });
    ok('navegação (mesas, POIs, elevador, entrada)', navr.bad.length === 0, navr);

    // ---- entrada do usuário
    const t0 = Date.now();
    await page.evaluate(() => { window.__enter = window.sceneAPI.enterUser({ id: 'u1', name: 'Você', avatar: { skin: '#C68A5E', hairColor: '#241A14', hairLength: 'medium', hairType: 'curly', top: 'blazer', topColor: '#84BD00', bottom: 'pants', bottomColor: '#2C313A' }, deskIndex: 1 }).then(() => 'ok'); });
    await wait(2500); await shot('entrada-1');
    await wait(4000); await shot('entrada-2');
    const enterRes = await page.evaluate(() => Promise.race([window.__enter, new Promise((r) => setTimeout(() => r('timeout'), 90000))]));
    await wait(1500); await shot('entrada-fim');
    ok('enterUser termina na mesa', enterRes === 'ok', { s: ((Date.now() - t0) / 1000).toFixed(1) });
    report.draws.terreoComUsuario = await stats();
    ok('térreo com usuário < 300 chamadas', report.draws.terreoComUsuario.drawCalls < BUDGET, report.draws.terreoComUsuario);
    // skipEntrance
    await page.evaluate(() => { window.__enter2 = window.sceneAPI.enterUser({ id: 'u2', name: 'Colega', avatar: { skin: '#F2C9A2', hairColor: '#7A3B2A', hairLength: 'long', hairType: 'straight', top: 'blouse', topColor: '#2F6F8A', bottom: 'skirt', bottomColor: '#2C313A' }, deskIndex: 2 }).then(() => 'ok'); });
    await wait(800); await page.evaluate(() => window.sceneAPI.skipEntrance());
    const r2 = await page.evaluate(() => Promise.race([window.__enter2, new Promise((r) => setTimeout(() => r('timeout'), 5000))]));
    ok('skipEntrance resolve na hora', r2 === 'ok');
    await page.evaluate(() => window.sceneAPI.updateUserAvatar('u2', { skin: '#95603C', hairColor: '#241A14', hairLength: 'short', hairType: 'coily', top: 'tshirt', topColor: '#D99A2B', bottom: 'pants', bottomColor: '#2C313A' }));
    await wait(1000); await shot('equipe-usuarios');

    // ---- entregas
    for (const [agent, dest, name] of [['adv_tributario', 'coord', 'entrega-coord'], ['comprador', 'diretor', 'entrega-diretor']]) {
      const t1 = Date.now();
      await page.evaluate(([a, d]) => { window.__del = window.sceneAPI.deliver(a, d).then(() => 'ok', (e) => 'erro: ' + e.message); }, [agent, dest]);
      const floors = new Set();
      let res = null, k = 0;
      while (Date.now() - t1 < 150000) {
        await wait(1200);
        floors.add(await page.evaluate(() => window.sceneAPI.getFloor()));
        if (k < 6 && (k % 2 === 0)) await shot(`${name}-${k}`);
        k++;
        res = await page.evaluate(() => Promise.race([window.__del, Promise.resolve(null)]));
        if (res) break;
      }
      await shot(`${name}-fim`);
      ok(`deliver('${agent}','${dest}')`, res === 'ok', { s: ((Date.now() - t1) / 1000).toFixed(1), andares: [...floors] });
    }
    // captura o momento do RECEBIDO na cobertura
    await page.evaluate(() => { window.sceneAPI.setFloor(3); window.sceneAPI.bubble('diretor', '📄 RECEBIDO', 'ok'); window.sceneAPI.bubble('suprimentos', 'Teste', 'warn'); });
    await wait(1200); await shot('balao-diretor');
    report.draws.coberturaFinal = await stats();

    // ---- reunião
    const t2 = Date.now();
    await page.evaluate(() => { window.__meet = window.sceneAPI.meeting('suprimentos').then(() => 'ok', (e) => 'erro: ' + e.message); });
    await wait(7000); await shot('reuniao');
    const mres = await page.evaluate(() => Promise.race([window.__meet, new Promise((r) => setTimeout(() => r('timeout'), 90000))]));
    ok('meeting(suprimentos)', mres === 'ok', { s: ((Date.now() - t2) / 1000).toFixed(1) });

    // ---- todos os andares de novo, com vida em andamento
    for (let f = 0; f < 4; f++) { await page.evaluate((n) => window.sceneAPI.setFloor(n), f); await wait(1500); const s = await stats(); ok(`andar ${f} após cenário < ${BUDGET}`, s.drawCalls < BUDGET, s.drawCalls); }

    // ---- dispose
    await page.evaluate(() => window.sceneAPI.dispose());
    await wait(500);
    const left = await page.evaluate(() => document.querySelectorAll('#app canvas').length);
    ok('dispose remove o canvas', left === 0, left);
  } catch (e) {
    ok('execução sem exceção', false, String(e && e.stack || e));
  }
  ok('sem erros de console', errors.length === 0, errors.slice(0, 10));
  fs.writeFileSync(path.join(SHOTS, 'report.json'), JSON.stringify(report, null, 2));
  console.log('\nChamadas de desenho (alta):', report.draws.alta?.map((s) => s.drawCalls).join(' / '));
  console.log('Chamadas de desenho (economica):', report.draws.economica?.map((s) => s.drawCalls).join(' / '));
  console.log('Exterior:', report.draws.exterior?.drawCalls);
  await browser.close(); srv.close();
  const failed = report.checks.filter((c) => !c.pass).length;
  console.log(failed ? `\n${failed} verificação(ões) falharam.` : '\nTudo certo.');
  process.exit(failed ? 1 : 0);
})();
