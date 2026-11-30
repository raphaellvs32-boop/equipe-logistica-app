#!/usr/bin/env node
// Testes da exportação: node tests/export/run.cjs
// Sobe um servidor http local servindo o repositório, abre tests/export/harness.html no Chromium (Playwright),
// exporta um parecer realista nos 7 formatos e valida os arquivos baixados (salvos em tests/export/out/).
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..', '..');
const OUT = path.join(__dirname, 'out');
fs.mkdirSync(OUT, { recursive: true });

// ------------------------------------------------------------------ servidor estático
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.cjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.mp3': 'audio/mpeg', '.webm': 'video/webm',
  '.png': 'image/png', '.txt': 'text/plain; charset=utf-8',
};
function serve() {
  const srv = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = path.join(ROOT, p);
    if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); return res.end('não encontrado'); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(data);
    });
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv)));
}

// ------------------------------------------------------------------ leitor de zip mínimo
function unzip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('não é um zip (EOCD ausente)');
  const n = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  const files = {};
  for (let k = 0; k < n; k++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) throw new Error('diretório central inválido');
    const method = buf.readUInt16LE(off + 10);
    const csize = buf.readUInt32LE(off + 20);
    const nlen = buf.readUInt16LE(off + 28), elen = buf.readUInt16LE(off + 30), clen = buf.readUInt16LE(off + 32);
    const local = buf.readUInt32LE(off + 42);
    const name = buf.toString('utf8', off + 46, off + 46 + nlen);
    const lnl = buf.readUInt16LE(local + 26), lel = buf.readUInt16LE(local + 28);
    const data = buf.subarray(local + 30 + lnl + lel, local + 30 + lnl + lel + csize);
    files[name] = method === 0 ? Buffer.from(data) : zlib.inflateRawSync(data);
    off += 46 + nlen + elen + clen;
  }
  return files;
}
const txt = (files, name) => { if (!files[name]) throw new Error(`faltando ${name}`); return files[name].toString('utf8'); };
const xmlEsc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// ------------------------------------------------------------------ documento de teste
const MD = `# Parecer de Suprimentos — Contratação de transporte de bobinas

Status: RASCUNHO — pendente de validação e aval do Diretor

## 1. Contexto
> Narração: Este parecer avalia a contratação do transporte de bobinas para o segundo semestre.
O transporte atual vence em **março** e precisa de *nova* contratação. Base em \`RFQ-2026-014\`.
- Volume anual estimado: 48.000 t
- Origem: usina; destino: centros de distribuição [a preencher]

## 2. Comparativo de propostas
> Narração: Três transportadoras responderam. A tabela compara preço, prazo e índice de avarias.
| Transportadora | Preço por tonelada | Prazo (dias) | Avarias | Total anual |
|---|---:|---:|---:|---:|
| Alfa Cargas | R$ 1.234,56 | 3 | 1,5% | R$ 59.258.880,00 |
| Beta Log | R$ 1.198,00 | 4 | 2% | R$ 57.504.000,00 |
| Gama Transportes | R$ 1.310,90 | 2 | 0,8% | 62.923.200,00 |
| Código interno | 007 | 2026 | 12% | 1.000 |

## 3. Riscos de fornecimento
> Narração: Três riscos se destacam. O mais crítico é o prazo de entrega no pico de demanda.
- Prazo de entrega no pico [a preencher]
- Fornecedor único para a rota Norte
- Reajuste por diesel sem gatilho definido

### Mitigações
1. Cláusula de capacidade mínima
2. Segundo fornecedor homologado

## Riscos: análise / detalhada [anexo]
> Narração: A matriz abaixo resume probabilidade e impacto.
| Risco | Probabilidade | Impacto |
|---|---|---|
| Atraso | 30% | Alto |
| Avaria | 10% | Médio |

## Avaliação crítica
> Narração: Recomendamos a Beta Log, condicionada às mitigações listadas.
Recomendação: **Beta Log**, condicionada à cláusula de capacidade mínima.

---
Fonte: [cotações recebidas](https://exemplo.com.br/rfq) e histórico interno.
`;

const DOC = {
  id: 'doc_teste_001', title: 'Parecer — Transporte de bobinas 2º sem/2026', agent: 'suprimentos', docType: 'parecer',
  kind: 'documento', output: 'video', status: 'aprovado', createdBy: 'ana@equipe', createdAt: '2026-11-28T12:00:00Z',
  updatedAt: '2026-11-30T15:10:00Z', approvedBy: 'diretor@equipe', approvedByName: 'Carlos Diretor', approvedAt: '2026-11-30T15:10:00Z', md: MD,
};

// ------------------------------------------------------------------ execução
const results = [];
let failures = 0;
async function test(name, fn) {
  const t = Date.now();
  try { const info = await fn(); results.push({ name, ok: true, info, ms: Date.now() - t }); console.log(`  ok   ${name}${info ? ' — ' + info : ''}`); }
  catch (e) { failures++; results.push({ name, ok: false, error: String(e && e.stack || e) }); console.log(`  FALHA ${name}\n        ${String(e && e.message || e)}`); }
}
function assert(c, msg) { if (!c) throw new Error(msg); }

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}/tests/export/harness.html`;
  // locale UTF-8: com LANG vazio o Chromium troca nomes de arquivo acentuados por "download"
  const browser = await chromium.launch({
    args: ['--autoplay-policy=no-user-gesture-required'],
    env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' },
  });
  const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1320, height: 900 } });
  const page = await context.newPage();
  const consoleErrors = [];
  page.on('pageerror', (e) => consoleErrors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  await page.goto(base);
  await page.waitForFunction(() => window.harnessReady === true);
  await page.evaluate((d) => { window.lastDoc = d; }, DOC);

  async function exportAndSave(doc, fmt, timeout = 60000) {
    const [dl, res] = await Promise.all([
      page.waitForEvent('download', { timeout }),
      page.evaluate(([d, f]) => window.runExport(d, f), [doc, fmt]),
    ]);
    if (!res.ok) throw new Error('exportação falhou: ' + res.error);
    const name = dl.suggestedFilename();
    const file = path.join(OUT, name);
    await dl.saveAs(file);
    return { name, file, buf: fs.readFileSync(file), res };
  }

  console.log('\nMarkdown');
  await test('mdToHtml escapa <script> e <img onerror>', async () => {
    const r = await page.evaluate(() => {
      window.__xss = 0;
      const evil = '# Título <script>window.__xss=1</script>\n\nTexto <img src=x onerror="window.__xss=2"> e **<b onmouseover=x>**\n\n' +
        '| a | <img src=y onerror="window.__xss=3"> |\n|---|---|\n| <svg onload="window.__xss=4"> | [clique](javascript:window.__xss=5) |\n\n' +
        '> <iframe src="javascript:alert(1)"></iframe>\n- item `<script>`\n\n[ok](https://exemplo.com/?a="b")';
      const html = T.md.mdToHtml(evil);
      const div = document.getElementById('sink'); div.innerHTML = html;
      return new Promise((r) => setTimeout(() => r({ html, xss: window.__xss, tags: [...div.querySelectorAll('script,img,svg,iframe,b[onmouseover]')].length,
        hrefs: [...div.querySelectorAll('a')].map((a) => a.getAttribute('href')), th: div.querySelectorAll('th').length }), 300));
    });
    assert(r.xss === 0, 'código injetado executou: ' + r.xss);
    assert(r.tags === 0, 'tags perigosas no DOM');
    assert(!/<(script|img|svg|iframe)\b/i.test(r.html) && !/<[a-z][^>]*\son\w+\s*=/i.test(r.html), 'HTML não escapado');
    assert(r.hrefs.length === 1 && r.hrefs[0].startsWith('https://exemplo.com/'), 'links: ' + JSON.stringify(r.hrefs));
    assert(r.th === 2, 'tabela sem cabeçalho');
    return `${r.html.length} caracteres, nenhuma tag ativa`;
  });

  await test('parseMd e mdToHtml: títulos, listas, citação, hr, inline', async () => {
    const r = await page.evaluate((md) => ({ blocks: T.md.parseMd(md).map((b) => b.type + (b.level || '')), html: T.md.mdToHtml(md) }), MD);
    for (const t of ['h1', 'p', 'h2', 'quote', 'ul', 'table', 'h3', 'ol', 'hr']) assert(r.blocks.includes(t), 'faltou bloco ' + t);
    assert(/<strong>março<\/strong>/.test(r.html) && /<em>nova<\/em>/.test(r.html) && /<code>RFQ-2026-014<\/code>/.test(r.html), 'inline');
    assert(/<blockquote>Narração: Este parecer/.test(r.html), 'citação');
    assert(/<ol><li>Cláusula/.test(r.html) && /<hr>/.test(r.html), 'ol/hr');
    return r.blocks.join(' ');
  });

  await test('extractSlides / extractCover (§8.1)', async () => {
    const r = await page.evaluate((md) => ({ s: T.md.extractSlides(md), c: T.md.extractCover(md), none: T.md.extractSlides('Só um parágrafo.\n- a') }), MD);
    assert(r.s.length === 5, 'esperava 5 slides, veio ' + r.s.length);
    assert(r.s[0].title === '1. Contexto' && r.s[0].narration.startsWith('Este parecer avalia'), 'slide 1');
    assert(r.s[0].bullets.some((b) => b.includes('48.000 t')) && r.s[0].bullets.some((b) => b.includes('nova contratação')), 'tópicos slide 1');
    assert(r.s[1].table && r.s[1].table.length === 5 && r.s[1].table[1][1] === 'R$ 1.234,56', 'tabela slide 2');
    assert(r.s[2].bullets.includes('Mitigações') && r.s[2].bullets.includes('Segundo fornecedor homologado'), 'subtítulo/lista ordenada');
    assert(!r.s.some((s) => s.bullets.some((b) => /Narração/.test(b))), 'narração vazou para os tópicos');
    assert(r.c.title.startsWith('Parecer de Suprimentos') && r.c.status.startsWith('RASCUNHO'), 'capa: ' + JSON.stringify(r.c));
    assert(r.none.length === 1 && r.none[0].bullets.length === 2, 'sem ##: um slide único');
    return r.s.map((s) => s.title).join(' | ');
  });

  await test('finalMd', async () => {
    const r = await page.evaluate((d) => ({
      a: T.md.finalMd(d),
      b: T.md.finalMd({ ...d, approvedByName: undefined, md: '# T\n\nTexto' }),
      c: T.md.finalMd({ ...d, status: 'pendente_diretor' }),
      e: T.md.finalMd({ ...d, md: '# T\n\n**Status:** RASCUNHO — pendente\n\nx' }),
    }), DOC);
    assert(/^Status: APROVADO — aval de Carlos Diretor em 30\/11\/2026 às 12:10 \(registrado no portal\)$/m.test(r.a), 'troca: ' + r.a.split('\n')[2]);
    assert(!/RASCUNHO/.test(r.a), 'sobrou RASCUNHO');
    assert(r.b.startsWith('Status: APROVADO — aval de diretor@equipe em '), 'inserção no topo');
    assert(r.c === DOC.md, 'não aprovado deve ficar igual');
    assert(/^Status: APROVADO/m.test(r.e) && !/RASCUNHO/.test(r.e), 'variação com negrito');
    return r.a.split('\n')[2];
  });

  await test('números pt-BR, nomes de aba e de arquivo', async () => {
    const r = await page.evaluate(() => {
      const P = T.parsePtNumber;
      const used = new Set();
      return {
        n: ['1.234,56', '12%', 'R$ 1.234,00', '-R$ 5,5', '0,8%', '2026', '007', 'abc', '1.2.3', '(1.000)', '48.000 t'].map((s) => { const x = P(s); return x && +x.v.toFixed(6); }),
        sheets: ['Riscos: análise / detalhada [anexo]', 'Riscos: análise / detalhada [anexo]', '', 'x'.repeat(40), "'History'"].map((s, i) => T.sheetName(s, used, 'Tabela ' + (i + 1))),
        files: [T.safeFileName('Parecer: A/B <x>?'), T.safeFileName('   '), T.safeFileName('con')],
      };
    });
    assert(JSON.stringify(r.n) === JSON.stringify([1234.56, 0.12, 1234, -5.5, 0.008, 2026, null, null, null, -1000, null]), 'números: ' + JSON.stringify(r.n));
    assert(r.sheets[0] === 'Riscos análise detalhada anexo' && r.sheets[1] === 'Riscos análise detalhada an (2)', 'abas: ' + JSON.stringify(r.sheets));
    assert(r.sheets.every((s) => s.length <= 31 && !/[\[\]:*?\/\\]/.test(s)) && new Set(r.sheets.map((s) => s.toLowerCase())).size === r.sheets.length, 'abas inválidas');
    assert(r.files[0] === 'Parecer- A-B -x' && r.files[1] === 'documento' && r.files[2] === '_con', 'arquivos: ' + JSON.stringify(r.files));
    return JSON.stringify(r.sheets);
  });

  console.log('\nFormatos');
  await test('word (.docx)', async () => {
    const { name, buf, res } = await exportAndSave(DOC, 'word');
    const z = unzip(buf);
    const doc = txt(z, 'word/document.xml'), styles = txt(z, 'word/styles.xml');
    const headers = Object.keys(z).filter((k) => /^word\/header\d*\.xml$/.test(k)).map((k) => txt(z, k)).join('');
    const footers = Object.keys(z).filter((k) => /^word\/footer\d*\.xml$/.test(k)).map((k) => txt(z, k)).join('');
    assert(name.endsWith('.docx'), 'extensão');
    assert(doc.includes('Parecer de Suprimentos'), 'título no corpo');
    assert(doc.includes('Status: APROVADO — aval de Carlos Diretor'), 'carimbo de aval');
    assert(doc.includes('<w:tbl>') && doc.includes('84BD00'), 'tabela com cabeçalho verde');
    assert(xmlEsc(doc).length && doc.includes('R$ 1.234,56'), 'célula da tabela');
    assert(/w:color w:val="3A5200"/.test(styles) && /84BD00/.test(styles) && /5F8A00/.test(styles) && /Calibri/.test(styles), 'estilos');
    assert(headers.includes(xmlEsc(DOC.title)), 'cabeçalho de página com título');
    assert(/PAGE/.test(footers) && /NUMPAGES/.test(footers), 'rodapé com número de página');
    return `${name} ${buf.length} bytes`;
  });

  await test('excel (.xlsx)', async () => {
    const { name, buf, res } = await exportAndSave(DOC, 'excel');
    const z = unzip(buf);
    const wb = txt(z, 'xl/workbook.xml');
    const names = [...wb.matchAll(/<sheet [^>]*name="([^"]+)"/g)].map((m) => m[1]);
    assert(JSON.stringify(names) === JSON.stringify(['Comparativo de propostas', 'Riscos análise detalhada anexo']), 'abas: ' + JSON.stringify(names));
    const s1 = txt(z, 'xl/worksheets/sheet1.xml');
    const cell = (ref) => { const m = s1.match(new RegExp(`<c r="${ref}"([^>]*)>(?:<f>[^<]*</f>)?<v>([^<]*)</v>`)); return m && { attrs: m[1], v: m[2] }; };
    const b2 = cell('B2'), c2 = cell('C2'), d2 = cell('D2'), e2 = cell('E2'), e4 = cell('E4'), b5 = cell('B5'), c5 = cell('C5'), e5 = cell('E5');
    assert(b2 && !/t="s/.test(b2.attrs) && +b2.v === 1234.56, 'R$ 1.234,56 → ' + JSON.stringify(b2));
    assert(c2 && +c2.v === 3, 'prazo');
    assert(d2 && Math.abs(+d2.v - 0.015) < 1e-9, '1,5% → ' + JSON.stringify(d2));
    assert(e2 && +e2.v === 59258880, 'total');
    assert(e4 && +e4.v === 62923200, '62.923.200,00');
    assert(b5 && /t="(s|str|inlineStr)"/.test(b5.attrs), '007 deve continuar texto');
    assert(c5 && +c5.v === 2026 && e5 && +e5.v === 1000, '2026 e 1.000');
    const styles = txt(z, 'xl/styles.xml');
    assert(/84BD00/i.test(styles) && /FFFFFF/i.test(styles), 'cabeçalho estilizado');
    assert(/R\$/.test(styles) && /0\.0%|0%/.test(styles), 'formatos de número');
    // sem tabelas → aba Documento
    const plain = { ...DOC, title: 'Sem tabelas', md: '# Nota\n\nStatus: RASCUNHO — x\n\n## Seção\nTexto simples.' };
    const p = await exportAndSave(plain, 'excel');
    const wb2 = txt(unzip(p.buf), 'xl/workbook.xml');
    assert(/name="Documento"/.test(wb2), 'aba Documento');
    return `${name} ${buf.length} bytes; abas ${names.join(', ')}`;
  });

  await test('pptx (.pptx)', async () => {
    const { name, buf } = await exportAndSave(DOC, 'pptx');
    assert(name === 'Parecer — Transporte de bobinas 2º sem-2026.pptx', 'nome do arquivo: ' + name);
    const z = unzip(buf);
    const slides = Object.keys(z).filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k));
    assert(slides.length === 6, 'esperava 6 slides (capa + 5), veio ' + slides.length);
    const s1 = txt(z, 'ppt/slides/slide1.xml'), s2 = txt(z, 'ppt/slides/slide2.xml'), s3 = txt(z, 'ppt/slides/slide3.xml');
    assert(s1.includes('Transporte de bobinas') && s1.includes('APROVADO'), 'capa com título e status');
    assert(s2.includes('1. Contexto') && s2.includes('84BD00'), 'slide 2 com título e faixa verde');
    assert(s3.includes('<a:tbl>') && s3.includes('Alfa Cargas'), 'slide 3 com tabela');
    const rel2 = txt(z, 'ppt/slides/_rels/slide2.xml.rels');
    const nm = rel2.match(/Target="\.\.\/notesSlides\/(notesSlide\d+\.xml)"/);
    assert(nm, 'slide 2 sem notas');
    const notes = txt(z, 'ppt/notesSlides/' + nm[1]);
    assert(notes.includes('Este parecer avalia a contratação'), 'narração nas notas');
    return `${name} ${buf.length} bytes, ${slides.length} slides`;
  });

  await test('html (.html)', async () => {
    const { name, buf } = await exportAndSave(DOC, 'html');
    const h = buf.toString('utf8');
    assert(name.endsWith('.html') && /^<!DOCTYPE html>/.test(h), 'documento completo');
    assert(h.includes('<title>Parecer — Transporte de bobinas 2º sem/2026</title>') && h.includes('#84BD00') && h.includes('<table>'), 'conteúdo/estilo');
    assert(!/<script/i.test(h), 'sem scripts');
    return `${name} ${buf.length} bytes`;
  });

  await test('pdf (janela de impressão)', async () => {
    const [popup, res] = await Promise.all([
      context.waitForEvent('page', { timeout: 15000 }),
      page.evaluate((d) => { return window.runExport(d, 'pdf'); }, DOC),
    ]);
    assert(res.ok, res.error);
    await popup.waitForLoadState();
    const t = await popup.title();
    const has = await popup.evaluate(() => !!document.querySelector('table th') && getComputedStyle(document.querySelector('h1')).color);
    await popup.pdf({ path: path.join(OUT, 'parecer.pdf') }).catch(() => {});
    await popup.close();
    assert(t.includes('Transporte de bobinas') && has === 'rgb(58, 82, 0)', 'janela de impressão: ' + t + ' ' + has);
    // pop-up bloqueado → cai para HTML e avisa
    await page.evaluate(() => { window.__open = window.open; window.open = () => null; });
    const f = await exportAndSave(DOC, 'pdf');
    await page.evaluate(() => { window.open = window.__open; });
    assert(f.name.endsWith('.html'), 'fallback deveria baixar HTML');
    assert(f.res.log.some((l) => l.kind === 'warn' && /bloqueou/.test(l.m)), 'aviso do bloqueio');
    return 'janela aberta; fallback com aviso: "' + f.res.log.find((l) => l.kind === 'warn').m.slice(0, 60) + '…"';
  });

  await test('audio (.mp3) e tts_off', async () => {
    const { name, buf } = await exportAndSave(DOC, 'audio');
    const fixture = fs.readFileSync(path.join(__dirname, 'fixtures', 'tom-1s.mp3'));
    assert(name.endsWith('.mp3') && buf.equals(fixture), 'mp3 baixado');
    const calls = await page.evaluate(() => window.ttsCalls.slice(-1)[0]);
    assert(calls.path === '/api/tts' && calls.method === 'POST' && calls.body.docId === DOC.id && calls.body.part === undefined, 'chamada TTS');
    await page.evaluate(() => { window.TTS_MODE = 'off'; });
    const off = await page.evaluate((d) => window.runExport(d, 'audio'), DOC);
    await page.evaluate(() => { window.TTS_MODE = 'ok'; });
    assert(!off.ok && /ainda não foi ativada/.test(off.error), 'mensagem tts_off: ' + off.error);
    const pend = await page.evaluate((d) => window.runExport({ ...d, status: 'pendente_diretor' }, 'audio'), DOC);
    assert(!pend.ok && /aval do Diretor/.test(pend.error), 'pendente');
    return `${name} ${buf.length} bytes; tts_off → "${off.error}"`;
  });

  await test('video (.webm) com narração por slide', async () => {
    await page.evaluate(() => { window.ttsCalls = []; });
    const { name, buf, res } = await exportAndSave(DOC, 'video', 90000);
    assert(name.endsWith('.webm') && buf.length > 10000, 'webm vazio');
    assert(buf.readUInt32BE(0) === 0x1a45dfa3, 'assinatura EBML');
    const parts = await page.evaluate(() => window.ttsCalls.map((c) => c.body.part));
    assert(JSON.stringify(parts) === '[0,1,2,3,4]', 'partes TTS: ' + JSON.stringify(parts));
    const meta = await page.evaluate((u) => window.videoDuration(u), 'out/' + encodeURIComponent(name));
    const expected = 3 + 5 * (1 + 0.6); // capa + 5 slides de (1 s de áudio + 0,6 s)
    assert(meta.width === 1280 && meta.height === 720, 'resolução ' + meta.width + 'x' + meta.height);
    assert(Math.abs(meta.duration - expected) < 1.5, `duração ${meta.duration.toFixed(2)} s, esperado ≈ ${expected} s`);
    const slideMsgs = res.log.filter((l) => /Gravando o slide/.test(l.m)).length;
    assert(slideMsgs === 5, 'progresso por slide: ' + slideMsgs);
    return `${name} ${buf.length} bytes, ${meta.duration.toFixed(2)} s (esperado ≈ ${expected}), duração gravada no arquivo: ${meta.fixed ? 'sim' : 'não'}`;
  });

  await test('video sem voz (tts_off) e com falha em um slide', async () => {
    await page.evaluate(() => { window.TTS_MODE = 'off'; });
    const short = { ...DOC, title: 'Vídeo curto', md: '# Curto\n\nStatus: RASCUNHO — x\n\n## Único slide\n> Narração: texto\n- tópico' };
    const a = await exportAndSave(short, 'video', 60000);
    await page.evaluate(() => { window.TTS_MODE = 'flaky'; });
    const two = { ...short, title: 'Vídeo com falha', md: short.md + '\n\n## Segundo\n> Narração: falha\n- b' };
    const b = await exportAndSave(two, 'video', 60000);
    await page.evaluate(() => { window.TTS_MODE = 'ok'; });
    const ma = await page.evaluate((u) => window.videoDuration(u), 'out/' + encodeURIComponent(a.name));
    const mb = await page.evaluate((u) => window.videoDuration(u), 'out/' + encodeURIComponent(b.name));
    assert(a.res.log.some((l) => l.kind === 'warn' && /sem narração/.test(l.m)), 'aviso sem voz');
    assert(Math.abs(ma.duration - 8) < 1.5, 'duração sem voz ' + ma.duration);
    assert(b.res.log.some((l) => l.kind === 'warn' && /Não foi possível narrar 1 slide/.test(l.m)), 'aviso de falha parcial');
    assert(Math.abs(mb.duration - (3 + 1.6 + 5)) < 1.5, 'duração com falha ' + mb.duration);
    return `sem voz ${ma.duration.toFixed(1)} s; falha parcial ${mb.duration.toFixed(1)} s`;
  });

  await test('screenshots dos slides do vídeo (canvas)', async () => {
    const shots = [['cover', 0, 'slide-capa.png'], ['slide', 0, 'slide-2-topicos.png'], ['slide', 1, 'slide-3-tabela.png'], ['slide', 3, 'slide-5-tabela-curta.png']];
    for (const [w, i, f] of shots) {
      await page.evaluate(([a, b]) => window.preview(a, b), [w, i]);
      await page.locator('#preview').screenshot({ path: path.join(OUT, f) });
    }
    return shots.map((s) => s[2]).join(', ');
  });

  await test('formato desconhecido e erros sem jargão', async () => {
    const r = await page.evaluate((d) => window.runExport(d, 'odt'), DOC);
    assert(!r.ok && /Formato de exportação desconhecido/.test(r.error), r.error);
    return r.error;
  });

  await test('sem erros no console', async () => {
    const bad = consoleErrors.filter((e) => !/favicon/.test(e));
    assert(!bad.length, bad.join('\n'));
  });

  await browser.close();
  srv.close();
  fs.writeFileSync(path.join(OUT, 'resultado.json'), JSON.stringify(results, null, 2));
  console.log(`\n${results.length - failures}/${results.length} testes passaram.`);
  process.exit(failures ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
