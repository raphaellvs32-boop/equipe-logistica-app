// Anexos do pedido: até 3 arquivos (PDF/TXT/CSV/MD) em base64; .xlsx vira CSV no navegador via SheetJS, se disponível.

export const MAX_FILES = 3;
export const MAX_BYTES = 4 * 1024 * 1024;
const TYPES = { pdf: 'application/pdf', txt: 'text/plain', csv: 'text/csv', md: 'text/markdown', markdown: 'text/markdown' };
const SHEETJS_CANDIDATES = ['xlsx.full.min.js', 'xlsx.mini.min.js', 'xlsx.min.js', 'xlsx.js'];

const ext = (name) => (String(name).toLowerCase().match(/\.([a-z0-9]+)$/) || [])[1] || '';

function b64FromBytes(bytes) {
  let s = '';
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
  return btoa(s);
}
const b64FromText = (t) => b64FromBytes(new TextEncoder().encode(t));

let xlsxP = null;
/** Carrega SheetJS de vendor/export/xlsx*.js (UMD → window.XLSX). Resolve null se não existir. */
export function loadSheetJS() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  if (!xlsxP) {
    xlsxP = (async () => {
      for (const f of SHEETJS_CANDIDATES) {
        const url = new URL('../../vendor/export/' + f, import.meta.url).href;
        try {
          const r = await fetch(url, { method: 'HEAD' });
          if (!r.ok) continue;
          await new Promise((res, rej) => {
            const s = document.createElement('script');
            s.src = url; s.onload = res; s.onerror = rej;
            document.head.append(s);
          });
          if (window.XLSX) return window.XLSX;
        } catch { /* tenta o próximo */ }
      }
      return null;
    })();
  }
  return xlsxP;
}

/**
 * Converte File[] em anexos do §8 ({ name, mediaType, data }).
 * Lança Error com mensagem em PT-BR quando algum arquivo não pode ser aceito.
 */
export async function toAttachments(files) {
  const out = [];
  for (const f of files) {
    const e = ext(f.name);
    if (f.size > MAX_BYTES) throw new Error(`“${f.name}” passa de 4 MB.`);
    if (e === 'xlsx' || e === 'xls') {
      const XLSX = await loadSheetJS();
      if (!XLSX) throw new Error(`Planilhas Excel não podem ser enviadas neste navegador agora. Salve “${f.name}” como CSV e anexe de novo.`);
      const wb = XLSX.read(new Uint8Array(await f.arrayBuffer()), { type: 'array' });
      const base = f.name.replace(/\.[^.]+$/, '');
      const sheets = wb.SheetNames.filter((n) => wb.Sheets[n]);
      for (const n of sheets) {
        const csv = XLSX.utils.sheet_to_csv(wb.Sheets[n]);
        if (!csv.trim()) continue;
        out.push({ name: sheets.length > 1 ? `${base} - ${n}.csv` : `${base}.csv`, mediaType: 'text/csv', data: b64FromText(csv) });
      }
      continue;
    }
    const type = TYPES[e];
    if (!type) throw new Error(`“${f.name}” não é aceito. Use PDF, TXT, CSV, MD ou XLSX.`);
    out.push({ name: f.name, mediaType: type, data: b64FromBytes(new Uint8Array(await f.arrayBuffer())) });
  }
  if (out.length > MAX_FILES) throw new Error(`No máximo ${MAX_FILES} anexos por pedido (cada aba de planilha conta como um).`);
  return out;
}

export function fmtSize(n) {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return Math.round(n / 1024) + ' KB';
  return (n / 1024 / 1024).toFixed(1).replace('.', ',') + ' MB';
}
