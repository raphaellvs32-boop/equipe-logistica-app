// HTML completo (design system) e PDF pela janela de impressão do navegador.
import { mdToHtml, escapeHtml, extractCover, formatDateTimeBR } from '../markdown.js';
import { downloadBlob, safeFileName, progress, TEAM } from './util.js';

export const DOC_CSS = `
:root{color-scheme:light}
*{box-sizing:border-box}
body{margin:0;background:#F7F9FB;color:#1C2630;font:16px/1.6 Inter,system-ui,-apple-system,"Segoe UI",Calibri,Arial,sans-serif}
.page{max-width:860px;margin:32px auto;background:#fff;border:1px solid #D4DCE3;border-radius:12px;padding:40px 48px;box-shadow:0 1px 3px rgba(28,38,48,.06)}
.bar{display:flex;justify-content:space-between;align-items:center;gap:16px;font-size:13px;color:#5F6B79;border-bottom:4px solid #84BD00;padding-bottom:12px;margin-bottom:24px}
.bar b{color:#3A5200;letter-spacing:.02em}
h1{color:#3A5200;font-size:28px;line-height:1.25;margin:0 0 16px;padding-bottom:8px;border-bottom:3px solid #84BD00}
h2{color:#5F8A00;font-size:21px;margin:32px 0 12px;padding-left:12px;border-left:4px solid #84BD00}
h3{color:#5F8A00;font-size:17px;margin:24px 0 8px}
h4,h5,h6{color:#3A5200;font-size:15px;margin:20px 0 8px}
p{margin:0 0 12px}
ul,ol{margin:0 0 12px;padding-left:24px}
li{margin:4px 0}
a{color:#3A5200}
strong{color:#1C2630}
blockquote{margin:12px 0;padding:8px 16px;border-left:4px solid #84BD00;background:#F3F8E8;color:#3A4652;border-radius:0 8px 8px 0}
code{background:#EEF2F5;padding:1px 4px;border-radius:4px;font-size:.92em}
pre{background:#EEF2F5;padding:12px 16px;border-radius:8px;overflow:auto}
pre code{background:none;padding:0}
hr{border:0;border-top:1px solid #D4DCE3;margin:24px 0}
.tbl{overflow-x:auto;margin:12px 0 16px}
table{border-collapse:collapse;width:100%;font-size:14px}
th{background:#84BD00;color:#fff;font-weight:700;text-align:left}
th,td{border:1px solid #D4DCE3;padding:8px 12px;vertical-align:top}
tbody tr:nth-child(even) td{background:#F7F9FB}
.foot{margin-top:32px;padding-top:12px;border-top:1px solid #D4DCE3;font-size:12px;color:#5F6B79}
@media (max-width:640px){.page{margin:0;border-radius:0;padding:24px 16px}}
@media print{
  body{background:#fff;font-size:11pt}
  .page{margin:0;max-width:none;border:0;box-shadow:none;padding:0}
  h1,h2,h3{break-after:avoid}
  table,blockquote,pre{break-inside:avoid}
  th{-webkit-print-color-adjust:exact;print-color-adjust:exact}
  tbody tr:nth-child(even) td{-webkit-print-color-adjust:exact;print-color-adjust:exact}
  @page{margin:18mm 16mm}
}`;

export function buildHtml(doc, md) {
  const cover = extractCover(md);
  const title = doc.title || cover.title || 'Documento';
  const when = formatDateTimeBR(doc.approvedAt || doc.updatedAt || doc.createdAt);
  return `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title><style>${DOC_CSS}</style></head>
<body><main class="page">
<div class="bar"><b>${escapeHtml(TEAM)}</b><span>${escapeHtml(title)}</span></div>
${mdToHtml(md)}
<div class="foot">Gerado pelo portal em ${escapeHtml(formatDateTimeBR())} · versão de ${escapeHtml(when)}</div>
</main></body></html>`;
}

export function exportHtml(doc, md, { onProgress } = {}) {
  const html = buildHtml(doc, md);
  downloadBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), safeFileName(doc.title) + '.html');
  progress(onProgress, 'Arquivo HTML baixado.', { value: 1, kind: 'ok' });
}

// Deve ser chamado sem "await" antes, para o navegador não bloquear a janela.
export function exportPdf(doc, md, { onProgress } = {}) {
  const html = buildHtml(doc, md);
  let win = null;
  try { win = window.open('', '_blank'); } catch (e) { win = null; }
  if (!win) {
    downloadBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), safeFileName(doc.title) + '.html');
    progress(onProgress, 'O navegador bloqueou a janela de impressão. Baixamos o documento em HTML: abra o arquivo e use Imprimir → Salvar como PDF. Para gerar direto, permita pop-ups deste site.', { value: 1, kind: 'warn' });
    return;
  }
  const printer = '<script>window.addEventListener("load",function(){setTimeout(function(){window.focus();window.print();},300)});<\/script>';
  win.document.open();
  win.document.write(html.replace('</body>', printer + '</body>'));
  win.document.close();
  progress(onProgress, 'Janela de impressão aberta: escolha "Salvar como PDF".', { value: 1, kind: 'ok' });
}
