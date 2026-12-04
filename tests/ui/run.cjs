#!/usr/bin/env node
// Testes de interface (Playwright). Uso: node tests/ui/run.cjs [filtro]
// Sobe um servidor http local servindo o repositório, simula o backend (§8) via page.route
// e, se js/scene/engine.js ainda não existir, serve um stub que registra as chamadas da SceneAPI.
const http = require('http');
const fs = require('fs');
const path = require('path');
let chromium;
try { ({ chromium } = require('playwright')); }
catch { ({ chromium } = require(require('child_process').execSync('npm root -g').toString().trim() + '/playwright')); }
const { MockBackend } = require('./mock-backend.cjs');

const ROOT = path.resolve(__dirname, '../..');
const SHOTS = path.join(__dirname, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
const FILTER = process.argv[2] || '';

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.glb': 'model/gltf-binary' };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let f = path.join(ROOT, u);
  if (!f.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(f).pipe(res);
});

const HAS_ENGINE = fs.existsSync(path.join(ROOT, 'js/scene/engine.js'));
// módulos de outros donos que podem ainda não existir nesta branch: o 404 deles é esperado
const OPTIONAL = ['js/scene/engine.js', 'js/scene/pixel/engine.js', 'js/scene/characters.js', 'js/markdown.js', 'js/export/index.js', 'vendor/three/', 'vendor/export/'];

let ORIGIN;
const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function assert(cond, msg) { if (!cond) throw new Error('Falhou: ' + msg); }

async function setup(browser, { width = 1366, height = 820, mode = 'stub', mock = new MockBackend(), storage } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, locale: 'pt-BR', timezoneId: 'America/Sao_Paulo', acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  const allowed401 = { n: 0 };
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const t = m.text();
    const loc = (m.location() && m.location().url) || '';
    if (/status of 401/.test(t) && allowed401.n > 0) return;                 // 401 provocado pelo teste
    // respostas de erro provocadas de propósito pelo teste (o navegador registra todo 4xx de rede como erro)
    if (/status of 409/.test(t) && /\/(validate|approve)$/.test(loc)) return;  // 409 self_approval
    if (/status of 400/.test(t) && /\/api\/requests$/.test(loc)) return;      // 400 search_off
    if (/status of 404/.test(t) && OPTIONAL.some((o) => loc.includes(o))) return; // módulo de outro dono ainda ausente
    if (mode === 'no3d' && /engine\.js|scene\/pixel\/|characters\.js|vendor\/three/.test(loc)) return;
    errors.push(t + (loc ? ' @ ' + loc : ''));
  });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await page.route('**/mockapi/**', (route) => mock.handle(route));
  await page.route('**/api/weather', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ name: 'Ipatinga', ok: true, tempC: 24, code: 95, isDay: true, cond: 'tempestade', label: 'Tempestade' }) }));
  if (mode === 'no3d') {
    // sem cena de verdade: nem motor pixel, nem 3D, nem personagens, nem three.js
    for (const pat of ['**/js/scene/engine.js', '**/js/scene/pixel/**', '**/js/scene/characters.js', '**/vendor/three/**']) await page.route(pat, (r) => r.fulfill({ status: 404, body: 'sem cena' }));
  } else if (!HAS_ENGINE || mode === 'stub') {
    // os dois motores (pixel art, padrão, e 3D beta) viram o stub que registra as chamadas
    for (const pat of ['**/js/scene/engine.js', '**/js/scene/pixel/engine.js']) await page.route(pat, (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: fs.readFileSync(path.join(__dirname, 'stub-engine.js'), 'utf8') }));
  }
  await page.addInitScript(({ base, storage }) => {
    if (!sessionStorage.getItem('__init')) {
      sessionStorage.setItem('__init', '1');
      localStorage.setItem('predio_backend', base);
      for (const [k, v] of Object.entries(storage || {})) localStorage.setItem(k, v);
    }
  }, { base: ORIGIN + '/mockapi', storage });
  return { ctx, page, errors, mock, allowed401 };
}

async function gotoApp(page) { await page.goto(ORIGIN + '/index.html'); }
async function login(page, email, pass, remember = false) {
  await page.waitForSelector('#loginForm');
  await page.fill('#lEmail', email);
  await page.fill('#lPass', pass);
  if (remember) await page.check('#lRemember'); else await page.uncheck('#lRemember');
  await page.click('#lBtn');
}
const calls = (page, name) => page.evaluate((n) => (window.__sceneCalls || []).filter((c) => !n || c.name === n), name);
async function noHScroll(page, label) {
  const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, bw: document.body.scrollWidth }));
  assert(r.sw <= r.cw && r.bw <= r.cw, `${label}: sem rolagem horizontal (scrollWidth ${r.sw}/${r.bw} > ${r.cw})`);
}
async function shot(page, name) { await page.waitForTimeout(350); await page.screenshot({ path: path.join(SHOTS, name + '.png') }); }
async function enterAsBruno(page, remember = false) {
  await gotoApp(page);
  await login(page, 'bruno@equipe.com', 'senha-bruno', remember);
  await page.waitForSelector('body.in');
  await page.waitForSelector('#guide');
}
async function openTab(page, id) { await page.click('#tab-' + id); }
async function waitChip(page, id, text, timeout = 20000) {
  await page.waitForFunction(({ id, text }) => {
    const li = document.querySelector(`#reqList li[data-id="${id}"]`);
    return li && li.textContent.includes(text);
  }, { id, text }, { timeout });
}

// ============================================================================ testes
const T = [];
const test = (name, fn) => T.push({ name, fn });

test('login errado mostra erro; certo + primeiro acesso abre editor e salva avatar', async (b) => {
  const s = await setup(b);
  const { page, mock } = s;
  await gotoApp(page);
  await page.waitForSelector('#loginForm');
  assert(await page.getAttribute('#lEmail', 'autocomplete') === 'username', 'autocomplete do e-mail');
  assert(await page.getAttribute('#lPass', 'autocomplete') === 'current-password', 'autocomplete da senha');
  assert(await page.locator('.srv').evaluate((d) => !d.open), 'campo do servidor recolhido quando há URL');
  assert(await page.isVisible('text=Não marque em computador compartilhado'), 'nota do "manter conectado"');
  await shot(page, '01-login');
  s.allowed401.n++;
  await login(page, 'ana@equipe.com', 'errada');
  await page.waitForSelector('.login-msg.m-crit');
  assert((await page.textContent('#loginMsg')).includes('incorretos'), 'mensagem de senha errada');
  await shot(page, '02-login-erro');
  await login(page, 'ana@equipe.com', 'senha-ana', false);
  await page.waitForSelector('.avatar-dlg');
  assert(await page.isVisible('text=Crie seu personagem'), 'editor no primeiro acesso');
  for (const t of ['Pele', 'Cabelo', 'Roupa', 'Acessórios', 'Raspado', 'Rabo de cavalo', 'Social com gravata', 'Vestido', 'Saia', 'Headset']) {
    assert(await page.locator('.avatar-dlg').getByText(t, { exact: true }).count() > 0, 'rótulo ' + t);
  }
  assert(!(await page.locator('.avatar-dlg').textContent()).match(/masculino|feminino/i), 'sem conjunto masculino/feminino');
  await page.click('#avRandom');
  await page.locator('.avatar-dlg .seg', { hasText: 'Longo' }).click();
  await page.locator('.avatar-dlg .seg', { hasText: 'Vestido' }).click();
  assert(await page.locator('.avatar-dlg .seg', { hasText: 'Saia' }).isDisabled(), 'calça/saia desativada com vestido');
  await page.locator('.avatar-dlg .seg', { hasText: 'Blazer' }).click();
  await page.locator('.avatar-dlg .seg', { hasText: 'Saia' }).click();
  await page.check('#av-glasses');
  await page.locator('[aria-label="Tom de pele #95603C"], .swatch').first().click();
  await page.waitForTimeout(150);
  await shot(page, '03-editor-avatar');
  await page.click('#avSave');
  await page.waitForSelector('body.in');
  const put = mock.log.find((l) => l.method === 'PUT' && l.path === '/api/me/avatar');
  assert(put && put.body.avatar.hairLength === 'long' && put.body.avatar.top === 'blazer' && put.body.avatar.bottom === 'skirt' && put.body.avatar.glasses === true, 'PUT /api/me/avatar com o avatar escolhido');
  // manter conectado desmarcado → sessionStorage
  const st = await page.evaluate(() => ({ ls: localStorage.getItem('predio_token'), ss: sessionStorage.getItem('predio_token') }));
  assert(!st.ls && st.ss, 'token em sessionStorage quando "manter conectado" desmarcado');
  // entrada: enterUser + botão Pular
  await page.waitForSelector('#entrance:not([hidden])');
  await shot(page, '04-entrada');
  await page.click('#skipEntrance');
  const eu = await calls(page, 'enterUser');
  assert(eu.length === 1 && eu[0].args[0].id === 'ana@equipe.com' && eu[0].args[0].deskIndex === 0 && eu[0].args[0].avatar.glasses === true, 'enterUser com id, avatar e deskIndex');
  assert((await calls(page, 'skipEntrance')).length === 1, 'skipEntrance chamado');
  await page.waitForSelector('#entrance', { state: 'hidden' });
  return s;
});

test('manter conectado usa localStorage e sobrevive a recarregar; deskIndex estável', async (b) => {
  const s = await setup(b, { storage: { predio_desks: JSON.stringify(['ana@equipe.com']) } });
  const { page } = s;
  await enterAsBruno(page, true);
  const st = await page.evaluate(() => ({ ls: localStorage.getItem('predio_token'), ss: sessionStorage.getItem('predio_token') }));
  assert(st.ls && !st.ss, 'token em localStorage com "manter conectado"');
  assert(!(await page.$('.avatar-dlg')), 'sem editor quando já tem avatar');
  await page.waitForTimeout(300);
  assert((await calls(page, 'enterUser'))[0].args[0].deskIndex === 1, 'segunda pessoa → mesa 1');
  await page.reload();
  await page.waitForSelector('body.in');
  assert(await page.textContent('#userName') === 'Bruno Lima', 'sessão restaurada após recarregar');
  assert((await calls(page, 'enterUser'))[0].args[0].deskIndex === 1, 'mesa estável após recarregar');
  await shot(page, '05-principal-desktop');
  return s;
});

test('equipe (usuários): dono cadastra e remove; usuário comum não vê a seção', async (b) => {
  const s = await setup(b);
  const { page } = s;
  // Bruno é usuário comum: sem seção de equipe
  await enterAsBruno(page);
  await page.click('#gearBtn');
  await page.waitForSelector('.settings-dlg');
  assert(await page.locator('.settings-dlg legend', { hasText: 'Equipe (usuários)' }).count() === 0, 'usuário comum não vê Equipe');
  await page.click('.settings-dlg .icon-btn');
  await page.click('#gearBtn'); await page.click('#setLogout'); await page.waitForSelector('#loginForm');
  // Ana é administradora (dona): vê e usa a seção
  await login(page, 'ana@equipe.com', 'senha-ana');
  await page.waitForSelector('.avatar-dlg');       // Ana entra pela 1ª vez: cria o avatar
  await page.click('#avRandom'); await page.click('#avSave');
  await page.waitForSelector('body.in');
  await page.click('#gearBtn');
  await page.waitForSelector('.settings-dlg .team-list');
  await page.waitForFunction(() => document.querySelectorAll('.settings-dlg .tm-row').length >= 3);
  await shot(page, '60-equipe-usuarios');
  // cadastra um novo usuário
  await page.fill('#tuEmail', 'diego@equipe.com');
  await page.fill('#tuName', 'Diego');
  await page.fill('#tuPass', 'senha-do-diego');
  await page.locator('.team-form .btn', { hasText: 'Adicionar' }).click();
  await page.waitForFunction(() => [...document.querySelectorAll('.settings-dlg .tm-info small')].some((e) => e.textContent === 'diego@equipe.com'));
  // senha curta é barrada
  await page.fill('#tuEmail', 'curto@equipe.com'); await page.fill('#tuPass', '123');
  await page.locator('.team-form .btn', { hasText: 'Adicionar' }).click();
  assert(await page.locator('.team-msg.crit').count() > 0, 'senha curta barrada');
  // remove o Diego
  const diego = page.locator('.tm-row', { hasText: 'diego@equipe.com' });
  await diego.locator('.btn', { hasText: 'Remover' }).click();
  await page.waitForFunction(() => ![...document.querySelectorAll('.settings-dlg .tm-info small')].some((e) => e.textContent === 'diego@equipe.com'));
  // a própria dona não tem botão remover
  const anaRow = page.locator('.tm-row', { hasText: 'ana@equipe.com' });
  assert(await anaRow.locator('.btn', { hasText: 'Remover' }).count() === 0, 'dona não pode se remover');
});

test('configurações: editar avatar, qualidade, pular entrada e sair', async (b) => {
  const s = await setup(b);
  const { page, mock } = s;
  await enterAsBruno(page);
  await page.click('#skipEntrance');
  await page.click('#gearBtn');
  await page.waitForSelector('.settings-dlg');
  await shot(page, '06-configuracoes');
  await page.check('#q-economica');
  assert((await calls(page, 'setQuality')).some((c) => c.args[0] === 'economica'), 'setQuality("economica")');
  await page.check('#prefSkip');
  assert(await page.evaluate(() => localStorage.getItem('predio_skip_entrance')) === '1', 'preferência de pular entrada salva');
  await page.click('#setAvatar');
  await page.waitForSelector('.avatar-dlg');
  assert(await page.isVisible('text=Editar personagem'), 'editor em modo edição');
  await page.locator('.avatar-dlg .seg', { hasText: 'Coque' }).click();
  await page.uncheck('#av-beard');
  await page.click('#avSave');
  await page.waitForSelector('.avatar-dlg', { state: 'detached' });
  const put = mock.log.filter((l) => l.method === 'PUT').pop();
  assert(put.body.avatar.hairType === 'bun' && put.body.avatar.beard === false, 'avatar editado enviado');
  const up = await calls(page, 'updateUserAvatar');
  assert(up.length === 1 && up[0].args[0] === 'bruno@equipe.com' && up[0].args[1].hairType === 'bun', 'updateUserAvatar chamado');
  // pular entrada: no próximo login não mostra o botão
  await page.click('#gearBtn');
  await page.click('#setLogout');
  await page.waitForSelector('#loginForm');
  assert(await page.evaluate(() => !localStorage.getItem('predio_token') && !sessionStorage.getItem('predio_token')), 'sair limpa o token');
  await login(page, 'bruno@equipe.com', 'senha-bruno');
  await page.waitForSelector('body.in');
  await page.waitForTimeout(400);
  assert(await page.locator('#entrance').isHidden(), 'entrada pulada pela preferência');
  assert((await calls(page, 'skipEntrance')).length >= 2, 'skipEntrance automático');
  return s;
});

test('pedido assíncrono: Gerando… → Aguardando Jurídico, deliver; validar e aval com autoaprovação', async (b) => {
  const s = await setup(b, { mock: new MockBackend({ genMs: 2500 }) });
  const { page, mock } = s;
  await gotoApp(page);
  await login(page, 'carla@equipe.com', 'senha-carla');
  await page.waitForSelector('body.in');
  await page.click('#skipEntrance');
  await openTab(page, 'solicitar');
  await page.selectOption('#reqAgent', 'adv_contratual');
  assert((await calls(page, 'setFloor')).some((c) => c.args[0] === 1), 'setFloor(1) ao escolher advogado');
  assert(await page.inputValue('#reqDoc') === 'parecer', 'tipo de documento sugerido: parecer');
  await page.selectOption('#reqOut', 'pdf');
  await page.fill('#reqDesc', 'Parecer sobre cláusula de reajuste do contrato de transporte');
  await page.setInputFiles('#reqFiles', [{ name: 'base.csv', mimeType: 'text/csv', buffer: Buffer.from('a;b\n1;2\n') }, { name: 'notas.md', mimeType: 'text/markdown', buffer: Buffer.from('# Notas') }]);
  assert(await page.locator('.files li').count() === 2, 'dois anexos listados');
  await shot(page, '07-solicitar');
  await page.click('#reqSend');
  await page.waitForSelector('#panel-pedidos:not([hidden])');
  const post = mock.log.find((l) => l.method === 'POST' && l.path === '/api/requests');
  assert(post.body.kind === 'documento' && post.body.output === 'pdf' && post.body.attachments.length === 2 && post.body.attachments[0].mediaType === 'text/csv' && Buffer.from(post.body.attachments[0].data, 'base64').toString() === 'a;b\n1;2\n', 'POST /api/requests com anexos base64');
  const id = mock.docs[mock.docs.length - 1].id;
  await waitChip(page, id, 'Gerando…', 3000);
  await shot(page, '08-pedido-gerando');
  await waitChip(page, id, 'Aguardando Jurídico', 15000);
  await page.waitForFunction(() => (window.__sceneCalls || []).some((c) => c.name === 'deliver'));
  const dl = await calls(page, 'deliver');
  assert(dl[0].args[0] === 'adv_contratual' && dl[0].args[1] === 'coord', 'deliver(agente, "coord")');
  assert(mock.log.some((l) => l.method === 'GET' && l.path === '/api/docs/' + id), 'consulta GET /api/docs/:id durante a geração');
  await page.waitForSelector('.toast.t-ok >> text=ficou pronto');
  assert(await page.locator('#guide .floor[data-floor="1"] .count').textContent() !== '', 'contador de pendências no 1º andar');
  // abrir e validar (autoaprovação)
  await page.click(`#reqList li[data-id="${id}"] .doc-open`);
  await page.waitForSelector('#actValidate');
  await page.click('#actValidate');
  await page.waitForSelector('.inline-confirm');
  assert((await page.textContent('.inline-confirm')).includes('Você gerou este documento'), 'confirmação inline de autoaprovação');
  await shot(page, '09-autoaprovacao');
  await page.click('#selfYes');
  await page.waitForSelector('#actApprove');
  const v = mock.log.filter((l) => l.path.endsWith('/validate'));
  assert(v.length === 2 && !v[0].body.confirmSelf && v[1].body.confirmSelf === true, 'reenvio com confirmSelf:true');
  assert((await calls(page, 'bubble')).some((c) => c.args[0] === 'coord_juridico' && c.args[2] === 'ok'), 'bubble no coordenador');
  assert((await calls(page, 'deliver')).some((c) => c.args[0] === 'coord_juridico' && c.args[1] === 'diretor'), 'deliver coord_juridico → diretor');
  await page.click('#actApprove');
  await page.click('#selfYes');
  await page.waitForSelector('#dlBtn');
  assert((await calls(page, 'bubble')).some((c) => c.args[0] === 'diretor' && c.args[1] === '✓ APROVADO' && c.args[2] === 'ok'), 'bubble do diretor ✓ APROVADO');
  assert((await page.textContent('.v-hist')).includes('(autoaprovado)'), 'histórico marca (autoaprovado)');
  assert(await page.inputValue('#dlFmt') === 'pdf', 'formato do pedido pré-selecionado');
  const body = await page.textContent('.v-body');
  assert(/APROVADO/.test(body) && !/RASCUNHO/.test(body), 'texto final com status APROVADO');
  await shot(page, '10-aprovado');
  // baixar: com ou sem módulo de exportação, nunca quebra
  await page.selectOption('#dlFmt', 'html');
  const dlP = page.waitForEvent('download', { timeout: 4000 }).catch(() => null);
  await page.click('#dlBtn');
  const download = await dlP;
  const hasExport = fs.existsSync(path.join(ROOT, 'js/export/index.js'));
  if (!hasExport) await page.waitForSelector('.toast >> text=exportação');
  else assert(download, 'download disparado pela exportação');
  return s;
});

test('devolver exige observação inline; bubble crítico', async (b) => {
  const s = await setup(b);
  const { page, mock } = s;
  await enterAsBruno(page);
  await page.click('#skipEntrance');
  await openTab(page, 'pedidos');
  await page.click('#reqList li[data-id="seed-061"] .doc-open');   // pendente_diretor, criado pela Carla
  await page.waitForSelector('#actReturn');
  await page.click('#actReturn');
  await page.click('#retSend');
  assert((await page.textContent('#retErr')).includes('obrigatória'), 'observação obrigatória');
  assert(!mock.log.some((l) => l.path.endsWith('/return')), 'não envia sem observação');
  await page.fill('#retNote', 'Faltou a tabela de custos por fornecedor.');
  await shot(page, '11-devolver');
  await page.click('#retSend');
  await page.waitForSelector('.v-meta >> text=Devolvido');
  const r = mock.log.find((l) => l.path.endsWith('/return'));
  assert(r.body.note === 'Faltou a tabela de custos por fornecedor.', 'nota enviada');
  assert((await calls(page, 'bubble')).some((c) => c.args[0] === 'diretor' && c.args[2] === 'crit'), 'bubble crit');
  assert((await page.textContent('.v-hist')).includes('Faltou a tabela'), 'nota no histórico');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.viewer-dlg', { state: 'detached' });
  return s;
});

test('erro na geração mostra mensagem e "Tentar de novo"; pesquisa sem busca na web → aviso', async (b) => {
  const s = await setup(b, { mock: new MockBackend({ genMs: 1500 }) });
  const { page, mock } = s;
  await enterAsBruno(page);
  await page.click('#skipEntrance');
  await openTab(page, 'solicitar');
  await page.selectOption('#reqAgent', 'mrp');
  await page.click('label[for=kindWeb]');
  await page.fill('#reqDesc', 'SEMBUSCA preços de aço');
  await page.click('#reqSend');
  await page.waitForSelector('#reqErr:not(:empty)');
  assert((await page.textContent('#reqErr')).includes('pesquisa na web'), 'mensagem search_off');
  await page.click('label[for=kindDoc]');
  await page.fill('#reqDesc', 'FALHA proposital para testar');
  await page.click('#reqSend');
  const id = mock.docs[mock.docs.length - 1].id;
  await waitChip(page, id, 'Erro na geração', 12000);
  await page.waitForSelector(`#reqList li[data-id="${id}"] .doc-err >> text=não respondeu`);
  await page.waitForSelector('.toast.t-crit');
  await shot(page, '12-erro');
  await page.click(`#reqList li[data-id="${id}"] .doc-err button`);
  await waitChip(page, id, 'Gerando…', 3000);
  await waitChip(page, id, 'Aguardando Diretor', 12000);
  assert(mock.log.some((l) => l.path === `/api/docs/${id}/retry`), 'POST /retry');
  // xlsx sem SheetJS → recusa com mensagem (ou converte se a biblioteca existir)
  await openTab(page, 'solicitar');
  await page.setInputFiles('#reqFiles', [{ name: 'plan.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from('PK') }]);
  await page.fill('#reqDesc', 'Com planilha');
  await page.click('#reqSend');
  await page.waitForSelector('#reqErr:not(:empty)');
  return s;
});

test('pesquisa por texto/status e paginação com cursor', async (b) => {
  const s = await setup(b);
  const { page, mock } = s;
  await enterAsBruno(page);
  await page.click('#skipEntrance');
  await openTab(page, 'pedidos');
  await page.waitForSelector('#reqList li.doc-item');
  assert(await page.locator('#reqList li.doc-item').count() === 50, '50 na primeira página');
  assert(await page.isVisible('#loadMore'), 'botão Carregar mais');
  await page.click('#loadMore');
  await page.waitForFunction(() => document.querySelectorAll('#reqList li.doc-item').length === 63);
  assert(await page.locator('#loadMore').isHidden(), 'sem mais páginas');
  assert(mock.log.some((l) => l.path === '/api/docs?cursor=50'), 'cursor enviado');
  await openTab(page, 'pesquisar');
  await page.fill('#searchQ', 'logistica');
  const n1 = await page.locator('#searchList li.doc-item').count();
  assert(n1 > 0 && n1 < 63, 'busca por agente filtra');
  await page.fill('#searchQ', 'ana');
  assert((await page.locator('#searchList li.doc-item').count()) === 1, 'busca por título/autor');
  await page.fill('#searchQ', '');
  await page.selectOption('#searchSt', 'aprovado');
  const n2 = await page.locator('#searchList li.doc-item').count();
  const chips = await page.locator('#searchList .chip').allTextContents();
  assert(n2 > 0 && chips.every((c) => c.includes('Aprovado')), 'filtro de status');
  await shot(page, '13-pesquisar');
  // fontes: só http(s) viram link
  await page.fill('#searchQ', 'Plano de compras');
  await page.selectOption('#searchSt', '');
  await page.click('#searchList .doc-open');
  await page.waitForSelector('.v-sources');
  assert(await page.locator('.v-sources a').count() === 1, 'link javascript: não vira link');
  assert(await page.isVisible('.note.n-warn'), 'aviso de corte');
  await shot(page, '14-visualizador');
  return s;
});

test('andares, vista externa e guia recolhível', async (b) => {
  const s = await setup(b);
  const { page } = s;
  await enterAsBruno(page);
  await page.click('#skipEntrance');
  await page.click('#guide .floor[data-floor="3"]');
  assert((await calls(page, 'setFloor')).some((c) => c.args[0] === 3), 'setFloor(3)');
  assert(await page.getAttribute('#guide .floor[data-floor="3"]', 'aria-current') === 'true', 'andar atual marcado');
  await page.click('#viewExt');
  assert((await calls(page, 'setView')).some((c) => c.args[0] === 'exterior'), 'setView("exterior")');
  assert(await page.getAttribute('#viewExt', 'aria-pressed') === 'true', 'vista externa pressionada');
  await page.click('#guideClose');
  await page.waitForSelector('#guideOpen', { state: 'visible' });
  await shot(page, '15-guia-recolhida');
  await page.click('#guideOpen');
  await page.waitForSelector('#guideClose', { state: 'visible' });
  return s;
});

test('celular 390 px: sem rolagem horizontal; guia como gaveta; diálogos em tela cheia', async (b) => {
  const s = await setup(b, { width: 390, height: 844 });
  const { page } = s;
  await gotoApp(page);
  await page.waitForSelector('#loginForm');
  await noHScroll(page, 'login');
  await shot(page, '20-celular-login');
  await login(page, 'ana@equipe.com', 'senha-ana');
  await page.waitForSelector('.avatar-dlg');
  await noHScroll(page, 'editor');
  await shot(page, '21-celular-editor');
  await page.click('#avSave');
  await page.waitForSelector('body.in');
  await page.click('#skipEntrance');
  assert(await page.isVisible('#guideOpen'), 'botão da guia no celular');
  await noHScroll(page, 'principal');
  await shot(page, '22-celular-principal');
  await page.click('#guideOpen');
  await page.waitForTimeout(300);
  await noHScroll(page, 'guia aberta');
  await shot(page, '23-celular-guia');
  await openTab(page, 'pedidos');
  await page.waitForSelector('#reqList li.doc-item');
  await shot(page, '24-celular-pedidos');
  await page.click('#reqList li[data-id="ana-dir"] .doc-open');
  await page.waitForSelector('#actApprove');
  await noHScroll(page, 'visualizador');
  await shot(page, '25-celular-visualizador');
  await page.click('#vClose');
  await page.click('#gearBtn');
  await page.waitForSelector('.settings-dlg');
  await noHScroll(page, 'configurações');
  await shot(page, '26-celular-config');
  return s;
});

test('aba Equipe: lista do andar, seleção, Solicitar trabalho; seletor de visual', async (b) => {
  const s = await setup(b);
  const { page } = s;
  await enterAsBruno(page);
  await page.click('#skipEntrance');
  await openTab(page, 'equipe');
  await page.waitForSelector('#teamList .member-row');
  assert((await page.textContent('#teamTitle')).includes('Térreo'), 'título com o andar visível');
  assert(await page.locator('#teamList .member-row').count() === 6, 'térreo: 6 especialistas');
  const chips = await page.locator('#teamList .tm-chip').allTextContents();
  assert(chips.length === 6 && chips.every((c) => ['Trabalhando', 'No café', 'Em conversa', 'Andando'].includes(c)), 'status em chip com rótulo: ' + chips);
  assert(await page.locator('#teamList .member-face.face-svg svg').count() === 6, 'avatares em vetor na lista da equipe');
  await page.click('#guide .floor[data-floor="2"]');
  await page.waitForFunction(() => document.querySelectorAll('#teamList .member-row').length === 9);
  assert((await page.textContent('#teamTitle')).includes('2º andar'), 'lista acompanha o andar visível');
  await page.click('#teamList .member[data-id="dados"]');
  assert((await calls(page, 'select')).some((c) => c.args[0] === 'dados'), 'scene.select("dados")');
  assert(await page.getAttribute('#teamList .member[data-id="dados"]', 'aria-pressed') === 'true', 'membro marcado');
  await page.waitForSelector('#teamList .member-ask[data-id="dados"]', { state: 'visible' });
  await shot(page, '16-equipe');
  await page.click('#teamList .member-ask[data-id="dados"]');
  await page.waitForSelector('#panel-solicitar:not([hidden])');
  assert(await page.inputValue('#reqAgent') === 'dados', 'Solicitar com o especialista já escolhido');
  assert((await page.textContent('#reqAgentInfo')).includes('Planejamento'), 'informação do especialista');
  // seletor de visual: pixel art por padrão; 3D (beta) salva a preferência e recarrega a cena
  await page.click('#gearBtn');
  await page.waitForSelector('.settings-dlg');
  assert(await page.isChecked('#vis-pixel'), 'Pixel art marcado por padrão');
  await page.check('#vis-3d');
  await page.waitForSelector('#visStatus:has-text("Visual aplicado")');
  assert(await page.evaluate(() => localStorage.getItem('predio_visual')) === '3d', 'preferência predio_visual salva');
  assert((await calls(page, 'createScene')).length === 2 && (await calls(page, 'dispose')).length === 1, 'cena descartada e recarregada');
  const eu = await calls(page, 'enterUser');
  assert(eu.length === 2 && eu[1].args[0].id === 'bruno@equipe.com', 'usuário recolocado na nova cena');
  await shot(page, '17-visual');
  await page.check('#vis-pixel');
  await page.waitForSelector('#visStatus:has-text("Visual aplicado")');
  assert(await page.evaluate(() => localStorage.getItem('predio_visual')) === 'pixel', 'volta para pixel art');
  return s;
});

test('motor pixel art real: entrada, equipe ao vivo e celular', async (b) => {
  const s = await setup(b, { mode: 'real' });
  const { page } = s;
  await enterAsBruno(page);
  await page.waitForSelector('#scene .px-stage canvas');
  assert(await page.getAttribute('#scene', 'data-engine') === 'pixel', 'pixel art é o visual padrão');
  await page.waitForSelector('#entrance:not([hidden])');
  await page.waitForTimeout(1200);
  await shot(page, '18-pixel-entrada');
  await page.click('#skipEntrance');
  await openTab(page, 'equipe');
  await page.click('#guide .floor[data-floor="1"]');
  await page.waitForFunction(() => document.querySelectorAll('#teamList .member-row').length === 6 && document.querySelectorAll('#teamList .member-face.face-svg svg').length === 6);
  const chips = await page.locator('#teamList .tm-chip').allTextContents();
  assert(chips.length === 6 && chips.every((c) => ['Trabalhando', 'No café', 'Em conversa', 'Andando'].includes(c)), 'status ao vivo: ' + chips);
  await page.click('#teamList .member[data-id="adv_ambiental"]');
  await page.waitForFunction(() => [...document.querySelectorAll('.px-b')].some((e) => e.dataset.who === 'adv_ambiental'));
  await page.waitForTimeout(300);
  await shot(page, '19-pixel-equipe');
  await page.click('#guideClose');
  await page.waitForTimeout(400);
  const w = await page.evaluate(() => document.querySelector('.px-stage').getBoundingClientRect().width);
  assert(w > 1000, 'cena ocupa a largura ao recolher a guia: ' + w);
  await page.click('#guideOpen');
  await page.click('#viewExt');
  await page.waitForTimeout(400);
  await shot(page, '20-pixel-fachada');
  await page.setViewportSize({ width: 360, height: 740 });
  await page.waitForTimeout(500);
  await noHScroll(page, 'pixel no celular');
  await page.waitForSelector('#guideOpen', { state: 'visible' });   // no celular a guia começa recolhida
  await page.click('#guideOpen');
  await page.click('#guide .floor[data-floor="2"]');
  await page.click('#guideClose');
  await page.waitForTimeout(500);
  await shot(page, '21-pixel-celular');
  return s;
});

test('sem 3D: interface funciona com vista 2D e prévia SVG do avatar', async (b) => {
  const s = await setup(b, { mode: 'no3d' });
  const { page } = s;
  await gotoApp(page);
  await login(page, 'ana@equipe.com', 'senha-ana');
  await page.waitForSelector('.avatar-dlg .avatar-svg');
  await page.click('#avSave');
  await page.waitForSelector('body.in');
  await page.waitForSelector('.flat');
  await page.waitForTimeout(300);
  assert(await page.locator('#entrance').isHidden(), 'sem 3D entra direto');
  await page.click('#guide .floor[data-floor="1"]');
  assert(await page.locator('.flat-floor.on').getAttribute('data-floor') === '1', 'vista 2D acompanha o andar');
  await shot(page, '30-sem-3d');
  await openTab(page, 'equipe');
  await page.waitForSelector('#teamList .member-row');
  assert(await page.locator('#teamList .member-row').count() === 6 && await page.locator('#teamList .face-svg svg').count() === 6, 'sem cena: lista de AGENTS do andar, com avatares em vetor');
  return s;
});

// ============================================================================ v3 (§12): quadro, projetos, conversa, biblioteca
const colOf = (page, id) => page.evaluate((id) => document.querySelector(`#boardCols .bcard[data-id="${id}"]`)?.closest('.b-col')?.dataset.col || null, id);
async function gotoBoard(page) {
  await page.click('#navQuadro');
  await page.waitForSelector('#boardCols .bcard');
  await page.waitForLoadState('networkidle').catch(() => {});   // o quadro busca os pedidos em aberto de todas as páginas
  await page.waitForTimeout(200);
}
async function dragTo(page, cardSel, colId) {
  await page.locator(cardSel).scrollIntoViewIfNeeded();
  const a = await page.locator(cardSel).boundingBox();
  const c = await page.locator(`.b-col[data-col="${colId}"] .b-col-head`).boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + 20);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 10, a.y + 30, { steps: 3 });
  await page.mouse.move(c.x + c.width / 2, c.y + c.height + 60, { steps: 12 });
  await page.mouse.up();
}

test('quadro: navegação, colunas, filtros, arrastar válido/inválido e Mover para…', async (b) => {
  const s = await setup(b);
  const { page, mock } = s;
  await enterAsBruno(page);
  await page.click('#skipEntrance');
  await gotoBoard(page);
  assert(await page.evaluate(() => location.hash) === '#quadro', 'rota #quadro');
  assert(await page.getAttribute('#navQuadro', 'aria-current') === 'page', 'aba Quadro marcada');
  assert(await page.evaluate(() => getComputedStyle(document.querySelector('#scene')).visibility) === 'hidden', 'cena oculta no quadro');
  const heads = await page.locator('.b-col-head h3').allTextContents();
  assert(heads.join('|') === 'Gerando|Jurídico|Diretor|Aprovado|Devolvido / Erro', 'colunas: ' + heads);
  const nDir = mock.docs.filter((d) => d.status === 'pendente_diretor' && !d.part).length;
  assert(await page.locator('.b-col[data-col="diretor"] .bcard').count() === nDir, 'coluna Diretor com os pendentes');
  assert(await page.locator('#boardCols .bcard.late').count() > 0, 'cartões vencidos destacados');
  assert(await page.locator('#boardCols .bcard .bc-face.face-svg svg').count() > 0, 'avatar em vetor do especialista');
  await shot(page, '40-quadro');
  // filtros
  await page.selectOption('#bfPrio', 'urgente');
  const pr = await page.locator('#boardCols .bcard .pr-urgente').count();
  assert(pr > 0 && pr === await page.locator('#boardCols .bcard').count(), 'filtro de prioridade');
  await page.selectOption('#bfPrio', '');
  await page.check('#bfLate');
  const nl = await page.locator('#boardCols .bcard').count();
  assert(nl > 0 && nl === await page.locator('#boardCols .bcard.late').count(), 'só vencidas');
  await page.uncheck('#bfLate');
  await page.check('#bfMine');
  const mineTxt = await page.locator('#boardCols .bcard .bc-who small').allTextContents();
  assert(mineTxt.length > 0 && mineTxt.every((t) => t.includes('Bruno Lima')), 'só minhas');
  await page.uncheck('#bfMine');
  await page.selectOption('#bfSector', 'juridico');
  const ids = await page.locator('#boardCols .bcard').evaluateAll((els) => els.map((e) => e.dataset.id));
  assert(ids.length > 0 && ids.every((id) => /^adv_|coord_/.test(mock.docs.find((d) => d.id === id).agent)), 'filtro de setor');
  await page.click('#bfClear');
  await page.selectOption('#bfAssignee', 'carla@equipe.com');
  const as = await page.locator('#boardCols .bcard .bc-who small').allTextContents();
  assert(as.length > 0 && as.every((t) => t.includes('Carla')), 'filtro de responsável');
  await page.click('#bfClear');
  // arrastar inválido: aprovado → Jurídico
  const before = mock.log.length;
  await dragTo(page, '#boardCols .bcard[data-id="seed-058"]', 'juridico');
  await page.waitForSelector('.toast.t-warn >> text=Não é possível mover um documento aprovado');
  assert(!mock.log.slice(before).some((l) => l.method === 'POST'), 'movimento inválido não chama a API');
  assert(await colOf(page, 'seed-058') === 'aprovado', 'cartão continua em Aprovado');
  // arrastar válido: Jurídico → Diretor (validar), com confirmação inline
  await dragTo(page, '#boardCols .bcard[data-id="seed-049"]', 'diretor');
  await page.waitForSelector('.bcard[data-id="seed-049"] .bc-confirm');
  assert(!mock.log.some((l) => l.path.endsWith('seed-049/validate')), 'só envia depois de confirmar');
  await shot(page, '41-quadro-confirmar');
  await page.click('#bcYes');
  await page.waitForFunction(() => document.querySelector('.b-col[data-col="diretor"] .bcard[data-id="seed-049"]'));
  assert(mock.log.some((l) => l.path === '/api/docs/seed-049/validate'), 'POST validate');
  assert((await calls(page, 'bubble')).some((c) => c.args[0] === 'coord_juridico'), 'efeito na cena');
  // Mover para… com autoaprovação (seed-000 é do Bruno)
  await page.click('.bcard[data-id="seed-000"] .bc-move');
  await page.waitForSelector('.bcard[data-id="seed-000"] .bc-menu');
  assert(await page.locator('.bcard[data-id="seed-000"] .bc-menu [data-to="juridico"]').isDisabled(), 'destino inválido desativado no menu');
  await shot(page, '42-quadro-mover-para');
  await page.click('.bcard[data-id="seed-000"] .bc-menu [data-to="aprovado"]');
  await page.click('#bcYes');
  await page.waitForSelector('#bcSelfYes');
  assert((await page.textContent('.bcard[data-id="seed-000"] .bc-confirm')).includes('Você gerou este documento'), 'confirmação de autoaprovação');
  await page.click('#bcSelfYes');
  await page.waitForFunction(() => document.querySelector('.b-col[data-col="aprovado"] .bcard[data-id="seed-000"]'));
  const ap = mock.log.filter((l) => l.path === '/api/docs/seed-000/approve');
  assert(ap.length === 2 && ap[1].body.confirmSelf === true, 'aval com confirmSelf');
  // Devolver pelo menu exige observação
  await page.click('.bcard[data-id="seed-061"] .bc-move');
  await page.click('.bcard[data-id="seed-061"] .bc-menu [data-to="devolvido"]');
  await page.click('#bcYes');
  await page.waitForSelector('.bcard[data-id="seed-061"] .bc-confirm .form-err');
  assert(!mock.log.some((l) => l.path === '/api/docs/seed-061/return'), 'não devolve sem observação');
  await page.fill('#bcNote', 'Faltou o cronograma.');
  await page.click('#bcYes');
  await page.waitForFunction(() => document.querySelector('.b-col[data-col="devolvido"] .bcard[data-id="seed-061"]'));
  assert(mock.log.find((l) => l.path === '/api/docs/seed-061/return').body.note === 'Faltou o cronograma.', 'nota enviada');
  // abrir pelo cartão e voltar ao prédio sem recriar a cena
  await page.click('.bcard[data-id="seed-061"] .bc-open');
  await page.waitForSelector('.viewer-dlg');
  await page.keyboard.press('Escape');
  await page.click('#navPredio');
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#scene')).visibility === 'visible');
  assert((await calls(page, 'dispose')).length === 0 && (await calls(page, 'createScene')).length === 1, 'cena preservada');
  return s;
});

test('nova tarefa pelo quadro com prazo, prioridade e responsável', async (b) => {
  const s = await setup(b, { mock: new MockBackend({ genMs: 1500 }) });
  const { page, mock } = s;
  await enterAsBruno(page);
  await page.click('#skipEntrance');
  await gotoBoard(page);
  await page.click('#boardNew');
  await page.waitForSelector('#panel-solicitar:not([hidden])');
  await page.waitForSelector('#reqAssignee option[value="carla@equipe.com"]', { state: 'attached' });
  assert(await page.inputValue('#reqAssignee') === 'bruno@equipe.com', 'responsável padrão = quem pede');
  await page.selectOption('#reqAgent', 'custos');
  const due = new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10);
  await page.fill('#reqDue', due);
  await page.selectOption('#reqPrio', 'alta');
  await page.selectOption('#reqAssignee', 'carla@equipe.com');
  await page.fill('#reqDesc', 'Levantar custos de frete do trimestre');
  await shot(page, '43-nova-tarefa');
  await page.click('#reqSend');
  await page.waitForSelector('#panel-pedidos:not([hidden])');
  const post = mock.log.find((l) => l.method === 'POST' && l.path === '/api/requests');
  assert(post.body.dueDate === due && post.body.priority === 'alta' && post.body.assignee === 'carla@equipe.com' && !('templateId' in post.body), 'POST com prazo, prioridade e responsável');
  const id = mock.docs[mock.docs.length - 1].id;
  await page.waitForSelector(`.b-col[data-col="gerando"] .bcard[data-id="${id}"]`);
  const txt = await page.textContent(`.bcard[data-id="${id}"]`);
  assert(txt.includes('Alta') && txt.includes('Carla Dias') && txt.includes('Prazo'), 'cartão com prioridade, prazo e responsável: ' + txt);
  await page.waitForSelector(`.b-col[data-col="diretor"] .bcard[data-id="${id}"]`, { timeout: 15000 });
  return s;
});

test('projeto com 3 especialistas: partes, barra de progresso e consolidado', async (b) => {
  const s = await setup(b, { mock: new MockBackend({ genMs: 1500 }) });
  const { page, mock } = s;
  await enterAsBruno(page);
  await page.click('#skipEntrance');
  await openTab(page, 'solicitar');
  await page.click('label[for=modeMany]');
  await page.waitForSelector('#reqMany:not([hidden])');
  assert(await page.locator('#reqAgent').isHidden(), 'seleção única some no modo vários');
  assert(await page.locator('#ms-diretor').count() === 0, 'Diretor fora da seleção');
  for (const a of ['adv_contratual', 'custos', 'logistica', 'dados', 'qualidade']) await page.check('#ms-' + a);
  assert(await page.locator('#ms-solda').isDisabled(), 'máximo de 5');
  for (const a of ['dados', 'qualidade', 'custos', 'logistica']) await page.uncheck('#ms-' + a);
  await page.fill('#reqDesc', 'Contratação do transporte de bobinas 2027');
  await page.click('#reqSend');
  assert((await page.textContent('#reqErr')).includes('de 2 a 5'), 'mínimo de 2');
  await page.check('#ms-custos'); await page.check('#ms-logistica');
  await page.fill('#reqTitle', 'Transporte de bobinas 2027');
  await page.selectOption('#reqPrio', 'urgente');
  await shot(page, '44-projeto-solicitar');
  await page.click('#reqSend');
  await page.waitForSelector('#panel-pedidos:not([hidden])');
  const post = mock.log.find((l) => l.path === '/api/projects' && l.method === 'POST');
  assert(post.body.agents.join(',') === 'adv_contratual,custos,logistica' && post.body.title === 'Transporte de bobinas 2027' && post.body.priority === 'urgente', 'POST /api/projects');
  const pid = mock.projects[0].id;
  await sleep(300);
  const runs = mock.log.filter((l) => /\/run$/.test(l.path)).map((l) => l.path);
  assert([1, 2, 3].every((i) => runs.includes(`/api/docs/${pid}-p${i}/run`)), 'startRun de cada parte: ' + runs);
  assert((await calls(page, 'meeting')).some((c) => c.args[0] === 'juridico'), 'reunião no setor do primeiro especialista');
  await gotoBoard(page);
  await page.waitForSelector(`.bcard.project[data-project="${pid}"]`);
  assert((await page.textContent(`.bcard.project[data-project="${pid}"]`)).includes('/3 partes'), 'barra de partes');
  assert(await page.locator('#boardCols .bcard[data-id^="' + pid + '-p"]').count() === 0, 'partes não viram cartões soltos');
  await page.click(`.bcard.project[data-project="${pid}"] .bc-open`);
  await page.waitForSelector(`.bcard.project[data-project="${pid}"] .bc-part`);
  assert(await page.locator(`.bcard.project[data-project="${pid}"] .bc-part`).count() === 3, 'partes listadas no cartão');
  await shot(page, '45-projeto-quadro');
  await page.waitForFunction((pid) => document.querySelector(`.bcard.project[data-project="${pid}"]`)?.textContent.includes('3/3'), pid, { timeout: 15000 }).catch(() => {});
  const t0 = Date.now();
  while (!mock.log.some((l) => l.path === `/api/projects/${pid}/consolidate`) && Date.now() - t0 < 15000) await sleep(200);
  assert(mock.log.some((l) => l.path === `/api/projects/${pid}/consolidate`), 'consolidate chamado quando todas concluíram');
  await page.waitForSelector(`.b-col[data-col="gerando"] .bcard[data-id="${pid}-final"]`, { timeout: 5000 });
  assert(mock.log.some((l) => l.path === `/api/docs/${pid}-final/run`), 'startRun do consolidado');
  assert(await page.locator(`.bcard.project[data-project="${pid}"]`).count() === 0, 'cartão do projeto dá lugar ao consolidado');
  await page.waitForSelector(`.b-col[data-col="juridico"] .bcard[data-id="${pid}-final"]`, { timeout: 15000 });
  await page.waitForSelector('.toast >> text=Projeto consolidado');
  assert(mock.log.filter((l) => l.path === `/api/projects/${pid}/consolidate`).length === 1, 'consolida uma vez só');
  await shot(page, '46-projeto-consolidado');
  return s;
});

test('conversa no visualizador: ajuste, revisão, versões, comparar e campos da tarefa', async (b) => {
  const s = await setup(b, { mock: new MockBackend({ revMs: 2500 }) });
  const { page, mock } = s;
  await enterAsBruno(page);
  await page.click('#skipEntrance');
  await openTab(page, 'pedidos');
  await page.click('#reqList li[data-id="seed-061"] .doc-open');
  await page.waitForSelector('.v-chat .thread-empty');
  assert((await page.getAttribute('#vMsg', 'placeholder')).startsWith('Pedir ajuste ao '), 'placeholder do campo');
  await page.click('#vMsg');
  await page.keyboard.type('Inclua o prazo');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('de entrega.');
  assert((await page.inputValue('#vMsg')).includes('\n') && !mock.log.some((l) => l.path.endsWith('/messages')), 'Shift+Enter quebra linha sem enviar');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.v-revising');
  const msg = mock.log.find((l) => l.path === '/api/docs/seed-061/messages');
  assert(msg && msg.body.text === 'Inclua o prazo\nde entrega.', 'POST messages');
  assert(mock.log.some((l) => l.path === '/api/docs/seed-061/run'), 'startRun após a mensagem');
  assert(await page.isDisabled('#vMsg'), 'campo desativado durante a revisão');
  assert(await page.isVisible('.msg-user') && await page.isVisible('.msg-typing'), 'balão do usuário e "revisando"');
  await shot(page, '47-conversa-revisando');
  await page.waitForSelector('#vVersion', { timeout: 15000 });
  await page.waitForSelector('.msg-agent:not(.msg-typing) >> text=Pronto');
  assert((await page.textContent('.v-body')).includes('Ajuste solicitado'), 'nova versão exibida');
  await page.waitForSelector('.toast >> text=versão 2');
  // versão anterior
  await page.selectOption('#vVersion', '1');
  await page.waitForSelector('.v-old');
  assert((await page.textContent('.v-body')).includes('Documento de teste') && !(await page.textContent('.v-body article')).includes('Ajuste solicitado'), 'versão 1 exibida');
  assert(mock.log.some((l) => l.path === '/api/docs/seed-061/versions/1'), 'GET versions/1');
  await page.click('#vBackCur');
  await page.click('#vCompare');
  await page.waitForSelector('.md-diff .diff-new');
  const changed = await page.locator('.md-diff .diff-new').allTextContents();
  assert(changed.some((t) => t.includes('Ajuste solicitado')) && !changed.some((t) => t.includes('Parafuso M12')), 'comparar destaca só o que mudou');
  await shot(page, '48-conversa-comparar');
  // campos da tarefa (PATCH)
  await page.selectOption('#vPrio', 'urgente');
  await page.waitForSelector('.toast >> text=Prioridade atualizad');
  let p = mock.log.filter((l) => l.method === 'PATCH');
  assert(p.length === 1 && p[0].body.priority === 'urgente', 'PATCH prioridade');
  const due = new Date(Date.now() + 9 * 864e5).toISOString().slice(0, 10);
  await page.fill('#vDue', due);
  await page.locator('#vDue').dispatchEvent('change');
  await page.selectOption('#vAssignee', 'ana@equipe.com');
  await sleep(400);
  p = mock.log.filter((l) => l.method === 'PATCH');
  assert(p.some((l) => l.body.dueDate === due) && p.some((l) => l.body.assignee === 'ana@equipe.com'), 'PATCH prazo e responsável');
  assert(mock.docs.find((d) => d.id === 'seed-061').assignee === 'ana@equipe.com', 'responsável salvo');
  return s;
});

test('biblioteca: busca sem acento, destaque, filtros, paginação e usar como modelo', async (b) => {
  const s = await setup(b, { mock: new MockBackend({ libPage: 8 }) });
  const { page, mock } = s;
  await enterAsBruno(page);
  await page.click('#skipEntrance');
  await page.click('#navBiblioteca');
  await page.waitForSelector('#libList .lib-item');
  assert(await page.locator('#libList .lib-item').count() === 8, 'primeira página');
  await page.click('#libMore');
  await page.waitForFunction(() => document.querySelectorAll('#libList .lib-item').length === 16);
  assert(mock.log.some((l) => l.path.startsWith('/api/library') && l.path.includes('cursor=8')), 'cursor enviado');
  await page.fill('#libQ', 'clausula reajuste');
  await page.waitForFunction(() => document.querySelectorAll('#libList .lib-item').length === 1);
  const libReqs = mock.log.filter((l) => l.path.startsWith('/api/library?q='));
  assert(libReqs.length >= 1 && libReqs.length <= 2, 'busca com debounce: ' + libReqs.length);
  const marks = await page.locator('#libList mark').allTextContents();
  assert(marks.some((m) => m === 'cláusula') && marks.some((m) => m === 'reajuste'), 'termos destacados (sem acento na busca): ' + marks);
  assert((await page.textContent('#libList .lib-item')).includes('Contrato de transporte'), 'resultado certo');
  assert(await page.locator('#libList .sec-chip').count() === 1, 'chip do setor');
  await shot(page, '49-biblioteca-busca');
  // texto do servidor nunca vira HTML
  await page.fill('#libQ', 'parafusos M12');
  await page.waitForFunction(() => document.querySelector('#libList .lib-title')?.textContent.includes('<b>M12</b>'));
  assert(await page.locator('#libList .lib-title b, #libList .lib-snip b').count() === 0, 'título/trecho escapados');
  // filtros
  await page.fill('#libQ', '');
  await page.selectOption('#libSector', 'juridico');
  await page.waitForFunction(() => { const c = [...document.querySelectorAll('#libList .sec-chip')]; return c.length && c.every((x) => x.textContent === 'Jurídico'); });
  assert(mock.log.some((l) => l.path.includes('sector=juridico')), 'filtro de setor enviado');
  await page.selectOption('#libSector', '');
  await page.fill('#libQ', 'zzzinexistente');
  await page.waitForSelector('.lib-empty');
  await shot(page, '50-biblioteca-vazia');
  // usar como modelo
  await page.fill('#libQ', 'transporte');
  await page.waitForFunction(() => document.querySelectorAll('#libList .lib-item').length === 1);
  await page.click('#libList [data-act="template"]');
  await page.waitForSelector('#reqTemplate:not([hidden])');
  assert((await page.textContent('#reqTemplateTitle')).includes('Contrato de transporte'), 'modelo visível no Solicitar');
  assert(await page.inputValue('#reqAgent') === 'estoque', 'especialista do modelo pré-selecionado');
  await page.click('#reqTemplateClear');
  assert(await page.locator('#reqTemplate').isHidden(), 'modelo removido');
  await page.click('#libList [data-act="template"]');
  await page.waitForSelector('#reqTemplate:not([hidden])');
  await shot(page, '51-modelo');
  await page.fill('#reqDesc', 'Novo contrato de transporte de chapas');
  await page.click('#reqSend');
  await page.waitForSelector('#panel-pedidos:not([hidden])');
  const post = mock.log.filter((l) => l.path === '/api/requests').pop();
  assert(post.body.templateId === 'seed-002', 'templateId enviado');
  return s;
});

test('celular 390 px: quadro com colunas em snap, biblioteca e conversa sem rolagem horizontal', async (b) => {
  const s = await setup(b, { width: 390, height: 844 });
  const { page } = s;
  await gotoApp(page);
  await login(page, 'bruno@equipe.com', 'senha-bruno');
  await page.waitForSelector('body.in');
  await page.click('#skipEntrance');
  await noHScroll(page, 'principal');
  await shot(page, '52-celular-topo');
  await gotoBoard(page);
  await noHScroll(page, 'quadro');
  const snap = await page.evaluate(() => getComputedStyle(document.querySelector('#boardCols')).scrollSnapType);
  assert(/x/.test(snap) && /mandatory/.test(snap), 'scroll-snap horizontal: ' + snap);
  const w = await page.evaluate(() => document.querySelector('.b-col').getBoundingClientRect().width);
  assert(w > 300 && w < 390, 'coluna ocupa quase a tela: ' + w);
  await shot(page, '53-celular-quadro');
  await page.click('.b-dots button[data-col="diretor"]');
  await page.waitForTimeout(600);
  const left = await page.evaluate(() => document.querySelector('.b-col[data-col="diretor"]').getBoundingClientRect().left);
  assert(Math.abs(left - 16) < 4, 'coluna inteira alinhada no snap: ' + left);
  await page.click('#bfToggle');
  await noHScroll(page, 'filtros');
  await shot(page, '54-celular-quadro-filtros');
  await page.click('#bfToggle');
  await page.click('.b-col[data-col="diretor"] .bcard .bc-move');
  await noHScroll(page, 'menu mover');
  await shot(page, '55-celular-mover');
  await page.keyboard.press('Escape');
  await page.click('#navBiblioteca');
  await page.waitForSelector('#libList .lib-item');
  await noHScroll(page, 'biblioteca');
  await shot(page, '56-celular-biblioteca');
  await page.click('#libList .lib-item [data-act="open"]');
  await page.waitForSelector('.viewer-dlg .v-chat');
  await noHScroll(page, 'visualizador com conversa');
  await shot(page, '57-celular-visualizador');
  await page.locator('.v-chat').scrollIntoViewIfNeeded();
  await shot(page, '58-celular-conversa');
  await page.click('#vClose');
  await page.click('#navQuadro');
  await page.click('#boardNew');
  await page.waitForSelector('#panel-solicitar:not([hidden])');
  await page.click('label[for=modeMany]');
  await noHScroll(page, 'solicitar vários');
  await shot(page, '59-celular-varios');
  return s;
});

// ============================================================================ execução
(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  ORIGIN = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  console.log(`Servidor: ${ORIGIN} · motor 3D: ${HAS_ENGINE ? 'real (rota stub nos testes)' : 'stub'}\n`);
  for (const t of T) {
    if (FILTER && !t.name.includes(FILTER)) continue;
    const t0 = Date.now();
    let s;
    try {
      s = await t.fn(browser);
      if (s?.errors?.length) throw new Error('Erros de console:\n    ' + s.errors.join('\n    '));
      results.push({ name: t.name, ok: true });
      console.log(`✔ ${t.name} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    } catch (e) {
      results.push({ name: t.name, ok: false, err: e });
      console.log(`✘ ${t.name}\n    ${e.message.split('\n').join('\n    ')}`);
      try { const pages = browser.contexts().flatMap((c) => c.pages()); if (pages.length) await pages[pages.length - 1].screenshot({ path: path.join(SHOTS, 'FALHA-' + T.indexOf(t) + '.png') }); } catch { /* ignora */ }
    } finally {
      for (const c of browser.contexts()) await c.close();
    }
  }
  await browser.close();
  server.close();
  const bad = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - bad}/${results.length} testes passaram.`);
  process.exit(bad ? 1 : 0);
})();
