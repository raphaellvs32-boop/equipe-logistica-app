// Word (.docx real) com os estilos do design system.
import { parseMd, inlineSegments, inlineText, extractCover } from '../markdown.js';
import { COLORS, TEAM, vendorUrl, downloadBlob, safeFileName, progress } from './util.js';

let docxLib = null;
async function loadDocx() {
  if (!docxLib) docxLib = import(vendorUrl('docx-9.5.1.mjs')).catch((e) => { docxLib = null; throw e; });
  return docxLib;
}

const FONT = 'Calibri';
const PAGE_W = 11906, MARGIN = 1134; // A4, margens de 2 cm (em twips)
const CONTENT_W = PAGE_W - 2 * MARGIN;

export async function exportWord(doc, md, { onProgress } = {}) {
  progress(onProgress, 'Preparando o arquivo Word…', { value: 0.1 });
  let D;
  try { D = await loadDocx(); } catch (e) {
    throw new Error('Não foi possível carregar o gerador de Word. Verifique a conexão e tente de novo.');
  }
  const {
    Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell, WidthType, ShadingType,
    BorderStyle, Header, Footer, AlignmentType, PageNumber, LevelFormat, ExternalHyperlink, TableLayoutType,
  } = D;

  const title = doc.title || extractCover(md).title || 'Documento';
  const runs = (text, base = {}) => inlineSegments(text).map((s) => {
    const r = new TextRun({
      text: s.text, bold: s.bold || base.bold, italics: s.italic || base.italics, color: base.color,
      font: s.code ? 'Consolas' : undefined, shading: s.code ? { type: ShadingType.CLEAR, color: 'auto', fill: 'EEF2F5' } : undefined,
      size: base.size, style: s.href ? 'Hyperlink' : undefined,
    });
    return s.href ? new ExternalHyperlink({ link: s.href, children: [r] }) : r;
  });
  const border = (color = COLORS.border, size = 4) => ({ style: BorderStyle.SINGLE, size, color });

  let olInstance = 0;
  const children = [];
  for (const b of parseMd(md)) {
    if (b.type === 'h') {
      const lv = Math.min(b.level, 4);
      children.push(new Paragraph({ heading: HeadingLevel['HEADING_' + lv], children: runs(b.text) }));
    } else if (b.type === 'p') {
      children.push(new Paragraph({ children: runs(b.text) }));
    } else if (b.type === 'ul') {
      b.items.forEach((it) => children.push(new Paragraph({ numbering: { reference: 'bolinhas', level: 0 }, children: runs(it) })));
    } else if (b.type === 'ol') {
      olInstance++;
      b.items.forEach((it) => children.push(new Paragraph({ numbering: { reference: 'numeros', level: 0, instance: olInstance }, children: runs(it) })));
    } else if (b.type === 'quote') {
      b.text.split('\n').forEach((ln) => children.push(new Paragraph({
        style: 'Citacao', children: runs(ln),
      })));
    } else if (b.type === 'hr') {
      children.push(new Paragraph({ border: { bottom: border(COLORS.border, 6) }, children: [] }));
    } else if (b.type === 'code') {
      b.text.split('\n').forEach((ln) => children.push(new Paragraph({
        shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'EEF2F5' }, spacing: { after: 0 },
        children: [new TextRun({ text: ln || ' ', font: 'Consolas', size: 20 })],
      })));
      children.push(new Paragraph({ children: [] }));
    } else if (b.type === 'table' && b.rows.length) {
      const ncol = b.rows[0].length;
      const lens = Array.from({ length: ncol }, (_, c) => Math.max(4, ...b.rows.map((r) => Math.min(40, inlineText(r[c] || '').length))));
      const total = lens.reduce((a, x) => a + x, 0);
      const widths = lens.map((l) => Math.max(900, Math.round((CONTENT_W * l) / total)));
      const scale = CONTENT_W / widths.reduce((a, x) => a + x, 0);
      const colW = widths.map((w) => Math.floor(w * scale));
      const rows = b.rows.map((r, ri) => new TableRow({
        tableHeader: ri === 0,
        cantSplit: true,
        children: r.map((cell, ci) => new TableCell({
          width: { size: colW[ci], type: WidthType.DXA },
          shading: ri === 0
            ? { type: ShadingType.CLEAR, color: 'auto', fill: COLORS.brand }
            : (ri % 2 === 0 ? { type: ShadingType.CLEAR, color: 'auto', fill: COLORS.bg } : undefined),
          margins: { top: 60, bottom: 60, left: 100, right: 100 },
          children: [new Paragraph({
            spacing: { after: 0 },
            children: ri === 0 ? runs(cell, { bold: true, color: COLORS.white }) : runs(cell, { size: 20 }),
          })],
        })),
      }));
      children.push(new Table({
        width: { size: CONTENT_W, type: WidthType.DXA }, columnWidths: colW, layout: TableLayoutType.FIXED, rows,
        borders: {
          top: border(), bottom: border(), left: border(), right: border(), insideHorizontal: border(), insideVertical: border(),
        },
      }));
      children.push(new Paragraph({ spacing: { after: 120 }, children: [] }));
    }
  }

  const document = new Document({
    creator: TEAM, title, description: 'Documento exportado do portal da equipe',
    styles: {
      default: {
        document: { run: { font: FONT, size: 22, color: COLORS.ink }, paragraph: { spacing: { after: 120, line: 276 } } },
      },
      paragraphStyles: [
        {
          id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true,
          run: { font: FONT, size: 36, bold: true, color: COLORS.greenDark },
          paragraph: { spacing: { before: 240, after: 200 }, border: { bottom: { style: BorderStyle.SINGLE, size: 18, color: COLORS.brand, space: 4 } }, keepNext: true },
        },
        {
          id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true,
          run: { font: FONT, size: 28, bold: true, color: COLORS.green },
          paragraph: { spacing: { before: 320, after: 120 }, border: { left: { style: BorderStyle.SINGLE, size: 24, color: COLORS.brand, space: 6 } }, keepNext: true },
        },
        {
          id: 'Heading3', name: 'Heading 3', basedOn: 'Normal', next: 'Normal', quickFormat: true,
          run: { font: FONT, size: 24, bold: true, color: COLORS.green }, paragraph: { spacing: { before: 240, after: 80 }, keepNext: true },
        },
        {
          id: 'Heading4', name: 'Heading 4', basedOn: 'Normal', next: 'Normal', quickFormat: true,
          run: { font: FONT, size: 22, bold: true, color: COLORS.greenDark }, paragraph: { spacing: { before: 200, after: 80 }, keepNext: true },
        },
        {
          id: 'Citacao', name: 'Citação da equipe', basedOn: 'Normal', next: 'Normal', quickFormat: true,
          run: { italics: true, color: '3A4652' },
          paragraph: {
            indent: { left: 360 }, spacing: { before: 60, after: 60 },
            border: { left: { style: BorderStyle.SINGLE, size: 24, color: COLORS.brand, space: 8 } },
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: COLORS.zebra },
          },
        },
      ],
    },
    numbering: {
      config: [
        {
          reference: 'bolinhas',
          levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 270 } }, run: { color: COLORS.green } } }],
        },
        {
          reference: 'numeros',
          levels: [{ level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 360 } } } }],
        },
      ],
    },
    sections: [{
      properties: { page: { size: { width: PAGE_W, height: 16838 }, margin: { top: 1134, bottom: 1134, left: MARGIN, right: MARGIN, header: 567, footer: 567 } } },
      headers: {
        default: new Header({
          children: [new Paragraph({
            alignment: AlignmentType.RIGHT,
            border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: COLORS.brand, space: 4 } },
            children: [new TextRun({ text: title, size: 18, color: COLORS.muted })],
          })],
        }),
      },
      footers: {
        default: new Footer({
          children: [new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              new TextRun({ text: TEAM + '   ·   ', size: 16, color: COLORS.muted }),
              new TextRun({ children: ['Página ', PageNumber.CURRENT, ' de ', PageNumber.TOTAL_PAGES], size: 16, color: COLORS.muted }),
            ],
          })],
        }),
      },
      children: children.length ? children : [new Paragraph({ children: [new TextRun(title)] })],
    }],
  });

  progress(onProgress, 'Montando o arquivo Word…', { value: 0.6 });
  const blob = await Packer.toBlob(document);
  downloadBlob(blob, safeFileName(doc.title) + '.docx');
  progress(onProgress, 'Arquivo Word baixado.', { value: 1, kind: 'ok' });
}
