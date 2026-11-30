// Desenho de slides 1280×720 em canvas (mesmo visual do .pptx): faixa verde, título, tópicos, tabela simples,
// número do slide e assinatura textual da equipe.

export const W = 1280, H = 720;
const C = {
  brand: '#84BD00', green: '#5F8A00', greenDark: '#3A5200', ink: '#1C2630', muted: '#5F6B79',
  border: '#D4DCE3', bg: '#F7F9FB', white: '#FFFFFF', zebra: '#F3F8E8',
};
const FONT = 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
const font = (px, weight = 400) => `${weight} ${px}px ${FONT}`;

function wrap(ctx, text, maxW) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const w of words) {
    const t = line ? line + ' ' + w : w;
    if (ctx.measureText(t).width <= maxW || !line) line = t;
    else { lines.push(line); line = w; }
  }
  if (line) lines.push(line);
  // palavra única maior que a largura: corta
  return lines.map((l) => fit(ctx, l, maxW));
}
function fit(ctx, text, maxW) {
  let s = String(text);
  if (ctx.measureText(s).width <= maxW) return s;
  while (s.length > 1 && ctx.measureText(s + '…').width > maxW) s = s.slice(0, -1);
  return s.trimEnd() + '…';
}

function frame(ctx, index, total) {
  ctx.fillStyle = C.white; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = C.brand; ctx.fillRect(0, 0, W, 16);       // faixa superior
  ctx.fillStyle = C.bg; ctx.fillRect(0, H - 56, W, 56);     // rodapé
  ctx.fillStyle = C.border; ctx.fillRect(0, H - 57, W, 1);
  // assinatura da equipe
  ctx.fillStyle = C.brand; ctx.fillRect(48, H - 38, 20, 20);
  ctx.fillStyle = C.white; ctx.font = font(13, 800); ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
  ctx.fillText('L', 58, H - 27);
  ctx.textAlign = 'left'; ctx.fillStyle = C.greenDark; ctx.font = font(15, 700);
  ctx.fillText('EQUIPE LOGÍSTICA', 78, H - 28);
  const w1 = ctx.measureText('EQUIPE LOGÍSTICA').width;
  ctx.fillStyle = C.muted; ctx.font = font(15, 400);
  ctx.fillText('· Suprimentos & Planejamento', 78 + w1 + 8, H - 28);
  if (total) {
    ctx.textAlign = 'right'; ctx.fillStyle = C.muted; ctx.font = font(15, 600);
    ctx.fillText(`${index} / ${total}`, W - 48, H - 28);
  }
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
}

export function drawCover(ctx, { title, status, date }, total) {
  frame(ctx, 1, total);
  ctx.fillStyle = C.brand; ctx.fillRect(0, 16, 24, H - 72);  // faixa lateral da capa
  ctx.fillStyle = C.green; ctx.font = font(20, 700);
  ctx.fillText('DOCUMENTO DA EQUIPE', 96, 190);
  ctx.fillStyle = C.ink; ctx.font = font(54, 800);
  const lines = wrap(ctx, title || 'Documento', W - 200).slice(0, 3);
  let y = 270;
  lines.forEach((l) => { ctx.fillText(l, 96, y); y += 66; });
  ctx.fillStyle = C.brand; ctx.fillRect(96, y - 18, 120, 6);
  y += 40;
  if (status) {
    const approved = /aprovado/i.test(status);
    ctx.font = font(22, 700);
    const label = fit(ctx, status, W - 260);
    const tw = ctx.measureText(label).width;
    ctx.fillStyle = approved ? '#E8F4DF' : '#FBF1DF';
    roundRect(ctx, 96, y - 30, tw + 32, 44, 10); ctx.fill();
    ctx.fillStyle = approved ? '#2E6B2E' : '#7A5412';
    ctx.fillText(label, 112, y);
    y += 56;
  }
  if (date && !String(status || '').includes(date)) { ctx.fillStyle = C.muted; ctx.font = font(22, 400); ctx.fillText(date, 96, y + 8); }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

export function drawSlide(ctx, slide, index, total) {
  frame(ctx, index, total);
  const X = 64, MAXW = W - 128;
  // título
  ctx.fillStyle = C.brand; ctx.fillRect(X, 60, 8, 52);
  ctx.fillStyle = C.ink; ctx.font = font(40, 800);
  const tl = wrap(ctx, slide.title || '', MAXW - 24).slice(0, 2);
  let y = 100;
  tl.forEach((l) => { ctx.fillText(l, X + 24, y); y += 48; });
  y += 20;
  const bottom = H - 80;
  const table = slide.table && slide.table.length ? slide.table : null;
  const bullets = slide.bullets || [];
  const tableH = table ? Math.min(44 * Math.min(table.length, 7) , 320) : 0;
  const bulletLimit = table ? bottom - tableH - 24 : bottom;
  // tópicos
  let size = bullets.length > 6 || table ? 24 : 28;
  ctx.font = font(size, 400);
  for (const b of bullets) {
    const lines = wrap(ctx, b, MAXW - 40);
    if (y + size * 1.35 > bulletLimit) {
      ctx.fillStyle = C.muted; ctx.fillText('…', X + 40, y); y += size * 1.35; break;
    }
    ctx.fillStyle = C.brand; ctx.beginPath(); ctx.arc(X + 10, y - size * 0.33, 6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = C.ink;
    for (const l of lines) {
      if (y + size * 1.35 > bulletLimit) break;
      ctx.fillText(l, X + 40, y); y += size * 1.35;
    }
    y += size * 0.35;
  }
  if (table) drawTable(ctx, table, X, bullets.length ? Math.min(y + 4, bottom - 2 * 44) : y, MAXW, bottom);
}

function drawTable(ctx, rows, x, y, w, bottom) {
  const ncol = rows[0].length;
  const maxRows = Math.max(2, Math.floor((bottom - y) / 44));
  const cut = rows.length > maxRows;
  const shown = cut ? rows.slice(0, maxRows - 1) : rows.slice();
  const extra = rows.length - shown.length;
  if (cut) shown.push([`… mais ${extra} linha(s) no documento`, ...Array(ncol - 1).fill('')]);
  ctx.font = font(18, 400);
  const lens = Array.from({ length: ncol }, (_, c) => Math.max(...shown.map((r) => Math.min(420, ctx.measureText(String(r[c] || '')).width))) + 32);
  const sum = lens.reduce((a, b) => a + b, 0);
  const cw = lens.map((l) => (l / sum) * w);
  const rh = Math.min(44, (bottom - y) / shown.length);
  const NUM = /^[-−(]?\s*(R\$\s*)?[\d.]+(,\d+)?\s*%?\)?$/;
  const body = shown.slice(1).filter((r) => !String(r[0]).startsWith('… mais'));
  const numCol = Array.from({ length: ncol }, (_, c) => body.length > 0 && body.filter((r) => NUM.test(String(r[c] || '').trim())).length >= body.length / 2);
  shown.forEach((r, ri) => {
    let cx = x;
    const head = ri === 0;
    ctx.fillStyle = head ? C.brand : (ri % 2 === 0 ? C.bg : C.white);
    ctx.fillRect(x, y, w, rh);
    r.forEach((cell, ci) => {
      ctx.font = font(18, head ? 700 : 400);
      ctx.fillStyle = head ? C.white : C.ink;
      const num = numCol[ci] && (head || NUM.test(String(cell).trim()));
      const text = fit(ctx, String(cell || ''), cw[ci] - 24);
      ctx.textAlign = num ? 'right' : 'left';
      ctx.fillText(text, num ? cx + cw[ci] - 12 : cx + 12, y + rh / 2 + 6);
      cx += cw[ci];
    });
    ctx.textAlign = 'left';
    ctx.fillStyle = C.border; ctx.fillRect(x, y + rh - 1, w, 1);
    y += rh;
  });
}

export function drawProgress(ctx, frac) {
  ctx.fillStyle = C.border; ctx.fillRect(0, H - 60, W, 3);
  ctx.fillStyle = C.brand; ctx.fillRect(0, H - 60, Math.max(0, Math.min(1, frac)) * W, 3);
}
