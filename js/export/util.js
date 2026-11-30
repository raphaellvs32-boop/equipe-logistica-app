// Utilidades comuns da exportação: cores, nomes de arquivo, download, carregamento de bibliotecas, números pt-BR.

export const COLORS = {
  brand: '84BD00', green: '5F8A00', greenDark: '3A5200', ink: '1C2630', muted: '5F6B79',
  border: 'D4DCE3', bg: 'F7F9FB', white: 'FFFFFF', zebra: 'F3F8E8',
};
export const TEAM = 'Equipe Logística · Suprimentos & Planejamento';

// Endereço base dos arquivos de terceiros (relativo a este módulo).
const VENDOR = new URL('../../vendor/export/', import.meta.url);
export const vendorUrl = (file) => new URL(file, VENDOR).href;

const scriptCache = new Map();
export function loadScript(file, globalName) {
  if (globalName && window[globalName]) return Promise.resolve(window[globalName]);
  if (!scriptCache.has(file)) {
    scriptCache.set(file, new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = vendorUrl(file);
      s.async = true;
      s.onload = () => (globalName && !window[globalName]
        ? reject(new Error('Componente de exportação carregado, mas não inicializou.'))
        : resolve(globalName ? window[globalName] : true));
      s.onerror = () => { scriptCache.delete(file); reject(new Error('Não foi possível carregar o componente de exportação. Verifique a conexão e tente de novo.')); };
      document.head.appendChild(s);
    }));
  }
  return scriptCache.get(file);
}

export function safeFileName(title, fallback = 'documento') {
  let s = String(title || '').normalize('NFC')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[\\/:*?"<>|#%{}^~[\]`]+/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/-{2,}/g, '-')
    .trim()
    .replace(/^[.\s-]+|[.\s-]+$/g, '');
  if (s.length > 80) s = s.slice(0, 80).replace(/[\s.-]+$/, '');
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(s)) s = '_' + s;
  return s || fallback;
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 60000);
}

// "1.234,56" → 1234.56 ; "12%" → 0.12 ; "R$ 1.234,00" → 1234 (com formato de exibição).
export function parsePtNumber(raw) {
  let s = String(raw == null ? '' : raw).trim().replace(/−/g, '-').replace(/ /g, ' ');
  if (!s) return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1).trim(); }
  if (s.startsWith('-')) { neg = !neg; s = s.slice(1).trim(); }
  let kind = 'num';
  if (/^R\$\s*/i.test(s)) { kind = 'brl'; s = s.replace(/^R\$\s*/i, ''); if (s.startsWith('-')) { neg = !neg; s = s.slice(1).trim(); } }
  else if (/\s*%$/.test(s)) { kind = 'pct'; s = s.replace(/\s*%$/, ''); }
  if (!/^(\d{1,3}(\.\d{3})+|\d+)(,\d+)?$/.test(s)) return null;
  if (kind === 'num' && /^0\d/.test(s)) return null; // códigos com zero à esquerda continuam texto
  const dec = (s.split(',')[1] || '').length;
  let v = Number(s.replace(/\./g, '').replace(',', '.'));
  if (!isFinite(v)) return null;
  if (neg) v = -v;
  if (kind === 'pct') return { v: v / 100, z: dec ? '0.' + '0'.repeat(Math.min(dec, 4)) + '%' : '0%' };
  if (kind === 'brl') return { v, z: '"R$" #,##0.00;-"R$" #,##0.00' };
  const grouped = s.includes('.'); // sem separador de milhar (ex.: ano 2026) não força agrupamento
  const decs = dec ? '.' + '0'.repeat(Math.min(dec, 6)) : '';
  return { v, z: grouped ? '#,##0' + decs : (dec ? '0' + decs : 'General') };
}

export function progress(onProgress, message, extra = {}) {
  try { if (typeof onProgress === 'function') onProgress(message, extra); } catch (e) { /* a interface não deve quebrar a exportação */ }
}
