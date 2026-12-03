// Avatar plano (vetor) a partir do esquema de avatar (docs/ARQUITETURA.md §3):
// círculo com fundo suave, rosto sem traços, cabelo em formas simples e ombros com a gola da roupa.
// Só usa valores validados (cores #RRGGBB e opções fixas), então o SVG gerado é seguro.

const HEX = /^#[0-9a-fA-F]{6}$/;
const pick = (v, ok, def) => (ok.includes(v) ? v : def);
const col = (v, def) => (HEX.test(v || '') ? v : def);

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const f = (c) => Math.max(0, Math.min(255, Math.round(c + amt * 255)));
  const r = f(n >> 16), g = f((n >> 8) & 255), b = f(n & 255);
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
}

// fundos suaves, escolhidos de forma estável pela "semente" (id)
const BACKS = ['#8FCBEB', '#EAD9CB', '#CFE3B0', '#D8CCEA', '#F3D3B8', '#BFDCD6'];
let uid = 0;
function backFor(seed) {
  let h = 0; for (const c of String(seed || '')) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return BACKS[h % BACKS.length];
}

export function avatarSVG(avatar = {}, { seed = '', back } = {}) {
  const a = {
    skin: col(avatar.skin, '#E0AC7E'),
    hair: col(avatar.hairColor, '#2B2B2B'),
    len: pick(avatar.hairLength, ['buzz', 'short', 'medium', 'long'], 'short'),
    type: pick(avatar.hairType, ['straight', 'wavy', 'curly', 'coily', 'bun', 'ponytail'], 'straight'),
    top: pick(avatar.top, ['shirt', 'tshirt', 'blouse', 'shirt_tie', 'blazer', 'dress'], 'shirt'),
    topColor: col(avatar.topColor, '#A8372E'),
    beard: avatar.beard === true, glasses: avatar.glasses === true, headset: avatar.headset === true,
  };
  const bg = col(back, backFor(seed || JSON.stringify(avatar)));
  const skinD = shade(a.skin, -0.12), hairL = shade(a.hair, 0.08), topD = shade(a.topColor, -0.16);
  const big = a.type === 'curly' || a.type === 'coily';
  const p = [];

  p.push(`<circle cx="50" cy="50" r="50" fill="${bg}"/>`);

  // ---- cabelo de trás (fica atrás da cabeça e dos ombros)
  if (a.len === 'long' || a.len === 'medium') {
    const bottom = a.len === 'long' ? 86 : 66;
    if (big) {
      const r = a.type === 'coily' ? 9 : 8;
      for (let y = 30; y <= bottom - 6; y += 9) for (const x of [28, 72]) p.push(`<circle cx="${x + (y % 18 ? 0 : (x < 50 ? -2 : 2))}" cy="${y}" r="${r}" fill="${a.hair}"/>`);
      p.push(`<rect x="30" y="28" width="40" height="${bottom - 34}" fill="${a.hair}"/>`);
    } else if (a.type === 'wavy') {
      p.push(`<path d="M29 40 C27 56 33 64 29 ${bottom - 8} C31 ${bottom} 40 ${bottom} 44 ${bottom - 6} L56 ${bottom - 6} C60 ${bottom} 69 ${bottom} 71 ${bottom - 8} C67 64 73 56 71 40 C70 22 30 22 29 40Z" fill="${a.hair}"/>`);
    } else if (a.type !== 'bun' && a.type !== 'ponytail') {
      p.push(`<path d="M30 42 C29 26 71 26 70 42 L71 ${bottom} C64 ${bottom + 3} 36 ${bottom + 3} 29 ${bottom} Z" fill="${a.hair}"/>`);
    }
  }
  if (a.type === 'ponytail') p.push(`<path d="M66 40 C80 44 78 62 70 70 C72 58 70 50 64 46 Z" fill="${a.hair}"/>`);

  // ---- ombros e roupa
  p.push(`<path d="M12 100 C12 80 28 71 50 71 C72 71 88 80 88 100 Z" fill="${a.topColor}"/>`);
  // pescoço
  p.push(`<path d="M42 56 L58 56 L58 72 C55 76 45 76 42 72 Z" fill="${skinD}"/>`);
  if (a.top === 'tshirt') {
    p.push(`<path d="M40 71 C42 79 58 79 60 71" fill="none" stroke="${topD}" stroke-width="3"/>`);
  } else if (a.top === 'blouse') {
    p.push(`<path d="M41 71 L50 82 L59 71 Z" fill="${skinD}"/><path d="M40 71 L50 83 L60 71" fill="none" stroke="${topD}" stroke-width="2.5"/>`);
  } else if (a.top === 'dress') {
    p.push(`<path d="M38 72 C40 82 60 82 62 72 Z" fill="${skinD}"/><path d="M37 72 C39 83 61 83 63 72" fill="none" stroke="${topD}" stroke-width="3"/>`);
  } else if (a.top === 'shirt') {
    p.push(`<path d="M40 70 L50 78 L46 84 Z" fill="${shade(a.topColor, 0.14)}"/><path d="M60 70 L50 78 L54 84 Z" fill="${shade(a.topColor, 0.14)}"/>`);
  } else if (a.top === 'shirt_tie' || a.top === 'blazer') {
    p.push(`<path d="M40 71 L50 79 L60 71 L58 100 L42 100 Z" fill="#F4F1EA"/>`);
    p.push(`<path d="M40 70 L50 79 L46 85 Z" fill="#FFFFFF"/><path d="M60 70 L50 79 L54 85 Z" fill="#FFFFFF"/>`);
    if (a.top === 'shirt_tie') p.push(`<path d="M48 79 L52 79 L54 96 L50 100 L46 96 Z" fill="#9C2F35"/>`);
    else p.push(`<path d="M36 74 L46 100 L40 100 L32 78 Z" fill="${topD}"/><path d="M64 74 L54 100 L60 100 L68 78 Z" fill="${topD}"/>`);
  }

  // ---- cabeça (rosto sem traços)
  p.push(`<circle cx="32.5" cy="45" r="4" fill="${skinD}"/><circle cx="67.5" cy="45" r="4" fill="${skinD}"/>`);
  p.push(`<ellipse cx="50" cy="42" rx="17" ry="20" fill="${a.skin}"/>`);
  if (a.beard) p.push(`<path d="M33 44 C33 58 40 63 50 63 C60 63 67 58 67 44 C64 52 58 55 50 55 C42 55 36 52 33 44Z" fill="${a.hair}"/>`);

  // ---- cabelo da frente
  if (big) {
    const r = a.type === 'coily' ? 7.5 : 6.5, ring = a.len === 'buzz' ? [] : [[34, 30], [42, 24], [50, 22], [58, 24], [66, 30], [31, 38], [69, 38]];
    if (a.len === 'buzz') p.push(`<path d="M33 40 C33 20 67 20 67 40 C60 31 40 31 33 40Z" fill="${a.hair}"/>`);
    else { p.push(`<path d="M32 40 C32 22 68 22 68 40 C60 32 40 32 32 40Z" fill="${a.hair}"/>`); for (const [x, y] of ring) p.push(`<circle cx="${x}" cy="${y}" r="${r}" fill="${a.hair}"/>`); }
  } else if (a.len === 'buzz') {
    p.push(`<path d="M33 38 C33 21 67 21 67 38 C61 30 39 30 33 38Z" fill="${a.hair}" opacity=".85"/>`);
  } else if (a.len === 'short' && (a.type === 'straight' || a.type === 'wavy')) {
    // topete varrido para o lado
    p.push(`<path d="M31 42 C29 22 46 16 60 20 C66 17 72 20 74 24 C70 23 68 25 69 28 C71 32 70 38 69 42 C66 34 60 30 52 31 C44 30 36 34 31 42Z" fill="${a.hair}"/>`);
    p.push(`<path d="M44 22 C52 18 62 19 68 23" fill="none" stroke="${hairL}" stroke-width="2" stroke-linecap="round"/>`);
  } else {
    // franja com risca lateral (médio, longo, coque, rabo de cavalo)
    p.push(`<path d="M31 46 C28 24 44 17 54 19 C64 20 71 28 69 46 C66 36 60 30 52 29 C46 32 38 36 31 46Z" fill="${a.hair}"/>`);
    if (a.type === 'wavy' && a.len !== 'short') p.push(`<path d="M31 46 C27 52 31 56 29 60" fill="none" stroke="${a.hair}" stroke-width="4" stroke-linecap="round"/><path d="M69 46 C73 52 69 56 71 60" fill="none" stroke="${a.hair}" stroke-width="4" stroke-linecap="round"/>`);
  }
  if (a.type === 'bun') p.push(`<circle cx="50" cy="16" r="9" fill="${a.hair}"/><path d="M44 14 C47 10 53 10 56 14" fill="none" stroke="${hairL}" stroke-width="1.6"/>`);

  // ---- acessórios
  if (a.glasses) p.push(`<g fill="none" stroke="#1C2630" stroke-width="2"><rect x="36" y="40" width="11" height="8" rx="3"/><rect x="53" y="40" width="11" height="8" rx="3"/><path d="M47 44 L53 44"/></g>`);
  if (a.headset) p.push(`<path d="M31 40 C31 14 69 14 69 40" fill="none" stroke="#2B2F38" stroke-width="3"/><rect x="27" y="38" width="7" height="12" rx="3" fill="#2B2F38"/><rect x="66" y="38" width="7" height="12" rx="3" fill="#2B2F38"/><path d="M31 50 C32 57 38 60 44 59" fill="none" stroke="#2B2F38" stroke-width="2"/>`);

  const id = 'avc' + (++uid);
  return `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false"><defs><clipPath id="${id}"><circle cx="50" cy="50" r="50"/></clipPath></defs><g clip-path="url(#${id})">${p.join('')}</g></svg>`;
}

/** Elemento <span> com o avatar em SVG (para inserir na interface). */
export function avatarEl(avatar, { seed = '', cls = 'face' } = {}) {
  const span = document.createElement('span');
  span.className = cls + ' face-svg';
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = avatarSVG(avatar, { seed }); // só valores validados (ver topo)
  return span;
}
