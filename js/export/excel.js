// Excel (.xlsx): uma aba por tabela, cabeçalho no verde da marca, números pt-BR convertidos em número.
import { parseMd, inlineText, extractCover } from '../markdown.js';
import { COLORS, loadScript, downloadBlob, safeFileName, parsePtNumber, progress } from './util.js';

export function sheetName(raw, used, fallback) {
  let s = String(raw || '').replace(/[\[\]:*?\/\\]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^'+|'+$/g, '').trim();
  if (!s || /^history$/i.test(s)) s = fallback;
  s = s.slice(0, 31).trim();
  let name = s, n = 2;
  while (used.has(name.toLowerCase())) {
    const suf = ` (${n++})`;
    name = s.slice(0, 31 - suf.length).trim() + suf;
  }
  used.add(name.toLowerCase());
  return name;
}

// Tabelas do documento com o título da seção mais próxima.
export function collectTables(md) {
  const out = [];
  let heading = '';
  for (const b of parseMd(md)) {
    if (b.type === 'h') heading = inlineText(b.text).replace(/^\d+(\.\d+)*[.)]?\s+/, '');
    else if (b.type === 'table' && b.rows.length) out.push({ heading, rows: b.rows.map((r) => r.map(inlineText)) });
  }
  return out;
}

const thin = { style: 'thin', color: { rgb: COLORS.border } };
const BORDER = { top: thin, bottom: thin, left: thin, right: thin };
const HEAD_STYLE = {
  fill: { patternType: 'solid', fgColor: { rgb: COLORS.brand } },
  font: { name: 'Calibri', sz: 11, bold: true, color: { rgb: COLORS.white } },
  alignment: { vertical: 'center', wrapText: true },
  border: BORDER,
};
const cellStyle = (zebra) => ({
  font: { name: 'Calibri', sz: 11, color: { rgb: COLORS.ink } },
  alignment: { vertical: 'top', wrapText: true },
  border: BORDER,
  ...(zebra ? { fill: { patternType: 'solid', fgColor: { rgb: COLORS.bg } } } : {}),
});

function tableSheet(XLSX, rows) {
  const ws = {};
  let maxC = 0;
  const widths = [];
  rows.forEach((r, ri) => {
    r.forEach((text, ci) => {
      const ref = XLSX.utils.encode_cell({ r: ri, c: ci });
      const num = ri > 0 ? parsePtNumber(text) : null;
      const cell = num ? { t: 'n', v: num.v, z: num.z } : { t: 's', v: text };
      cell.s = ri === 0 ? HEAD_STYLE : { ...cellStyle(ri % 2 === 0), ...(num ? { alignment: { horizontal: 'right', vertical: 'top' } } : {}) };
      ws[ref] = cell;
      widths[ci] = Math.max(widths[ci] || 8, Math.min(60, String(text).length + 2));
      maxC = Math.max(maxC, ci);
    });
  });
  const ref = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(rows.length - 1, 0), c: maxC } });
  ws['!ref'] = ref;
  ws['!cols'] = widths.map((w) => ({ wch: w }));
  ws['!rows'] = [{ hpt: 22 }];
  if (rows.length > 1) ws['!autofilter'] = { ref };
  return ws;
}

function documentSheet(XLSX, title, md) {
  const lines = String(md).replace(/\r\n?/g, '\n').split('\n');
  const ws = {};
  const put = (r, v, s) => { ws[XLSX.utils.encode_cell({ r, c: 0 })] = { t: 's', v, s }; };
  put(0, title, { ...HEAD_STYLE, font: { ...HEAD_STYLE.font, sz: 14 } });
  let r = 1;
  for (const ln of lines) {
    const m = ln.match(/^(#{1,6})\s+(.*)$/);
    const text = inlineText(m ? m[2] : ln.replace(/^\s*>\s?/, '').replace(/^\s*[-*+]\s+/, '• '));
    put(r++, text, m
      ? { font: { name: 'Calibri', sz: m[1].length <= 2 ? 13 : 11, bold: true, color: { rgb: COLORS.greenDark } } }
      : { font: { name: 'Calibri', sz: 11, color: { rgb: COLORS.ink } }, alignment: { wrapText: true, vertical: 'top' } });
  }
  ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: r - 1, c: 0 } });
  ws['!cols'] = [{ wch: 110 }];
  return ws;
}

export async function exportExcel(doc, md, { onProgress } = {}) {
  progress(onProgress, 'Preparando a planilha…', { value: 0.1 });
  let XLSX;
  try { XLSX = await loadScript('xlsx-js-style-1.2.0.js', 'XLSX'); } catch (e) {
    throw new Error('Não foi possível carregar o gerador de planilhas. Verifique a conexão e tente de novo.');
  }
  const title = doc.title || extractCover(md).title || 'Documento';
  const wb = XLSX.utils.book_new();
  wb.Props = { Title: title, Author: 'Equipe Logística' };
  const used = new Set();
  const tables = collectTables(md);
  tables.forEach((t, i) => {
    XLSX.utils.book_append_sheet(wb, tableSheet(XLSX, t.rows), sheetName(t.heading, used, `Tabela ${i + 1}`));
  });
  if (!tables.length) XLSX.utils.book_append_sheet(wb, documentSheet(XLSX, title, md), sheetName('Documento', used, 'Documento'));
  progress(onProgress, 'Montando a planilha…', { value: 0.6 });
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx', compression: true });
  downloadBlob(new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), safeFileName(doc.title) + '.xlsx');
  progress(onProgress, tables.length
    ? `Planilha baixada com ${tables.length} aba${tables.length > 1 ? 's' : ''}.`
    : 'Planilha baixada (o documento não tem tabelas; o texto foi para a aba "Documento").', { value: 1, kind: 'ok' });
}
