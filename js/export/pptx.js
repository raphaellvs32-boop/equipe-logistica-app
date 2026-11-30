// PowerPoint (.pptx): capa + um slide por seção "## " (§8.1), narração nas notas do apresentador.
import { extractSlides, extractCover, formatDateTimeBR } from '../markdown.js';
import { COLORS, TEAM, loadScript, downloadBlob, safeFileName, progress, parsePtNumber } from './util.js';

const FONT = 'Calibri';
const SW = 13.333, SH = 7.5; // LAYOUT_WIDE (polegadas)

function frame(s, index, total) {
  s.background = { color: COLORS.white };
  s.addShape('rect', { x: 0, y: 0, w: SW, h: 0.17, fill: { color: COLORS.brand }, line: { color: COLORS.brand } });
  s.addShape('rect', { x: 0, y: SH - 0.58, w: SW, h: 0.58, fill: { color: COLORS.bg }, line: { color: COLORS.bg } });
  s.addShape('rect', { x: 0.5, y: SH - 0.4, w: 0.21, h: 0.21, fill: { color: COLORS.brand }, line: { color: COLORS.brand } });
  s.addText([
    { text: 'EQUIPE LOGÍSTICA', options: { bold: true, color: COLORS.greenDark } },
    { text: '  · Suprimentos & Planejamento', options: { color: COLORS.muted } },
  ], { x: 0.8, y: SH - 0.5, w: 7, h: 0.4, fontFace: FONT, fontSize: 11, valign: 'middle', margin: 0 });
  s.addText(`${index} / ${total}`, { x: SW - 2.5, y: SH - 0.5, w: 2, h: 0.4, fontFace: FONT, fontSize: 11, color: COLORS.muted, align: 'right', valign: 'middle', margin: 0 });
}

export async function exportPptx(doc, md, { onProgress } = {}) {
  progress(onProgress, 'Preparando a apresentação…', { value: 0.1 });
  let Pptx;
  try { Pptx = await loadScript('pptxgenjs-3.12.0.bundle.js', 'PptxGenJS'); } catch (e) {
    throw new Error('Não foi possível carregar o gerador de apresentações. Verifique a conexão e tente de novo.');
  }
  const cover = extractCover(md);
  const title = doc.title || cover.title || 'Documento';
  const slides = extractSlides(md);
  const total = slides.length + 1;

  const p = new Pptx();
  p.layout = 'LAYOUT_WIDE';
  p.author = TEAM; p.company = 'Equipe Logística'; p.title = title;

  // capa
  const c = p.addSlide();
  frame(c, 1, total);
  c.addShape('rect', { x: 0, y: 0.17, w: 0.25, h: SH - 0.75, fill: { color: COLORS.brand }, line: { color: COLORS.brand } });
  c.addText('DOCUMENTO DA EQUIPE', { x: 1, y: 1.6, w: 11, h: 0.4, fontFace: FONT, fontSize: 14, bold: true, color: COLORS.green, margin: 0 });
  c.addText(title, { x: 1, y: 2.05, w: 11.3, h: 1.9, fontFace: FONT, fontSize: 40, bold: true, color: COLORS.ink, valign: 'bottom', fit: 'shrink', margin: 0 });
  c.addShape('rect', { x: 1, y: 4.05, w: 1.3, h: 0.07, fill: { color: COLORS.brand }, line: { color: COLORS.brand } });
  if (cover.status) {
    const ok = /aprovado/i.test(cover.status);
    c.addText(cover.status, {
      x: 1, y: 4.35, w: 11.3, h: 0.55, fontFace: FONT, fontSize: 16, bold: true, color: ok ? '2E6B2E' : '7A5412',
      fill: { color: ok ? 'E8F4DF' : 'FBF1DF' }, margin: 8, valign: 'middle', fit: 'shrink',
    });
  }
  const when = formatDateTimeBR(doc.approvedAt || doc.updatedAt || doc.createdAt);
  if (!String(cover.status || '').includes(when)) c.addText(when, { x: 1, y: 5.1, w: 8, h: 0.4, fontFace: FONT, fontSize: 16, color: COLORS.muted, margin: 0 });
  c.addNotes(`${title}. ${cover.status || ''}`.trim());

  slides.forEach((sl, i) => {
    const s = p.addSlide();
    frame(s, i + 2, total);
    s.addShape('rect', { x: 0.6, y: 0.55, w: 0.08, h: 0.62, fill: { color: COLORS.brand }, line: { color: COLORS.brand } });
    s.addText(sl.title, { x: 0.85, y: 0.45, w: 11.9, h: 0.85, fontFace: FONT, fontSize: 30, bold: true, color: COLORS.ink, valign: 'middle', fit: 'shrink', margin: 0 });
    const top = 1.55, bottom = SH - 0.8;
    let tableRows = sl.table ? sl.table.slice(0, 11) : null;
    const tableH = tableRows ? Math.min((tableRows.length <= 7 ? 0.42 : 0.34) * (tableRows.length + (sl.table.length > tableRows.length ? 1 : 0)), 4.2) : 0;
    if (sl.bullets.length) {
      const bh = (tableRows ? bottom - top - tableH - 0.2 : bottom - top);
      s.addText(sl.bullets.map((b) => ({ text: b, options: { bullet: { indent: 18 }, paraSpaceAfter: 6 } })), {
        x: 0.6, y: top, w: 12.1, h: Math.max(bh, 0.8), fontFace: FONT, fontSize: tableRows ? 16 : 20, color: COLORS.ink,
        valign: 'top', fit: 'shrink', margin: 4,
      });
    }
    if (tableRows) {
      const extra = sl.table.length - tableRows.length;
      if (extra > 0) tableRows = [...tableRows, [`… mais ${extra} linha(s) no documento`, ...Array(tableRows[0].length - 1).fill('')]];
      const body = tableRows.slice(1);
      const numCol = tableRows[0].map((_, c) => body.length > 0 && body.filter((r) => parsePtNumber(r[c])).length >= body.length / 2);
      const rows = tableRows.map((r, ri) => r.map((cell, ci) => ({
        text: String(cell),
        options: {
          align: numCol[ci] && (ri === 0 || parsePtNumber(cell)) ? 'right' : 'left',
          ...(ri === 0
            ? { bold: true, color: COLORS.white, fill: { color: COLORS.brand } }
            : { color: COLORS.ink, fill: { color: ri % 2 === 0 ? COLORS.bg : COLORS.white } }),
        },
      })));
      s.addTable(rows, {
        x: 0.6, y: sl.bullets.length ? bottom - tableH : top, w: 12.1, fontFace: FONT, fontSize: tableRows.length <= 7 ? 14 : 12,
        border: { type: 'solid', pt: 0.75, color: COLORS.border }, valign: 'middle', margin: 0.06, rowH: tableRows.length <= 7 ? 0.42 : 0.34,
      });
    }
    if (sl.narration) s.addNotes(sl.narration);
    progress(onProgress, `Montando slide ${i + 2} de ${total}…`, { value: 0.1 + 0.7 * ((i + 1) / slides.length) });
  });

  const blob = await p.write({ outputType: 'blob', compression: true });
  downloadBlob(blob, safeFileName(doc.title) + '.pptx');
  progress(onProgress, `Apresentação baixada (${total} slides).`, { value: 1, kind: 'ok' });
}
