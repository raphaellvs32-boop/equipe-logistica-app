// Testes dos Personagens (Playwright + Chromium headless).
// Uso: node tests/characters/run.cjs [--only gallery|life|unit]
// O three é servido de um pacote npm local (THREE_PKG, padrão /tmp/three-pkg/package) nas rotas
// /vendor/three/three.module.js e /vendor/three/addons/* — se vendor/three existir no repositório, ele é usado.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..', '..');
const THREE_PKG = process.env.THREE_PKG || '/tmp/three-pkg/package';
const SHOTS = path.join(__dirname, 'shots');
const only = (() => { const i = process.argv.indexOf('--only'); return i > 0 ? process.argv[i + 1] : null; })();
fs.mkdirSync(SHOTS, { recursive: true });

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png' };
function resolveFile(urlPath) {
  const p = decodeURIComponent(urlPath.split('?')[0]);
  const local = path.join(ROOT, p);
  if (!local.startsWith(ROOT)) return null;
  if (fs.existsSync(local) && fs.statSync(local).isFile()) return local;
  if (p === '/vendor/three/three.module.js') return path.join(THREE_PKG, 'build', 'three.module.js');
  if (p.startsWith('/vendor/three/addons/')) return path.join(THREE_PKG, 'examples', 'jsm', p.slice('/vendor/three/addons/'.length));
  return null;
}
function startServer() {
  const srv = http.createServer((req, res) => {
    const f = resolveFile(req.url);
    if (!f || !fs.existsSync(f)) { res.writeHead(404); res.end('404'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(f).pipe(res);
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv)));
}

const results = [];
function check(name, ok, info = '') {
  results.push({ name, ok: !!ok, info });
  console.log(`${ok ? 'OK  ' : 'FALHA'} ${name}${info ? ' — ' + info : ''}`);
}

async function openPage(browser, url, errors) {
  const page = await browser.newPage({ viewport: { width: 1700, height: 1000 } });
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(url);
  return page;
}

async function testGallery(browser, base) {
  const errors = [];
  const page = await openPage(browser, base + '/tests/characters/gallery.html', errors);
  await page.waitForFunction(() => window.__gallery && window.__gallery.ready, null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  const g = await page.evaluate(() => window.__gallery);
  const highs = g.counts.filter((c) => c.lod === 'high');
  const lows = g.counts.filter((c) => c.lod === 'low');
  check('galeria: personagens criados', g.counts.length > 100, `${g.counts.length}`);
  check('galeria: malhas lod alto ≤ 25', highs.every((c) => c.meshes <= 25), `máx ${g.max.high}`);
  check('galeria: malhas lod baixo ≤ 8', lows.every((c) => c.meshes <= 8), `máx ${g.max.low}`);
  await page.evaluate(() => window.__gallery.freeze(true));
  await page.waitForTimeout(200);
  const secs = await page.$$('.sec');
  for (let i = 0; i < secs.length; i++) await secs[i].screenshot({ path: path.join(SHOTS, `gallery-${i + 1}.png`) });
  check('galeria: sem erros de console', errors.length === 0, errors.slice(0, 3).join(' | '));
  await page.close();
  return g;
}

async function testUnit(browser, base) {
  const errors = [];
  const page = await openPage(browser, base + '/tests/characters/gallery.html?freeze', errors);
  await page.waitForFunction(() => window.__gallery && window.__gallery.ready, null, { timeout: 60000 });
  const r = await page.evaluate(async () => {
    const m = await import('/js/scene/characters.js');
    const { normalizeAvatar, AVATAR_DEFAULT, AVATAR_OPTIONS, createCharacter, createPreview } = m;
    const out = {};
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    out.nullIn = same(normalizeAvatar(null), AVATAR_DEFAULT);
    out.stringIn = same(normalizeAvatar('x'), AVATAR_DEFAULT);
    out.arrayIn = same(normalizeAvatar([1, 2]), AVATAR_DEFAULT);
    const bad = normalizeAvatar({ skin: 'red', hairColor: '#12345', topColor: '#abcdef', hairLength: 'giant', hairType: 'ponytail', top: 'cape', bottom: 'skirt', beard: 'yes', glasses: 1, headset: true, evil: '<script>' });
    out.bad = bad;
    out.badOk = bad.skin === AVATAR_DEFAULT.skin && bad.hairColor === AVATAR_DEFAULT.hairColor && bad.topColor === '#ABCDEF' &&
      bad.hairLength === AVATAR_DEFAULT.hairLength && bad.hairType === 'ponytail' && bad.top === AVATAR_DEFAULT.top && bad.bottom === 'skirt' &&
      bad.beard === false && bad.glasses === false && bad.headset === true && !('evil' in bad);
    out.keys = Object.keys(normalizeAvatar({})).sort().join(',') === Object.keys(AVATAR_DEFAULT).sort().join(',');
    out.options = AVATAR_OPTIONS.skin.length === 8 && AVATAR_OPTIONS.hairColor.length === 8 && AVATAR_OPTIONS.topColor.length === 10 && AVATAR_OPTIONS.bottomColor.length === 6;
    // setAvatar mantém o root; dispose remove
    const ch = createCharacter({ top: 'dress' }, { pose: 'standing' });
    const root = ch.root; const n1 = ch.meshCount();
    ch.setAvatar({ top: 'blazer', bottom: 'skirt', beard: true, glasses: true, headset: true, hairType: 'coily', hairLength: 'long' });
    out.sameRoot = ch.root === root; out.n2 = ch.meshCount(); out.n1 = n1;
    ch.setPose('seated'); for (let i = 0; i < 60; i++) ch.update(1 / 30);
    out.seatedHip = +ch.bones.hips.position.y.toFixed(3);
    for (const a of ['idle', 'typing', 'talking', 'phone', 'drinking', 'walking', 'nonsense']) { ch.setActivity(a); for (let i = 0; i < 10; i++) ch.update(1 / 30); }
    out.activityFallback = ch.activity === 'idle';
    ch.dispose(); out.disposed = ch.meshCount() === 0;
    // prévia
    const div = document.createElement('div'); div.style.cssText = 'width:240px;height:320px;position:fixed;right:0;top:0'; document.body.appendChild(div);
    const pv = createPreview(div, { top: 'blouse', hairType: 'curly', hairLength: 'long' });
    await new Promise((r) => setTimeout(r, 300));
    pv.update({ top: 'shirt_tie', hairType: 'bun' });
    out.previewCanvas = !!div.querySelector('canvas');
    out.previewAvatar = pv.character.avatar.top === 'shirt_tie';
    div.id = 'pv'; window.__pv = pv;
    return out;
  });
  await page.waitForTimeout(600);
  await (await page.$('#pv')).screenshot({ path: path.join(SHOTS, 'preview.png') });
  r.previewGone = await page.evaluate(() => { window.__pv.dispose(); return !document.querySelector('#pv canvas'); });
  check('normalizeAvatar: null/string/array → padrão', r.nullIn && r.stringIn && r.arrayIn);
  check('normalizeAvatar: descarta inválidos e mantém válidos', r.badOk, JSON.stringify(r.bad));
  check('normalizeAvatar: só chaves do esquema', r.keys);
  check('AVATAR_OPTIONS: 8 peles, 8 cabelos, 10 roupas, 6 calças/saias', r.options);
  check('setAvatar mantém o root', r.sameRoot, `malhas ${r.n1} → ${r.n2}`);
  check('sentado: quadril a 0,55 m (assento 0,47)', Math.abs(r.seatedHip - 0.55) < 0.01, `${r.seatedHip}`);
  check('atividade inválida → idle', r.activityFallback);
  check('dispose remove as malhas', r.disposed);
  check('createPreview: cria, atualiza e descarta o canvas', r.previewCanvas && r.previewAvatar && r.previewGone);
  check('unit: sem erros de console', errors.length === 0, errors.slice(0, 3).join(' | '));
  await page.close();
}

async function testLife(browser, base) {
  const errors = [];
  const page = await openPage(browser, base + '/tests/characters/life-demo.html?test', errors);
  await page.waitForFunction(() => window.__demo && window.__demo.ready, null, { timeout: 60000 });
  // simulação acelerada: 600 s de jogo, checando regras a cada passo
  const sim = await page.evaluate(() => window.__demo.simulate(600, 0.05));
  check('vida: NPCs saíram da mesa', sim.outings >= 8, `${sim.outings} saídas`);
  check('vida: no máximo 30% em pé por andar', sim.maxStandingRatio <= 0.3 + 1e-9, `máx ${(sim.maxStandingRatio * 100).toFixed(0)}%`);
  check('vida: nunca dois NPCs no mesmo ponto', sim.slotConflicts === 0, `${sim.slotConflicts} conflitos`);
  check('vida: caminhou só por findPath', sim.offPath === 0, `${sim.offPath} desvios`);
  check('vida: ninguém atravessou mesas', sim.insideObstacle === 0, `${sim.insideObstacle} quadros dentro de obstáculo`);
  await page.screenshot({ path: path.join(SHOTS, 'life-1.png') });
  // claim / release
  const cr = await page.evaluate(() => window.__demo.claimRelease('n3'));
  check('claim: resolve com personagem em pé', cr.claimedPose === 'standing' && cr.sameCharacter, JSON.stringify(cr));
  check('claim: isBusy verdadeiro e rotina parada', cr.busyAfterClaim && cr.stillWhileClaimed);
  check('claim: chamador move o personagem livremente', cr.callerMoved);
  check('release: volta sentado à mesa e retoma', cr.backSeated && !cr.busyAfterReturn, `dist ${cr.homeDist}`);
  check('claim durante caminhada resolve', cr.walkingClaimOk);
  check('setDensity(0): ninguém sai', cr.densityZeroOk);
  check('stop(): para a rotina', cr.stopOk);
  await page.evaluate(() => window.__demo.restart());
  await page.waitForTimeout(2500);
  await page.screenshot({ path: path.join(SHOTS, 'life-2.png') });
  check('vida: sem erros de console', errors.length === 0, errors.slice(0, 3).join(' | '));
  await page.close();
}

(async () => {
  const srv = await startServer();
  const base = `http://127.0.0.1:${srv.address().port}`;
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  try {
    if (!only || only === 'gallery') await testGallery(browser, base);
    if (!only || only === 'unit') await testUnit(browser, base);
    if (!only || only === 'life') await testLife(browser, base);
  } catch (e) {
    check('execução sem exceção', false, String(e && e.stack || e));
  } finally {
    await browser.close();
    srv.close();
  }
  const fails = results.filter((r) => !r.ok);
  console.log(`\n${results.length - fails.length}/${results.length} verificações OK`);
  process.exit(fails.length ? 1 : 0);
})();
