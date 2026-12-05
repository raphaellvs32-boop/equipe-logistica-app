// Motor pixel art — desenho em canvas 2D: personagens (esquema de avatar §3), móveis e pisos.
// Tudo é desenhado por código em retângulos de 1 px numa grade de 8 px (T).

export const T = 8;

let g = null;                                   // contexto 2D atual
export function useCtx(ctx) { const old = g; g = ctx; return old; }
export const R = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x | 0, y | 0, w, h); };

export function shade(hex, amt) {
  const n = parseInt(String(hex || '#888888').replace('#', ''), 16) || 0;
  const f = (v) => Math.max(0, Math.min(255, Math.round(v + amt * 255)));
  const r = f((n >> 16) & 255), gg = f((n >> 8) & 255), b = f(n & 255);
  return '#' + ((1 << 24) | (r << 16) | (gg << 8) | b).toString(16).slice(1);
}
export function luminance(hex) {
  const n = parseInt(String(hex).replace('#', ''), 16) || 0;
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
// bloco com profundidade: sombra projetada + luz no topo/esquerda + base escura (dá volume)
export function box3(x, y, w, h, base, hi, lo) {
  R(x + 1, y + 1, w, h, '#00000022');
  R(x, y, w, h, base);
  if (hi) { R(x, y, w, 1, hi); R(x, y, 1, h, hi); }
  if (lo) { R(x, y + h - 1, w, 1, lo); R(x + w - 1, y, 1, h, lo); }
}

// ------------------------------------------------------------------ avatar
const HEX = /^#[0-9a-f]{6}$/i;
const ENUM = {
  hairLength: ['buzz', 'short', 'medium', 'long'],
  hairType: ['straight', 'wavy', 'curly', 'coily', 'bun', 'ponytail'],
  top: ['shirt', 'tshirt', 'blouse', 'shirt_tie', 'blazer', 'dress'],
  bottom: ['pants', 'skirt'],
};
export const LOOK_DEFAULT = { skin: '#C68A5E', hairColor: '#241A14', hairLength: 'short', hairType: 'straight', top: 'shirt', topColor: '#84BD00', bottom: 'pants', bottomColor: '#2C313A', beard: false, glasses: false, headset: false };
export function normalizeLook(a) {
  const o = { ...LOOK_DEFAULT };
  if (!a || typeof a !== 'object') return o;
  for (const k of ['skin', 'hairColor', 'topColor', 'bottomColor']) if (HEX.test(a[k] || '')) o[k] = a[k];
  for (const k of Object.keys(ENUM)) if (ENUM[k].includes(a[k])) o[k] = a[k];
  for (const k of ['beard', 'glasses', 'headset']) o[k] = !!a[k];
  return o;
}

const SHOE = '#1C1420', EYE = '#2A1E1A', WHITE = '#FFFDF7', TIE = '#B5343A', LENS = '#9FD3E8', HEADSET = '#2B2F38';

/**
 * Personagem de 8×13 px com os pés em (px, py).
 * dir: 'down' (de frente) | 'up' (de costas) | 'left' | 'right'; seated: sentado (sem pernas); frame 0/1 (andando).
 */
export function drawPerson(look, px, py, { dir = 'down', seated = false, frame = 0 } = {}) {
  const l = look, x = Math.round(px) - 4, y = Math.round(py) - 13;
  const dress = l.top === 'dress', skirt = !dress && l.bottom === 'skirt';
  const hc = l.hair || l.hairColor, hd = shade(hc, -0.08);
  const tc = l.topColor, td = shade(tc, -0.16), tl = shade(tc, 0.12);
  const side = dir === 'left' || dir === 'right';
  // ---- rabo de cavalo / cabelo longo por trás (atrás do corpo quando de frente)
  if (dir === 'down' && l.hairType === 'ponytail' && l.hairLength !== 'buzz') R(x + 7, y + 3, 1, l.hairLength === 'long' ? 5 : 3, hd);
  // ---- pernas
  if (!seated) {
    R(x + 1, y + 12, 6, 2, '#00000033');
    const lo = frame ? 1 : 0;
    if (dress || skirt) {
      const c = dress ? tc : l.bottomColor;
      R(x + 1, y + 10, 6, 2, c); R(x + 1, y + 11, 6, 1, shade(c, -0.1));
      if (side) { R(x + 3, y + 12 - lo, 2, 1 + lo, l.skin); }
      else { R(x + 2, y + 12 - lo, 1, 1, l.skin); R(x + 5, y + 12, 1, 1 - lo + lo, l.skin); }
      R(x + 2 - (side ? -1 : 0), y + 12, 2, 1, SHOE); if (!side) R(x + 4, y + 12, 2, 1, SHOE);
    } else if (side) {
      R(x + 3, y + 10, 2, 3, l.bottomColor);
      if (frame) { R(x + (dir === 'right' ? 5 : 1), y + 11, 2, 1, l.bottomColor); R(x + (dir === 'right' ? 5 : 1), y + 12, 2, 1, SHOE); R(x + 3, y + 12, 2, 1, SHOE); }
      else R(x + 3, y + 12, 3, 1, SHOE);
    } else {
      R(x + 2, y + 10, 2, 3 - lo, l.bottomColor); R(x + 4, y + 10, 2, 2 + lo, l.bottomColor);
      R(x + 2, y + 12 - lo, 2, 1, SHOE); R(x + 4, y + 12, 2, 1, SHOE);
    }
  }
  // ---- tronco
  const bh = seated ? 4 : 5;
  R(x + 1, y + 6, 6, bh, tc);
  R(x + 1, y + 6 + bh - 1, 6, 1, td);
  if (dress && seated) R(x + 1, y + 9, 6, 1, td);
  // braços
  const arm = frame && !seated ? 1 : 0;
  if (side) {
    const ax = dir === 'right' ? x + 3 : x + 4;
    R(ax, y + 7 + arm, 1, 3, l.top === 'tshirt' ? l.skin : td); R(ax, y + 7 + arm, 1, 1, td); R(ax, y + 10 + arm, 1, 1, l.skin);
  } else if (l.top === 'tshirt') {
    R(x, y + 6, 1, 2, tc); R(x + 7, y + 6, 1, 2, tc);
    R(x, y + 8 + arm, 1, 2, l.skin); R(x + 7, y + 8 - arm, 1, 2, l.skin);
  } else {
    R(x, y + 6 + arm, 1, 4, td); R(x + 7, y + 6 - arm, 1, 4, td);
    R(x, y + 9 + arm, 1, 1, l.skin); R(x + 7, y + 9 - arm, 1, 1, l.skin);
  }
  // detalhes da roupa de frente
  if (dir === 'down') {
    switch (l.top) {
      case 'shirt': R(x + 2, y + 6, 4, 1, tl); R(x + 3, y + 6, 2, 1, l.skin); R(x + 4, y + 7, 1, bh - 2, td); break;
      case 'tshirt': R(x + 3, y + 6, 2, 1, l.skin); break;
      case 'blouse': R(x + 2, y + 6, 4, 1, l.skin); R(x + 3, y + 7, 2, 1, l.skin); R(x + 1, y + 6, 1, 1, tl); R(x + 6, y + 6, 1, 1, tl); break;
      case 'shirt_tie': R(x + 2, y + 6, 4, bh - 1, '#E9EEF2'); R(x + 1, y + 6, 1, bh - 1, tc); R(x + 6, y + 6, 1, bh - 1, tc); R(x + 3, y + 6, 2, 1, WHITE); R(x + 3, y + 7, 2, bh - 2, TIE); break;
      case 'blazer': R(x + 3, y + 6, 2, 3, WHITE); R(x + 2, y + 6, 1, 2, tl); R(x + 5, y + 6, 1, 2, tl); R(x + 4, y + 9, 1, 1, '#D9C66A'); break;
      case 'dress': R(x + 3, y + 6, 2, 1, l.skin); R(x + 1, y + 8, 6, 1, td); break;
    }
  } else if (side && (l.top === 'shirt_tie' || l.top === 'blazer')) {
    R(x + (dir === 'right' ? 5 : 2), y + 6, 1, 2, l.top === 'blazer' ? WHITE : TIE);
  }
  // ---- cabeça
  R(x + 1, y + 1, 6, 5, l.skin);
  R(x + 1, y + 5, 6, 1, shade(l.skin, -0.08));
  const len = l.hairLength, type = l.hairType;
  const big = (type === 'curly' || type === 'coily') && len !== 'buzz';
  const vol = !big ? 0 : type === 'coily' ? 2 : 1;
  const down = len === 'long' ? 6 : len === 'medium' ? 3 : len === 'short' ? 1 : 0;
  if (dir === 'up') {
    R(x + 1, y, 6, len === 'buzz' ? 4 : 5, hc);
    if (len === 'buzz') R(x + 1, y + 4, 6, 1, shade(l.skin, -0.05));
    if (big) { R(x + 1, y - vol, 6, 1, hc); R(x + 1 - vol, y - vol + 1, 6 + vol * 2, 4 + vol, hc); }
    if (down > 1 && type !== 'bun' && type !== 'ponytail') R(x + 1, y + 5, 6, down - 1, hc);
    if (type === 'wavy' && down > 1) { R(x + 1, y + 4 + down, 1, 1, hd); R(x + 6, y + 4 + down, 1, 1, hd); }
    if (type === 'ponytail' && len !== 'buzz') R(x + 3, y + 5, 2, len === 'long' ? 4 : 3, hd);
    if (type === 'bun') R(x + 3, y - 1, 2, 2, hd);
  } else {
    // franja / topo
    if (len === 'buzz') R(x + 1, y, 6, 1, hc);
    else { R(x + 1, y, 6, 2, hc); if (type === 'wavy') R(x + 2, y + 2, 1, 1, hc); }
    if (big) {
      R(x + 1, y - vol, 6, 1, hc);
      if (vol === 2) R(x, y - 1, 8, 1, hc);
      R(x + 1 - vol, y, 6 + vol * 2, 2, hc);
      const sideH = 2 + (down > 1 ? down - 1 : 0);
      if (!side) { R(x + 1 - vol, y + 2, vol, sideH, hc); R(x + 7, y + 2, vol, sideH, hc); }
    }
    if (type === 'bun') R(x + 3, y - 2, 2, 2, hd);
    if (side) {
      // nuca e lateral
      const back = dir === 'right' ? x + 1 : x + 5;
      R(back, y + 1, 2, len === 'buzz' ? 1 : 2 + Math.min(down, 4), hc);
      if (type === 'ponytail' && len !== 'buzz') R(dir === 'right' ? x : x + 7, y + 2, 1, len === 'long' ? 5 : 3, hd);
      const e = dir === 'right' ? 5 : 2;
      R(x + e, y + 3, 1, 1, EYE);
      if (l.glasses) { R(x + e - 1, y + 3, 2, 1, EYE); R(x + e, y + 3, 1, 1, LENS); }
      if (l.beard) R(x + (dir === 'right' ? 3 : 1), y + 5, 4, 1, hc);
    } else {
      // de frente: laterais conforme comprimento
      if (down && type !== 'bun' && type !== 'ponytail') { R(x + 1, y + 2, 1, down, hc); R(x + 6, y + 2, 1, down, hc); if (down > 4) { R(x, y + 3, 1, down - 2, hd); R(x + 7, y + 3, 1, down - 2, hd); } }
      else if ((type === 'bun' || type === 'ponytail') && len !== 'buzz') { R(x + 1, y + 2, 1, 1, hc); R(x + 6, y + 2, 1, 1, hc); }
      if (type === 'wavy' && down > 2) { R(x, y + 2 + down - 1, 1, 1, hc); R(x + 7, y + 2 + down - 1, 1, 1, hc); }
      R(x + 2, y + 3, 1, 1, EYE); R(x + 5, y + 3, 1, 1, EYE);
      if (l.glasses) { R(x + 1, y + 3, 6, 1, EYE); R(x + 2, y + 3, 1, 1, LENS); R(x + 5, y + 3, 1, 1, LENS); }
      if (l.beard) { R(x + 2, y + 5, 4, 1, hc); R(x + 1, y + 4, 1, 1, hc); R(x + 6, y + 4, 1, 1, hc); }
      else R(x + 3, y + 5, 2, 1, shade(l.skin, -0.18));
    }
  }
  if (l.headset) {
    R(x, y + 2, 1, 2, HEADSET); R(x + 7, y + 2, 1, 2, HEADSET); R(x + 1, y - 1 - (big ? vol : 0), 6, 1, HEADSET);
    if (dir === 'down') R(x + 6, y + 4, 1, 2, HEADSET), R(x + 5, y + 5, 1, 1, '#84BD00');
  }
}

/** Retrato (cabeça e tronco, de frente) num canvas de 12×14 px; amplie por CSS com image-rendering: pixelated. */
export function drawAvatarPortrait(avatar, canvas) {
  if (!canvas || !canvas.getContext) return canvas;
  canvas.width = 12; canvas.height = 14;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 12, 14);
  const old = useCtx(ctx);
  try { drawPerson(normalizeLook(avatar), 6, 15, { dir: 'down', seated: true }); } finally { useCtx(old); }
  return canvas;
}

// ------------------------------------------------------------------ pisos e paredes
// Clima claro: madeira quente nas salas de trabalho, pedra fria em recepção/portaria/copa/depósito.
export const FLOOR_STYLE = {
  wood: ['#E3B788', '#D7A775'], warm: ['#E3B788', '#D7A775'], dark: ['#CF9D66', '#C18D57'],
  blue: ['#E0B488', '#D4A679'], green: ['#E2B986', '#D6AB78'], grey: ['#DCB68E', '#D0A880'],
  lilac: ['#E0B78E', '#D4A980'], teal: ['#DEB88E', '#D2AA80'], rose: ['#E4B98E', '#D8AB80'], mint: ['#E1B98C', '#D5AB7E'],
  concrete: ['#CDC6B6', '#BFB7A6'], stone: ['#D8CFBD', '#CAC1AE'], hall: ['#DED3BF', '#D0C4AE'],
  terrace: ['#86B35E', '#79A553'],
};
const WOOD_T = new Set(['wood', 'warm', 'dark', 'blue', 'green', 'grey', 'lilac', 'teal', 'rose', 'mint']);
const TILE_T = new Set(['concrete', 'stone', 'hall']);

export function drawFloorTile(t, x, y) {
  const X = x * T, Y = y * T;
  const [a, b] = FLOOR_STYLE[t] || FLOOR_STYLE.hall;
  R(X, Y, T, T, a);
  if (WOOD_T.has(t)) {
    R(X, Y + 7, T, 1, shade(a, -0.10));                         // junta da tábua
    const gx = ((x * 7 + y * 5) % 4) * 2;
    R(X + gx, Y + 2, 1, 2, shade(a, -0.06)); R(X + ((gx + 4) % 8), Y + 5, 1, 2, shade(a, -0.06)); // veios
  } else if (TILE_T.has(t)) {
    R(X, Y + 7, T, 1, b); R(X + 7, Y, 1, T, b);                 // rejunte
  } else if (t === 'terrace') {
    if ((x + y) % 2) R(X + 2, Y + 2, 1, 1, b); R(X + 5, Y + 5, 1, 1, b);
  } else if ((x + y) % 2) R(X, Y, T, T, b);
}

export function drawWall(x, y, below, win) {
  const X = x * T, Y = y * T;
  R(X, Y, T, T, '#E3D8C4');                                     // parede creme
  R(X, Y, T, 1, '#F1E9D9'); R(X, Y, 1, T, '#EDE4D1');           // luz topo/esquerda
  R(X, Y + T - 1, T, 1, '#C2B393'); R(X + T - 1, Y, 1, T, '#C8B997'); // base/direita escura
  R(X + 1, Y + 1, T - 2, T - 2, '#D9CCB3');                     // miolo
  if (below) {                                                  // rodapé / janela voltados ao interior
    R(X, Y + 5, T, 3, win ? '#BFE0EE' : '#CBBD9E'); R(X, Y + 7, T, 1, win ? '#7FB2CF' : '#B0A07E');
    if (win) R(X + 3, Y + 5, 1, 3, '#EAF4F9');
  }
}

// ------------------------------------------------------------------ móveis
const BOOKS = ['#7A2E2E', '#27314A', '#2D6A4F', '#8A6A2A', '#4A3A5A', '#9C5361'];
export function drawObj(o, time = 0, extra = {}) {
  const X = o.x * T, Y = o.y * T, w = o.w * T, h = o.h * T;
  switch (o.k) {
    case 'rug': { const c = o.c || '#9C4F3E'; R(X + 1, Y + 2, w, h, '#0000001a'); R(X, Y, w, h, shade(c, -0.12)); R(X + 2, Y + 2, w - 4, h - 4, c); R(X + 4, Y + 4, w - 8, h - 8, shade(c, 0.12)); break; }
    case 'desk': {
      box3(X, Y + 1, w, 7, '#B47C45', '#C89056', '#8A5530');
      R(X + 4, Y - 3, 8, 6, '#D8CFC0'); R(X + 4, Y - 3, 8, 1, '#EFE9DF'); R(X + 5, Y - 2, 6, 3, '#1A1F27');
      const blink = ((time * 2 + o.x) | 0) % 3;
      R(X + 6, Y - 2, 2, 1, '#7FE0FF'); if (blink) R(X + 8, Y - 1, 2, 1, '#84BD00');
      R(X + 5, Y + 3, 6, 1, '#3A3A3A'); R(X + 13, Y + 2, 2, 2, WHITE);
      if (o.mug) R(X + 1, Y + 2, 2, 2, '#C0392B');
      break;
    }
    case 'bossdesk': box3(X, Y, w, 7, '#8A5A34', '#A8743C', '#5A3420'); R(X + 8, Y + 1, 8, 4, '#D8CFC0'); R(X + 8, Y + 1, 8, 1, '#EFE9DF'); R(X + 9, Y + 2, 6, 2, '#1A1F27'); R(X + 10, Y + 2, 2, 1, '#7FE0FF'); R(X + 2, Y + 2, 4, 3, WHITE); R(X + w - 5, Y + 2, 2, 2, '#84BD00'); break;
    case 'files': R(X + 2, Y + 1, 6, T, '#0000001a'); R(X + 1, Y, 6, T, '#9AA3AE'); R(X + 1, Y, 6, 1, '#B9C0C8'); R(X + 1, Y + 3, 6, 1, '#7A838E'); R(X + 3, Y + 1, 2, 1, '#5F6B79'); R(X + 3, Y + 5, 2, 1, '#5F6B79'); break;
    case 'printer': R(X + 1, Y + 2, w - 2, 6, '#0000001a'); R(X, Y + 1, w - 2, 6, '#D6D9DE'); R(X + 2, Y, 8, 2, WHITE); R(X, Y + 5, w - 2, 2, '#9AA3AE'); R(X + 10, Y + 2, 2, 1, '#84BD00'); break;
    case 'plant': R(X + 2, Y + 7, 5, 2, '#0000001f'); R(X + 2, Y + 4, 4, 4, '#A0522D'); R(X + 2, Y + 4, 4, 1, '#C06A3A'); R(X + 1, Y, 6, 5, '#3F8F5A'); R(X + 2, Y - 2, 4, 3, '#4FA86A'); R(X + 3, Y - 3, 2, 2, '#62BF7C'); R(X, Y + 2, 1, 3, '#3F8F5A'); R(X + 6, Y + 2, 1, 3, '#3F8F5A'); break;
    case 'board': // quadro branco com Curva S
      R(X, Y + 1, w, 6, '#F4F4F0'); R(X, Y + 6, w, 1, '#9AA3AE'); R(X, Y + 1, w, 1, '#B8C0C8');
      for (let i = 0; i < w - 4; i += 2) R(X + 2 + i, Y + 5 - Math.round(3 / (1 + Math.exp(-(i - (w - 4) / 2) / 3))), 2, 1, '#5F8A00');
      if (o.plan) for (let i = 0; i < w - 4; i += 2) R(X + 2 + i, Y + 5 - Math.round(3 / (1 + Math.exp(-(i - (w - 4) / 2 - 3) / 3))), 1, 1, '#C0566B');
      break;
    case 'bars': // quadro com barras (custos)
      R(X, Y + 1, w, 6, '#F4F4F0'); R(X, Y + 6, w, 1, '#9AA3AE');
      for (let i = 0; i < (w - 4) / 3; i++) { const hh = 1 + ((i * 7 + 3) % 4); R(X + 2 + i * 3, Y + 6 - hh, 2, hh, i % 2 ? '#5FA8A0' : '#D99A2B'); }
      break;
    case 'tv': { // telão (BI)
      R(X, Y + 1, w, 6, '#1C1C22'); R(X + 1, Y + 2, w - 2, 4, '#203848');
      const ph = (time * 0.7) % 1;
      for (let i = 0; i < (w - 4) / 2; i++) { const hh = 1 + (((i * 5 + 1) + (ph > 0.5 ? 1 : 0)) % 3); R(X + 2 + i * 2, Y + 6 - hh, 1, hh, ['#84BD00', '#D99A2B', '#7FC4E0'][i % 3]); }
      R(X + w - 7, Y + 3, 4, 1, '#C0566B');
      break;
    }
    case 'rack': for (let i = 0; i < o.w; i++) { R(X + i * T, Y, T, T, '#3D3D44'); R(X + i * T + 1, Y + 1, 6, 3, ['#B8864E', '#A8743C', '#C9955A'][(o.x + i) % 3]); R(X + i * T + 1, Y + 5, 6, 2, '#A8743C'); } R(X, Y, w, 1, '#E07B2A'); R(X, Y + 4, w, 1, '#E07B2A'); break;
    case 'boxes': box3(X, Y + 1, 7, 6, '#B8864E', '#C9955A', '#8A5530'); R(X + 2, Y - 2, 5, 4, '#C9955A'); R(X + 2, Y - 2, 5, 1, '#D9A86A'); break;
    case 'pallet': R(X, Y + 5, w, 2, '#A8743C'); R(X + 1, Y + 1, w - 2, 4, '#7FA6C9'); R(X + 1, Y + 1, w - 2, 1, '#9FC1DD'); break;
    case 'forklift': R(X + 1, Y + 2, 6, 5, '#E0B43A'); R(X + 2, Y, 3, 3, '#2B2F38'); R(X + 7, Y, 1, 7, '#5F6B79'); R(X + 1, Y + 7, 2, 1, SHOE); R(X + 5, Y + 7, 2, 1, SHOE); break;
    case 'counter': box3(X, Y, w, 7, '#CDBF9F', '#E0D4B8', '#A99A76'); R(X + 2, Y - 2, 5, 5, '#2B2F38'); R(X + 3, Y + 1, 3, 1, '#C0392B'); R(X + 11, Y + 1, 3, 3, WHITE); break;
    case 'vending': R(X, Y, T, h, '#C0392B'); R(X + 1, Y + 1, 5, 10, '#9FD3E8'); for (let i = 0; i < 4; i++) R(X + 2, Y + 2 + i * 2, 3, 1, ['#D99A2B', '#84BD00', '#7E6BB0', WHITE][i]); R(X + 6, Y + 3, 1, 4, '#2B2F38'); break;
    case 'cooler': R(X + 2, Y + 7, 5, 2, '#0000001f'); R(X + 1, Y + 2, 5, 6, '#EEF2F6'); R(X + 1, Y + 2, 1, 6, '#FFFFFF'); R(X + 1, Y - 1, 5, 4, '#6FC3E8'); R(X + 2, Y, 2, 2, '#BFE8FF'); R(X + 1, Y + 5, 5, 1, '#D9A76A'); break;
    case 'sofa': { const c = o.c || '#9A6A3F'; box3(X, Y, w, 8, c, shade(c, 0.1), shade(c, -0.16)); for (let i = 0; i < o.w; i++) R(X + i * T + 1, Y + 3, 6, 4, shade(c, 0.15)); break; }
    case 'armchair': { const c = o.c || '#9A6A3F'; box3(X, Y, 8, 8, c, shade(c, 0.12), shade(c, -0.16)); R(X + 2, Y + 3, 4, 4, shade(c, 0.16)); break; }
    case 'ctable': box3(X, Y + 1, w, 5, '#8A5A38', '#A8744C', '#5A3A22'); R(X + 4, Y + 2, w - 8, 2, '#D8CFC0'); break;
    case 'table':
      box3(X, Y, w, h, '#8A5A38', '#A8744C', '#5A3A22');
      for (let i = 1; i < o.w; i += 2) { R(X + i * T, Y - 3, 6, 3, '#2B313B'); R(X + i * T, Y + h, 6, 3, '#2B313B'); }
      if (o.papers) for (let i = 0; i < o.w; i += 2) R(X + i * T + 3, Y + 2, 3, 2, WHITE);
      break;
    case 'shelf': box3(X, Y, w, 8, '#5A3E28', '#7A5636', '#3A2818'); for (let i = 0; i < w - 2; i += 2) R(X + 1 + i, Y + 1, 2, 5, BOOKS[(i / 2 + o.x) % 6]); break;
    case 'reception': box3(X, Y, w, 7, '#B47C45', '#C89056', '#8A5530'); R(X, Y, w, 2, '#84BD00'); R(X + 4, Y + 3, 6, 2, '#1A1F27'); R(X + w - 8, Y + 3, 3, 2, WHITE); break;
    case 'planter': R(X, Y + 2, w, 6, '#8A5A38'); for (let i = 0; i < w; i += 3) { R(X + i + 1, Y - 1, 3, 4, '#3F8F5A'); R(X + i + 2, Y - 3, 2, 3, '#62BF7C'); } break;
    case 'bench': box3(X, Y + 2, w, 4, '#B97A45', '#C89056', '#8A5530'); break;
    case 'epi': // bancada com EPIs: capacetes, coletes, luvas
      R(X, Y + 1, w, 6, '#8A8F98'); R(X, Y + 6, w, 2, '#5F6B79'); R(X, Y + 1, w, 1, '#B9C0C8');
      for (let i = 0; i < o.w; i++) {
        const cx = X + i * T;
        if (i % 3 === 0) { R(cx + 1, Y - 1, 6, 3, '#F2C230'); R(cx + 1, Y + 2, 6, 1, '#C99A1A'); }
        else if (i % 3 === 1) { R(cx + 1, Y - 1, 5, 4, '#E8762B'); R(cx + 1, Y + 1, 5, 1, '#E8E2A0'); }
        else { R(cx + 2, Y, 2, 3, '#4F7FBF'); R(cx + 5, Y, 2, 3, '#4F7FBF'); }
      }
      break;
    case 'locker': R(X, Y, w, h, '#6B7A88'); for (let i = 0; i < o.w; i++) { R(X + i * T + 1, Y + 1, 6, h - 2, '#8494A3'); R(X + i * T + 5, Y + 3, 1, 2, '#2B2F38'); } break;
    case 'ext': R(X + 3, Y + 1, 3, 6, '#C0392B'); R(X + 3, Y, 2, 1, '#2B2F38'); R(X + 4, Y + 2, 1, 1, WHITE); break;
    case 'safe': R(X + 1, Y, 6, 8, '#3D4148'); R(X + 2, Y + 1, 4, 6, '#565C66'); R(X + 4, Y + 3, 2, 2, '#D9C66A'); break;
    case 'elev': {
      const op = extra.elevOpen || 0, half = (w - 6) / 2, slide = Math.round(op * (half - 1));
      R(X, Y, w, h, '#9AA3AE'); R(X + 3, Y + 2, w - 6, h - 2, '#3A3F48');
      if (op > 0.05) { R(X + 6, Y + 4, w - 12, h - 6, '#5A606B'); R(X + 6, Y + 4, w - 12, 1, '#F0E2CC'); }
      R(X + 3, Y + 2, half - slide, h - 2, '#C3CCD6'); R(X + 3 + half + slide, Y + 2, half - slide, h - 2, '#C3CCD6');
      R(X + 3 + half - slide - 1, Y + 2, 1, h - 2, '#7A838E'); R(X + 3 + half + slide, Y + 2, 1, h - 2, '#7A838E');
      R(X + w / 2 - 2, Y, 4, 1, op > 0.05 ? '#F2C230' : '#84BD00');
      break;
    }
    case 'door_main': { // porta de vidro da portaria (parede inferior)
      R(X - 4, Y, w + 8, T, '#4B3140'); R(X, Y, w, T, '#9FD3E8'); R(X + w / 2, Y, 1, T, '#5F8A00'); R(X, Y, w, 1, '#84BD00'); R(X, Y, 1, T, '#5F8A00'); R(X + w - 1, Y, 1, T, '#5F8A00');
      break;
    }
    case 'mat': R(X + 1, Y + 1, w - 2, h - 2, '#5F6B79'); R(X + 2, Y + 2, w - 4, h - 4, '#84BD00'); break;
  }
}
