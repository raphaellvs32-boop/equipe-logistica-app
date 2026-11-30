// Personagens do Prédio: modelo de pessoa articulado (low-poly), avatar e prévia do editor.
// Dono: Personagens. Contrato: docs/ARQUITETURA.md §3 e §4.
//
// Convenções do modelo (metros):
// - root: origem no chão, frente para +z, esquerda do personagem = +x.
// - Em pé: quadril (articulação) a 0,92 m; ombros ~1,42 m; topo da cabeça ~1,77 m.
// - Sentado: o centro do assento fica na origem do root (x=0, z=0) e o assento a ~0,47 m;
//   coxas para +z, joelhos em z≈0,42 e pés no chão em z≈0,45. Mãos de digitação em y≈0,78, z≈0,42
//   (teclado ~0,40–0,45 m à frente do centro da cadeira, tampo da mesa a ~0,74 m).
// - Hierarquia: root → hips → (torso → head, shoulderL/R → elbowL/R) e (thighL/R → kneeL/R).
// - Peças estáticas de cada osso são mescladas por material (uma malha por osso × material).
import * as THREE from 'three';
import { getMat } from './materials.js';

// ---------------------------------------------------------------- avatar (§3)
export const AVATAR_OPTIONS = {
  // do mais claro ao retinto
  skin: ['#F7DCCB', '#F2C9A2', '#E0AC7E', '#C68A5E', '#A8704A', '#95603C', '#6E4429', '#45291B'],
  // preto, castanho, acaju, ruivo, loiro escuro, loiro claro, grisalho, branco
  hairColor: ['#241A14', '#5A3A22', '#7A3B2A', '#B5532C', '#C9A24B', '#E3C77E', '#8A8F98', '#DADDE1'],
  hairLength: ['buzz', 'short', 'medium', 'long'],
  hairType: ['straight', 'wavy', 'curly', 'coily', 'bun', 'ponytail'],
  top: ['shirt', 'tshirt', 'blouse', 'shirt_tie', 'blazer', 'dress'],
  bottom: ['pants', 'skirt'],
  topColor: ['#EEF1F4', '#8FBFE0', '#5B7FA6', '#27314A', '#33373F', '#6EA06A', '#D1A93F', '#D98F84', '#9C5361', '#B9A7D6'],
  bottomColor: ['#2C313A', '#27314A', '#5A4632', '#8A8F98', '#C8B48A', '#3E5C76'],
};

export const AVATAR_DEFAULT = Object.freeze({
  skin: '#E0AC7E', hairColor: '#5A3A22', hairLength: 'short', hairType: 'straight',
  top: 'shirt', topColor: '#8FBFE0', bottom: 'pants', bottomColor: '#2C313A',
  beard: false, glasses: false, headset: false,
});

const HEX = /^#[0-9A-Fa-f]{6}$/;
const ENUMS = ['hairLength', 'hairType', 'top', 'bottom'];
const COLORS = ['skin', 'hairColor', 'topColor', 'bottomColor'];
const FLAGS = ['beard', 'glasses', 'headset'];

/**
 * Completa padrões e descarta valores inválidos (mesma regra do backend):
 * - cores: string '#RRGGBB' (6 dígitos hexadecimais, maiúsculas/minúsculas) → normalizada em maiúsculas;
 *   qualquer cor válida é aceita (as paletas de AVATAR_OPTIONS são sugestões do editor);
 * - hairLength/hairType/top/bottom: só valores de AVATAR_OPTIONS;
 * - beard/glasses/headset: só boolean; outra coisa → padrão (false);
 * - chaves desconhecidas são descartadas; entrada que não é objeto → AVATAR_DEFAULT.
 */
export function normalizeAvatar(p) {
  const out = { ...AVATAR_DEFAULT };
  if (!p || typeof p !== 'object' || Array.isArray(p)) return out;
  for (const k of COLORS) if (typeof p[k] === 'string' && HEX.test(p[k])) out[k] = p[k].toUpperCase();
  for (const k of ENUMS) if (typeof p[k] === 'string' && AVATAR_OPTIONS[k].includes(p[k])) out[k] = p[k];
  for (const k of FLAGS) if (typeof p[k] === 'boolean') out[k] = p[k];
  return out;
}

// ---------------------------------------------------------------- dimensões
const R = 0.125;          // raio da cabeça
const SY = 1.08;          // alongamento vertical da cabeça
const HC = new THREE.Vector3(0, 0.17, 0); // centro da cabeça, no espaço do osso head
const HIP_STAND = 0.92, HIP_SEAT = 0.55;
const THIGH = 0.42, SHIN = 0.42;
const UPPER = 0.27, FORE = 0.285;  // ombro→cotovelo, cotovelo→centro da mão
const SHOULDER_X = 0.205, SHOULDER_Y = 0.39;
const SEAT_KNEE = 1.45;   // rad: coxa para frente / canela vertical

const DARK = 0x23272e;
const WHITE = 0xf2f4f6;

const PI = Math.PI;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);

function hexNum(h) { return parseInt(h.slice(1), 16); }
function shade(hex, amt) {
  let c = typeof hex === 'string' ? hexNum(hex) : hex;
  const f = (v) => clamp(Math.round(v + amt * 255), 0, 255);
  return (f(c >> 16 & 255) << 16) | (f(c >> 8 & 255) << 8) | f(c & 255);
}
function luminance(hex) {
  const c = hexNum(hex);
  return (0.299 * (c >> 16 & 255) + 0.587 * (c >> 8 & 255) + 0.114 * (c & 255)) / 255;
}
function hash(i) { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }

// ---------------------------------------------------------------- geometria
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3();

function mergeGeos(geos) {
  let vc = 0, ic = 0;
  for (const g of geos) { vc += g.attributes.position.count; ic += g.index ? g.index.count : g.attributes.position.count; }
  const pos = new Float32Array(vc * 3), nor = new Float32Array(vc * 3);
  const idx = vc > 65535 ? new Uint32Array(ic) : new Uint16Array(ic);
  let vo = 0, io = 0;
  for (const g of geos) {
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array, vo * 3);
    nor.set(g.attributes.normal.array, vo * 3);
    if (g.index) { const a = g.index.array; for (let i = 0; i < a.length; i++) idx[io++] = a[i] + vo; }
    else for (let i = 0; i < n; i++) idx[io++] = vo + i;
    vo += n;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  out.computeBoundingSphere();
  return out;
}

// primitivas (segmentos baixos: visual low-poly)
const G = {
  sph: (r, w = 12, h = 9) => new THREE.SphereGeometry(r, w, h),
  part: (r, ps, pl, ts, tl, w = 16, h = 7) => new THREE.SphereGeometry(r, w, h, ps, pl, ts, tl),
  cyl: (rt, rb, h, s = 10, open = false) => new THREE.CylinderGeometry(rt, rb, h, s, 1, open),
  box: (x, y, z) => new THREE.BoxGeometry(x, y, z),
  cap: (r, l, s = 8) => new THREE.CapsuleGeometry(r, l, 3, s),
  tor: (r, t, rs = 5, ts = 14, arc = PI * 2) => new THREE.TorusGeometry(r, t, rs, ts, arc),
};

// ---------------------------------------------------------------- construção das peças
// Cada peça: { bone, mat, geo, d (detalhe: some no lod baixo), cup }
function buildPieces(av, pose) {
  const out = [];
  const seated = pose === 'seated';
  const skinM = getMat(av.skin, { r: 0.72 });
  const hairM = getMat(av.hairColor, { r: 0.9 });
  const topM = getMat(av.topColor, { r: 0.8 });
  const dress = av.top === 'dress';
  const skirt = dress || av.bottom === 'skirt';
  const botM = dress ? topM : getMat(av.bottomColor, { r: 0.85 });
  const darkM = getMat(DARK, { r: 0.5 });
  const whiteM = getMat(WHITE, { r: 0.7 });
  const tieM = getMat(luminance(av.topColor) < 0.45 ? 0xb5343a : 0x27314a, { r: 0.6 });

  const add = (bone, mat, geo, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1], flags = {}) => {
    _e.set(r[0], r[1], r[2]);
    _q.setFromEuler(_e);
    _m.compose(_v.set(p[0], p[1], p[2]), _q, _s.set(s[0], s[1], s[2]));
    geo.applyMatrix4(_m);
    geo.deleteAttribute('uv');
    out.push({ bone, mat, geo, ...flags });
  };
  const D = { d: true };

  // ---- cabeça (osso head: base do pescoço)
  const hc = HC;
  add('head', skinM, G.cyl(0.048, 0.052, 0.11, 10), [0, 0.045, -0.005]);
  add('head', skinM, G.sph(R, 16, 12), [hc.x, hc.y, hc.z], [0, 0, 0], [1, SY, 1.02]);
  for (const sx of [-1, 1]) add('head', skinM, G.sph(0.032, 8, 6), [sx * R * 0.98, hc.y - 0.005, -0.005], [0, 0, 0], [0.5, 1, 0.75]);
  add('head', skinM, G.sph(0.022, 8, 6), [0, hc.y - 0.012, R * 0.99], [0, 0, 0], [0.9, 1.15, 1]);
  for (const sx of [-1, 1]) {
    add('head', darkM, G.sph(0.017, 8, 6), [sx * 0.044, hc.y + 0.014, 0.112], [0, 0, 0], [1, 1.15, 0.7], D);
    add('head', hairM, G.box(0.042, 0.011, 0.012), [sx * 0.045, hc.y + 0.047, 0.115], [-0.15, 0, -sx * 0.1], [1, 1, 1], D);
  }
  add('head', darkM, G.sph(0.021, 8, 5), [0, hc.y - 0.066, av.beard ? 0.121 : 0.108], [0, 0, 0], [1.25, 0.32, 0.5], D);
  const hairOuter = buildHair(add, av, hairM, D);
  if (av.beard) {
    add('head', hairM, G.part(R * 1.05, 0, PI, PI * 0.6, PI * 0.33, 14, 6), [hc.x, hc.y, hc.z], [0, 0, 0], [1, SY, 1.04]);
    add('head', hairM, G.cap(0.012, 0.05, 6), [0, hc.y - 0.046, R * 1.03], [0, 0, PI / 2]);
  }
  if (av.glasses) {
    for (const sx of [-1, 1]) {
      add('head', darkM, G.tor(0.029, 0.0055, 4, 14), [sx * 0.046, hc.y + 0.013, 0.127], [0, 0, 0], [1, 0.85, 1], D);
      add('head', darkM, G.box(0.006, 0.006, 0.12), [sx * 0.122, hc.y + 0.02, 0.07], [0, 0, 0], [1, 1, 1], D);
    }
    add('head', darkM, G.box(0.03, 0.006, 0.006), [0, hc.y + 0.018, 0.128], [0, 0, 0], [1, 1, 1], D);
  }
  if (av.headset) {
    const rb = hairOuter.top + 0.012, rs = hairOuter.side + 0.016;
    add('head', darkM, G.tor(1, 0.012 / Math.max(rb, rs), 5, 18, PI), [hc.x, hc.y + 0.005, -0.005], [0, 0, 0], [rs, rb, Math.max(rb, rs)], D);
    for (const sx of [-1, 1]) add('head', darkM, G.cyl(0.04, 0.04, 0.03, 12), [sx * rs, hc.y, -0.005], [0, 0, PI / 2], [1, 1, 1], D);
    // haste do microfone: do fone esquerdo (+x) até a frente da boca
    const a = new THREE.Vector3(rs, hc.y - 0.02, 0.01), b = new THREE.Vector3(0.045, hc.y - 0.07, 0.135);
    const mid = a.clone().add(b).multiplyScalar(0.5), dir = b.clone().sub(a);
    const len = dir.length();
    const g = G.cyl(0.0055, 0.0055, len, 5);
    const qq = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    g.applyQuaternion(qq); g.translate(mid.x, mid.y, mid.z);
    add('head', darkM, g, [0, 0, 0], [0, 0, 0], [1, 1, 1], D);
    add('head', darkM, G.sph(0.014, 8, 6), [b.x, b.y, b.z], [0, 0, 0], [1, 1, 1], D);
  }

  // ---- tronco (osso torso: cintura)
  const longSleeve = !(av.top === 'tshirt' || av.top === 'dress');
  add('torso', topM, G.cyl(0.175, 0.15, 0.4, 12), [0, 0.2, 0], [0, 0, 0], [1, 1, 0.62]);
  add('torso', topM, G.sph(0.18, 14, 8), [0, SHOULDER_Y + 0.005, 0], [0, 0, 0], [1.05, 0.42, 0.62]);
  if (av.top === 'shirt' || av.top === 'shirt_tie') {
    for (const sx of [-1, 1]) add('torso', topM, G.box(0.05, 0.026, 0.012), [sx * 0.034, 0.445, 0.084], [0.9, 0, sx * 0.5]);
  }
  if (av.top === 'shirt_tie') {
    add('torso', tieM, G.box(0.036, 0.03, 0.022), [0, 0.42, 0.107], [0.25, 0, 0], [1, 1, 1], D);
    add('torso', tieM, G.cyl(0.026, 0.016, 0.27, 4), [0, 0.265, 0.108], [0.08, PI / 4, 0], [1, 1, 0.35], D);
    add('torso', tieM, G.cyl(0.0, 0.026, 0.035, 4), [0, 0.115, 0.1], [0.08, PI / 4, PI], [1, 1, 0.35], D);
  }
  if (av.top === 'tshirt') add('torso', topM, G.tor(0.056, 0.012, 4, 14), [0, 0.452, 0.004], [PI / 2 - 0.25, 0, 0]);
  if (av.top === 'blouse' || av.top === 'dress') {
    add('torso', skinM, G.sph(0.07, 12, 6), [0, 0.43, 0.083], [-0.35, 0, 0], [1, 0.62, 0.35], D);
    if (av.top === 'blouse') add('torso', topM, G.cyl(0.162, 0.185, 0.075, 14), [0, -0.005, 0], [0, 0, 0], [1, 1, 0.7]);
  }
  if (av.top === 'blazer') {
    // camisa branca em V, lapelas e barra do blazer
    const v = new THREE.Shape();
    v.moveTo(-0.068, 0); v.lineTo(0.068, 0); v.lineTo(0, -0.21); v.closePath();
    add('torso', whiteM, new THREE.ShapeGeometry(v), [0, 0.455, 0.108], [-0.17, 0, 0], [1, 1, 1], D);
    for (const sx of [-1, 1]) add('torso', topM, G.box(0.03, 0.22, 0.014), [sx * 0.05, 0.35, 0.109], [0.06, 0, -sx * 0.31]);
    add('torso', topM, G.cyl(0.155, 0.172, 0.14, 14), [0, -0.035, 0], [0, 0, 0], [1, 1, 0.7]);
  }

  // ---- quadril (osso hips: articulação do quadril)
  add('hips', botM, G.cyl(0.152, 0.16, 0.17, 12), [0, 0.02, 0], [0, 0, 0], [1, 1, 0.66]);
  add('hips', botM, G.sph(0.16, 12, 8), [0, -0.035, -0.01], [0, 0, 0], [1, 0.55, 0.72]);
  if (skirt) {
    if (!seated) add('hips', botM, G.cyl(0.165, 0.235, 0.37, 16), [0, -0.1, 0], [0, 0, 0], [1, 1, 0.78]);
    else {
      // saia acomodada sobre as coxas
      add('hips', botM, G.cyl(0.205, 0.225, 0.32, 14), [0, -0.005, 0.11], [PI / 2, 0, 0], [1, 1, 0.42]);
      add('hips', botM, G.cyl(0.225, 0.24, 0.06, 14), [0, -0.035, 0.27], [PI / 2, 0, 0], [1, 1, 0.42]);
    }
  }

  // ---- braços
  for (const [side, sh, el] of [[1, 'shoulderL', 'elbowL'], [-1, 'shoulderR', 'elbowR']]) {
    if (longSleeve) {
      add(sh, topM, G.sph(0.054, 10, 8));
      add(sh, topM, G.cyl(0.056, 0.049, UPPER, 9), [0, -UPPER / 2, 0]);
      add(el, topM, G.sph(0.05, 9, 7));
      add(el, topM, G.cyl(0.049, 0.042, 0.235, 9), [0, -0.118, 0]);
    } else {
      add(sh, topM, G.sph(0.058, 10, 8));
      add(sh, topM, G.cyl(0.064, 0.06, 0.12, 9), [0, -0.055, 0]);
      add(sh, skinM, G.cyl(0.046, 0.043, UPPER - 0.06, 8), [0, -UPPER / 2 - 0.03, 0]);
      add(el, skinM, G.sph(0.044, 8, 6));
      add(el, skinM, G.cyl(0.043, 0.036, 0.235, 8), [0, -0.118, 0]);
    }
    if (av.top === 'blazer') add(el, whiteM, G.cyl(0.04, 0.04, 0.026, 9), [0, -0.235, 0], [0, 0, 0], [1, 1, 1], D);
    if (av.top === 'blouse') add(el, topM, G.cyl(0.044, 0.056, 0.045, 9), [0, -0.215, 0]);
    add(el, skinM, G.sph(0.045, 9, 7), [0, -FORE + 0.005, 0.004], [0, 0, 0], [0.78, 1.18, 0.95]);
    add(el, skinM, G.sph(0.018, 6, 5), [-side * 0.03, -0.255, 0.03], [0, 0, 0], [1, 1.5, 1]);
  }
  // xícara (aparece só ao beber)
  add('elbowR', whiteM, G.cyl(0.036, 0.031, 0.085, 10), [0.03, -0.29, 0.03], [PI / 2, 0, 0], [1, 1, 1], { d: true, cup: true });
  add('elbowR', whiteM, G.tor(0.022, 0.006, 4, 8), [0.072, -0.29, 0.03], [PI / 2, PI / 2, 0], [1, 1, 1], { d: true, cup: true });

  // ---- pernas
  const legM = skirt ? skinM : botM;
  for (const [side, th, kn] of [[1, 'thighL', 'kneeL'], [-1, 'thighR', 'kneeR']]) {
    const tr = skirt ? 0.068 : 0.078;
    add(th, legM, G.sph(tr, 10, 7));
    add(th, legM, G.cyl(tr, tr * 0.8, THIGH, 10), [0, -THIGH / 2, 0]);
    add(kn, legM, G.sph(tr * 0.78, 9, 7));
    add(kn, legM, G.cyl(tr * 0.76, skirt ? 0.04 : 0.052, SHIN - 0.03, 9), [0, -SHIN / 2 + 0.01, 0]);
    add(kn, darkM, G.sph(0.062, 10, 7), [0, -0.462, 0.045], [0, 0, 0], [0.82, 0.62, 2.0]);
    add(kn, darkM, G.cyl(0.046, 0.05, 0.05, 9), [0, -0.43, 0.0]);
    void side;
  }
  return { pieces: out, hairOuter };
}

// ---------------------------------------------------------------- cabelos
// Retorna { top, side }: extensão do cabelo (para o arco do headset).
function buildHair(add, av, hairM, D) {
  const hc = HC;
  const P3 = (x, y, z) => [hc.x + x, hc.y + y, hc.z + z];
  const len = av.hairLength, type = av.hairType;
  const frontGap = (a) => [PI / 2 + a, PI * 2 - 2 * a]; // phiStart/phiLength sem a frente
  const shell = (rad, ps, pl, t0, t1, w = 16, h = 6) => add('head', hairM, G.part(rad, ps, pl, t0, t1 - t0, w, h), P3(0, 0, 0), [0, 0, 0], [1, SY, 1.03]);
  const ball = (r, x, y, z, s = [1, 1, 1]) => add('head', hairM, G.sph(r, 7, 5), P3(x, y, z), [0, 0, 0], s);
  let top = R * SY * 1.08, side = R * 1.08;

  const curlyish = type === 'curly' || type === 'coily';

  // ---- raspado: casca rente (com textura para cacheado/crespo)
  if (len === 'buzz') {
    const r = R * 1.03;
    shell(r, 0, PI * 2, 0, PI * 0.36);
    shell(r, ...frontGap(PI * 0.3), PI * 0.34, PI * 0.45);
    shell(r, PI + 0.3, PI - 0.6, PI * 0.43, PI * 0.62);
    if (curlyish) fib(70, (d, i) => {
      if (d.y < 0.1 || (d.z > 0.3 && d.y < 0.5)) return;
      ball(0.016 + hash(i) * 0.006, d.x * r, d.y * r * SY, d.z * r * 1.03);
    });
    return { top: R * SY * 1.05, side: R * 1.05 };
  }

  // ---- base (todas as outras): calota + faixa lateral
  const rb = type === 'bun' || type === 'ponytail' ? R * 1.05 : R * 1.075;
  shell(rb, 0, PI * 2, 0, PI * 0.36);
  const sideEnd = len === 'short' ? PI * 0.44 : PI * 0.56;
  shell(rb, ...frontGap(PI * 0.31), PI * 0.34, sideEnd);
  // nuca
  shell(rb, PI + 0.28, PI - 0.56, PI * 0.4, PI * 0.7);

  if (type === 'bun') {
    if (len !== 'short') shell(rb, ...frontGap(PI * 0.34), PI * 0.5, PI * 0.6);
    const s = len === 'short' ? 0.058 : len === 'medium' ? 0.072 : 0.085;
    if (len === 'long') { ball(s, 0, -0.035, -0.15, [1, 0.9, 0.85]); }
    else { ball(s, 0, 0.13, -0.075, [1, 0.9, 1]); top += 0.03; }
    add('head', hairM, G.tor(len === 'long' ? 0.045 : 0.035, 0.012, 4, 10), len === 'long' ? P3(0, -0.02, -0.125) : P3(0, 0.1, -0.06),
      len === 'long' ? [0.1, 0, 0] : [PI / 2 + 0.6, 0, 0]);
    return { top, side: rb };
  }
  if (type === 'ponytail') {
    const tl = len === 'short' ? 0.06 : len === 'medium' ? 0.16 : 0.28;
    const th = 0.14, L = tl / 2 + 0.03;
    add('head', hairM, G.tor(0.024, 0.011, 4, 10), P3(0, 0.025, -0.128), [0.25, 0, 0]);
    ball(0.038, 0, 0.022, -0.14, [1, 0.9, 0.9]);
    add('head', hairM, G.cap(0.036, tl, 8), P3(0, 0.02 - Math.cos(th) * L, -0.145 - Math.sin(th) * L), [th, 0, 0], [1, 1, 0.85]);
    if (len !== 'short') ball(0.03, 0, 0.02 - Math.cos(th) * (L * 2 - 0.01), -0.145 - Math.sin(th) * (L * 2 - 0.01), [0.9, 1.2, 0.8]);
    return { top, side: rb };
  }

  // ---- lisos e ondulados: volume em sólidos fechados (sem enxergar o avesso)
  if (type === 'straight' || type === 'wavy') {
    if (len === 'medium' || len === 'long') {
      // laterais até o queixo, deslocadas para trás do rosto
      add('head', hairM, G.cyl(R * 1.1, R * 1.14, 0.11, 16), P3(0, -0.04, -0.035), [0, 0, 0], [1, 1, 0.85]);
      // cortina atrás da nuca
      const h = len === 'medium' ? 0.17 : 0.38;
      const rBot = len === 'long' ? 0.112 : 0.122;
      add('head', hairM, G.cyl(0.128, rBot, h, 14), P3(0, -0.04 - h / 2, -0.088), [0, 0, 0], [1, 1, 0.36]);
      add('head', hairM, G.sph(rBot, 14, 6), P3(0, -0.04 - h, -0.088), [0, 0, 0], [1, 0.28, 0.36]);
      if (len === 'long') {
        for (const sx of [-1, 1]) add('head', hairM, G.cap(0.034, 0.2, 7), P3(sx * 0.122, -0.15, -0.04), [0.1, 0, sx * 0.05], [1, 1, 0.8]);
      }
      side = R * 1.14;
      if (type === 'wavy') {
        const yEnd = len === 'medium' ? -0.21 : -0.42;
        for (let i = 0; i < 7; i++) {
          const a = -0.9 + i * 0.3;
          ball(0.032, Math.sin(a) * 0.12, yEnd + Math.abs(a) * 0.04, -0.088 + Math.cos(a) * -0.035, [1, 0.8, 0.8]);
        }
        for (const sx of [-1, 1]) ball(0.034, sx * 0.14, -0.1, -0.02, [0.8, 1, 0.9]);
      }
    }
    if (type === 'wavy') {
      // ondas no topo e franja de lado
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * PI * 2;
        ball(0.036, Math.cos(a) * 0.085, 0.112 + hash(i) * 0.01, Math.sin(a) * 0.085 - 0.01, [1, 0.6, 1]);
      }
      ball(0.04, 0.05, 0.095, 0.085, [1.3, 0.55, 0.8]);
      if (len === 'short') for (const sx of [-1, 1]) ball(0.03, sx * 0.118, 0.04, -0.06, [0.7, 1, 1]);
      top += 0.012;
    }
    return { top, side };
  }

  // ---- cacheado e crespo: volume de esferas agrupadas
  let shellR, br, n, minY, frontY, center = [0, 0, 0];
  if (type === 'curly') {
    shellR = len === 'short' ? R * 1.12 : len === 'medium' ? R * 1.2 : R * 1.24;
    br = len === 'short' ? 0.034 : 0.045; n = len === 'short' ? 70 : 90;
    minY = len === 'short' ? -0.05 : -0.35; frontY = 0.45;
  } else {
    shellR = len === 'short' ? R * 1.18 : len === 'medium' ? R * 1.4 : R * 1.55;
    br = len === 'short' ? 0.04 : len === 'medium' ? 0.06 : 0.066; n = len === 'short' ? 80 : len === 'medium' ? 90 : 120;
    minY = len === 'short' ? -0.05 : len === 'medium' ? -0.35 : -0.55; frontY = 0.4;
    center = len === 'short' ? [0, 0.005, -0.005] : [0, 0.03, -0.025];
  }
  fib(n, (d, i) => {
    if (d.y < minY) return;
    if (d.z > 0.22 && d.y < frontY) return;           // rosto e testa
    if (d.z > -0.1 && d.y < -0.05 && shellR < R * 1.4) return; // bochechas/queixo
    if (d.z > 0.05 && d.y < 0.1 && shellR >= R * 1.4) return;
    const k = 0.92 + hash(i) * 0.16;
    ball(br * (0.85 + hash(i + 7) * 0.35), center[0] + d.x * shellR * k, center[1] + d.y * shellR * SY * k, center[2] + d.z * shellR * k);
  });
  // cortina de cachos (médio/longo cacheado; longo crespo)
  if (type === 'curly' && len !== 'short') {
    const yEnd = len === 'medium' ? -0.19 : -0.36;
    let j = 0, row = 0;
    for (let y = -0.06; y >= yEnd; y -= 0.055, row++) {
      const rr = shellR * 0.98 + (-y) * 0.12;
      const half = PI * (0.56 - (y / yEnd) * 0.14);
      const step = PI * 0.13, off = (row % 2) * step * 0.5;
      for (let a = -half + off; a <= half + 1e-6; a += step) {
        const ang = PI + a; // costas = -z
        ball(br * (0.95 + hash(j++) * 0.3), Math.sin(ang) * rr, y + (hash(j) - 0.5) * 0.02, Math.cos(ang) * rr * 0.72 - 0.035);
      }
    }
  }
  return { top: center[1] + shellR * SY + br, side: shellR + br * 0.6 };
}

function fib(n, cb) {
  const d = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), ph = i * 2.399963;
    d.set(Math.cos(ph) * r, y, Math.sin(ph) * r);
    cb(d, i);
  }
}

// ---------------------------------------------------------------- esqueleto e poses
function makeBones() {
  const b = {};
  const grp = (name, parent, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.name = name; g.position.set(x, y, z); parent.add(g); b[name] = g; return g; };
  const root = new THREE.Group(); root.name = 'personagem';
  const hips = grp('hips', root, 0, HIP_STAND, 0);
  const torso = grp('torso', hips, 0, 0.08, 0);
  grp('head', torso, 0, 0.455, 0);
  for (const [s, n] of [[1, 'L'], [-1, 'R']]) {
    const sh = grp('shoulder' + n, torso, s * SHOULDER_X, SHOULDER_Y, 0);
    sh.rotation.order = 'YXZ';
    grp('elbow' + n, sh, 0, -UPPER, 0);
    const th = grp('thigh' + n, hips, s * 0.09, 0, 0);
    th.rotation.order = 'ZXY';
    grp('knee' + n, th, 0, -THIGH, 0);
  }
  return { root, b };
}

// alvo das articulações
function newJ() {
  return { hipsY: HIP_STAND, hipsZ: 0, tX: 0, tY: 0, tZ: 0, hX: 0, hY: 0, hZ: 0,
    lF: 0, lA: 0.07, lI: 0, lB: 0.15, rF: 0, rA: 0.07, rI: 0, rB: 0.15,
    lT: 0, lK: 0, rT: 0, rK: 0, lS: 0.02, rS: 0.02 };
}
const J_KEYS = Object.keys(newJ());

// IK de 2 ossos no plano sagital. (dy, dz) = mão − ombro, no referencial do tronco.
function solveArm(dy, dz) {
  const d = clamp(Math.hypot(dy, dz), 0.06, UPPER + FORE - 0.002);
  const ci = clamp((UPPER * UPPER + FORE * FORE - d * d) / (2 * UPPER * FORE), -1, 1);
  const bend = PI - Math.acos(ci);
  const a = Math.atan2(dz, -dy);
  const beta = Math.atan2(FORE * Math.sin(bend), UPPER + FORE * Math.cos(bend));
  return [a - beta, bend];
}

function armBeta(bend) { return Math.atan2(FORE * Math.sin(bend), UPPER + FORE * Math.cos(bend)); }

const ACTIVITIES = ['idle', 'typing', 'talking', 'phone', 'drinking', 'walking'];

// ---------------------------------------------------------------- createCharacter
export function createCharacter(avatar, { pose = 'seated', lod = 'high' } = {}) {
  const { root, b } = makeBones();
  const lowLod = lod === 'low';
  let av = normalizeAvatar(avatar);
  let curPose = pose === 'standing' ? 'standing' : 'seated';
  let blend = curPose === 'standing' ? 1 : 0;   // 0 sentado, 1 em pé
  let builtSeated = null;                        // pose usada na geometria atual
  let activity = 'idle';
  let meshes = [];
  let cupMeshes = [];
  let t = Math.random() * 100;
  let walkPhase = 0;
  let walkSpeed = 1.15;
  const look = { y: 0, x: 0, timer: 0 };
  const J = newJ();
  const S = newJ(), P = newJ();
  let first = true;

  function clearMeshes() {
    for (const m of meshes) { m.removeFromParent(); m.geometry.dispose(); }
    meshes = []; cupMeshes = [];
  }

  function rebuild() {
    clearMeshes();
    const seated = blend < 0.5;
    builtSeated = seated;
    const { pieces } = buildPieces(av, seated ? 'seated' : 'standing');
    const groups = new Map();
    if (!lowLod) {
      for (const p of pieces) {
        const key = p.bone + '|' + p.mat.uuid + (p.cup ? '|cup' : '');
        if (!groups.has(key)) groups.set(key, { bone: p.bone, mat: p.mat, cup: !!p.cup, geos: [] });
        groups.get(key).geos.push(p.geo);
      }
    } else {
      // lod baixo: cotovelo/joelho "congelados" na pose atual, uma cor por osso (cabeça: pele + cabelo)
      const dress = av.top === 'dress', skirt = dress || av.bottom === 'skirt';
      const topM = getMat(av.topColor, { r: 0.8 });
      const skinM = getMat(av.skin, { r: 0.72 });
      const botM = dress ? topM : getMat(av.bottomColor, { r: 0.85 });
      const hairM = getMat(av.hairColor, { r: 0.9 });
      const collapse = { elbowL: 'shoulderL', elbowR: 'shoulderR', kneeL: 'thighL', kneeR: 'thighR' };
      const boneMat = { torso: topM, hips: botM, shoulderL: topM, shoulderR: topM, thighL: skirt ? skinM : botM, thighR: skirt ? skinM : botM };
      const eb = seated ? 1.3 : 0.15, kb = seated ? SEAT_KNEE : 0;
      const rel = {
        elbowL: new THREE.Matrix4().compose(new THREE.Vector3(0, -UPPER, 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(-eb, 0, 0)), new THREE.Vector3(1, 1, 1)),
        kneeL: new THREE.Matrix4().compose(new THREE.Vector3(0, -THIGH, 0), new THREE.Quaternion().setFromEuler(new THREE.Euler(kb, 0, 0)), new THREE.Vector3(1, 1, 1)),
      };
      rel.elbowR = rel.elbowL; rel.kneeR = rel.kneeL;
      for (const p of pieces) {
        if (p.d) { p.geo.dispose(); continue; }
        let bone = p.bone;
        if (collapse[bone]) { p.geo.applyMatrix4(rel[bone]); bone = collapse[bone]; }
        let mat = boneMat[bone] || p.mat;
        if (bone === 'head') mat = p.mat === hairM ? hairM : skinM;
        const key = bone + '|' + mat.uuid;
        if (!groups.has(key)) groups.set(key, { bone, mat, cup: false, geos: [] });
        groups.get(key).geos.push(p.geo);
      }
    }
    for (const g of groups.values()) {
      const mesh = new THREE.Mesh(mergeGeos(g.geos), g.mat);
      mesh.castShadow = true;
      mesh.name = g.bone;
      b[g.bone].add(mesh);
      meshes.push(mesh);
      if (g.cup) { cupMeshes.push(mesh); mesh.visible = activity === 'drinking'; }
    }
  }

  // ---- alvos por pose + atividade
  function targets(o, seated, act) {
    Object.assign(o, newJ());
    const breath = Math.sin(t * 1.7);
    if (seated) {
      o.hipsY = HIP_SEAT; o.hipsZ = 0; o.tX = -0.03;
      o.lT = SEAT_KNEE; o.rT = SEAT_KNEE; o.lK = SEAT_KNEE; o.rK = SEAT_KNEE; o.lS = 0.07; o.rS = 0.07;
      if (act === 'walking') act = 'idle';
    } else {
      o.hipsY = HIP_STAND;
    }
    o.tX += breath * 0.008;
    o.hY = look.y; o.hX = look.x;
    // braço apontando para um alvo relativo ao ombro (referencial do mundo, convertido p/ tronco)
    const reach = (side, dy, dz, inward = 0.12, abd = 0.03) => {
      const l = o.tX, yy = dy * Math.cos(l) + dz * Math.sin(l), zz = -dy * Math.sin(l) + dz * Math.cos(l);
      const [f, bnd] = solveArm(yy, zz);
      if (side > 0) { o.lF = f; o.lB = bnd; o.lI = inward; o.lA = abd; } else { o.rF = f; o.rB = bnd; o.rI = inward; o.rA = abd; }
    };
    const shY = (seated ? HIP_SEAT : HIP_STAND) + 0.08 + SHOULDER_Y;
    const restArms = () => {
      if (seated) { reach(1, 0.66 - shY, 0.3, 0.22); reach(-1, 0.66 - shY, 0.3, 0.22); }
      else { o.lB = 0.18 + breath * 0.02; o.rB = 0.18 + breath * 0.02; o.lF = 0.04; o.rF = 0.04; o.lA = 0.08; o.rA = 0.08; }
    };
    switch (act) {
      case 'typing': {
        if (seated) o.tX = 0.1 + breath * 0.006;
        const k1 = Math.max(0, Math.sin(t * 13)), k2 = Math.max(0, Math.sin(t * 13 + 2.2));
        const ty = (seated ? 0.79 : 1.02) - shY;
        reach(1, ty + k1 * 0.025, 0.4 - (seated ? 0 : 0.1), 0.3);
        reach(-1, ty + k2 * 0.025, 0.4 - (seated ? 0 : 0.1), 0.3);
        o.hX = 0.05 + Math.sin(t * 2.3) * 0.025; o.hY = look.y * 0.3; o.hZ = Math.sin(t * 0.9) * 0.03;
        break;
      }
      case 'talking': {
        const g1 = Math.sin(t * 2.6), g2 = Math.sin(t * 2.1 + 1.3);
        o.lF = 0.45 + g1 * 0.2; o.lB = 1.2 + g2 * 0.35; o.lA = 0.12; o.lI = 0.25 + g2 * 0.15;
        o.rF = 0.4 + g2 * 0.18; o.rB = 1.25 + g1 * 0.3; o.rA = 0.12; o.rI = 0.2 + g1 * 0.15;
        o.hX = Math.sin(t * 3.1) * 0.06; o.hY = look.y * 0.6 + Math.sin(t * 0.8) * 0.15; o.hZ = Math.sin(t * 1.3) * 0.05;
        o.tY = Math.sin(t * 0.9) * 0.05;
        break;
      }
      case 'phone': {
        restArms();
        if (seated) reach(1, 0.78 - shY, 0.35, 0.3);
        o.rF = 0.55; o.rA = 0.42; o.rI = 0.55; o.rB = 2.5;
        o.hZ = -0.12; o.hY = look.y * 0.5; o.hX = 0.04 + Math.sin(t * 0.7) * 0.05;
        break;
      }
      case 'drinking': {
        restArms();
        const c = (t % 7) / 7; // ciclo: segura, leva à boca, bebe, desce
        const up = c < 0.35 ? 0 : c < 0.5 ? smooth((c - 0.35) / 0.15) : c < 0.75 ? 1 : c < 0.9 ? 1 - smooth((c - 0.75) / 0.15) : 0;
        o.rF = lerp(0.45, 0.62, up); o.rB = lerp(1.55, 2.38, up); o.rI = lerp(0.35, 0.72, up); o.rA = lerp(0.12, 0.1, up);
        o.hX = lerp(0.03, -0.16, up); o.hY = lerp(look.y * 0.5, 0, up);
        break;
      }
      case 'walking': {
        const s = Math.sin(walkPhase), c2 = Math.cos(walkPhase);
        const amp = 0.48;
        o.lT = s * amp; o.rT = -s * amp;
        o.lK = 0.12 + Math.max(0, -Math.sin(walkPhase - 0.9)) * 0.75;
        o.rK = 0.12 + Math.max(0, Math.sin(walkPhase - 0.9)) * 0.75;
        o.lF = -s * 0.42; o.rF = s * 0.42; o.lB = 0.28 + Math.max(0, -s) * 0.25; o.rB = 0.28 + Math.max(0, s) * 0.25;
        o.lA = 0.08; o.rA = 0.08;
        o.hipsY = HIP_STAND - 0.012 + Math.abs(c2) * 0.025;
        o.tX = 0.04; o.tY = s * 0.07; o.hY = -s * 0.05 + look.y * 0.2; o.hX = 0.02;
        break;
      }
      default: restArms();
    }
  }

  function apply() {
    b.hips.position.y = J.hipsY; b.hips.position.z = J.hipsZ;
    b.torso.rotation.set(J.tX, J.tY, J.tZ);
    b.head.rotation.set(J.hX - J.tX * 0.6, J.hY, J.hZ);
    let lF = J.lF, rF = J.rF;
    if (lowLod) {
      // cotovelo congelado: corrige o ombro para manter a direção da mão
      const fb = armBeta(builtSeated ? 1.3 : 0.15);
      lF += armBeta(J.lB) - fb; rF += armBeta(J.rB) - fb;
    }
    b.shoulderL.rotation.set(-lF, -J.lI, J.lA);
    b.shoulderR.rotation.set(-rF, J.rI, -J.rA);
    b.elbowL.rotation.x = -J.lB; b.elbowR.rotation.x = -J.rB;
    b.thighL.rotation.set(-J.lT, 0, J.lS); b.thighR.rotation.set(-J.rT, 0, -J.rS);
    b.kneeL.rotation.x = J.lK; b.kneeR.rotation.x = J.rK;
  }

  function update(dt) {
    dt = Math.min(Math.max(dt || 0, 0), 0.1);
    t += dt;
    const goal = curPose === 'standing' ? 1 : 0;
    if (blend !== goal) blend = goal > blend ? Math.min(1, blend + dt / 0.7) : Math.max(0, blend - dt / 0.7);
    if ((blend < 0.5) !== builtSeated) rebuild();
    if (activity === 'walking') walkPhase += dt * walkSpeed * 5.2;
    // olhar para os lados
    look.timer -= dt;
    if (look.timer <= 0) {
      look.timer = 1.8 + Math.random() * 4.5;
      const r = Math.random();
      look.ty = r < 0.45 ? 0 : (Math.random() - 0.5) * 1.1;
      look.tx = (Math.random() - 0.5) * 0.14;
    }
    const lk = 1 - Math.exp(-3 * dt);
    look.y += ((look.ty ?? 0) - look.y) * lk; look.x += ((look.tx ?? 0) - look.x) * lk;

    const bb = smooth(blend);
    if (bb < 1) targets(S, true, activity);
    if (bb > 0) targets(P, false, activity);
    const k = first ? 1 : 1 - Math.exp(-(activity === 'walking' && blend === 1 ? 30 : 9) * dt);
    first = false;
    for (const key of J_KEYS) {
      const tg = bb <= 0 ? S[key] : bb >= 1 ? P[key] : lerp(S[key], P[key], bb);
      J[key] += (tg - J[key]) * k;
    }
    // no meio da transição as pernas seguem a mistura direto (sem atraso)
    if (bb > 0 && bb < 1) { J.hipsY = lerp(S.hipsY, P.hipsY, bb); }
    apply();
  }

  const ch = {
    root,
    bones: b,
    get pose() { return curPose; },
    get activity() { return activity; },
    get lod() { return lowLod ? 'low' : 'high'; },
    get avatar() { return { ...av }; },
    /** 0 = sentado, 1 = em pé (transição dura ~0,7 s) */
    get poseBlend() { return blend; },
    setAvatar(a) { av = normalizeAvatar(a); rebuild(); },
    setPose(p, { instant = false } = {}) {
      curPose = p === 'standing' ? 'standing' : 'seated';
      if (instant) { blend = curPose === 'standing' ? 1 : 0; first = true; update(0); }
    },
    setActivity(a) {
      activity = ACTIVITIES.includes(a) ? a : 'idle';
      for (const m of cupMeshes) m.visible = activity === 'drinking';
    },
    /** velocidade da passada (m/s) usada para o ritmo da caminhada */
    setWalkSpeed(v) { walkSpeed = clamp(+v || 1.15, 0.3, 3); },
    update,
    meshCount() { let n = 0; root.traverse((o) => { if (o.isMesh) n++; }); return n; },
    dispose() { clearMeshes(); root.removeFromParent(); },
  };
  root.userData.character = ch;
  rebuild();
  first = true;
  update(0);
  return ch;
}

// ---------------------------------------------------------------- prévia do editor
/**
 * Prévia 3D girando devagar (arrastar para girar). Fundo transparente.
 * opts.framing: 'body' (corpo inteiro, padrão) | 'bust' (busto)
 */
export function createPreview(container, avatar, opts = {}) {
  const framing = opts.framing === 'bust' ? 'bust' : 'body';
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: !!opts.preserveDrawingBuffer });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = false;
  const canvas = renderer.domElement;
  canvas.style.display = 'block'; canvas.style.width = '100%'; canvas.style.height = '100%';
  canvas.style.touchAction = 'none'; canvas.style.cursor = 'grab';
  canvas.setAttribute('aria-label', 'Prévia do avatar (arraste para girar)');
  container.appendChild(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(framing === 'bust' ? 24 : 28, 1, 0.1, 30);
  const target = framing === 'bust' ? new THREE.Vector3(0, 1.45, 0) : new THREE.Vector3(0, 0.9, 0);
  const dist = framing === 'bust' ? 1.7 : 4.4;
  camera.position.set(0, target.y + (framing === 'bust' ? 0.08 : 0.35), dist);
  camera.lookAt(target);

  const hemi = new THREE.HemisphereLight(0xffffff, 0xc9d2db, 2.1);
  const key = new THREE.DirectionalLight(0xffffff, 1.6); key.position.set(1.5, 3, 2.5);
  const fill = new THREE.DirectionalLight(0xdfe8ff, 0.6); fill.position.set(-2, 1.5, -1.5);
  scene.add(hemi, key, fill);

  const shadowGeo = new THREE.CircleGeometry(0.42, 24);
  const shadow = new THREE.Mesh(shadowGeo, getMat(0x1c2630, { basic: true, opacity: 0.14 }));
  shadow.rotation.x = -PI / 2; shadow.position.y = 0.002;
  scene.add(shadow);

  const pivot = new THREE.Group(); scene.add(pivot);
  const ch = createCharacter(avatar, { pose: 'standing', lod: 'high' });
  ch.setActivity('idle');
  pivot.add(ch.root);
  let yaw = opts.yaw ?? 0.45, vel = 0, dragging = false, lastX = 0, idleSpin = 0;

  function resize() {
    const w = Math.max(1, container.clientWidth), h = Math.max(1, container.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
  ro?.observe(container);
  resize();

  const onDown = (e) => { dragging = true; lastX = e.clientX; vel = 0; canvas.setPointerCapture?.(e.pointerId); canvas.style.cursor = 'grabbing'; };
  const onMove = (e) => { if (!dragging) return; const dx = e.clientX - lastX; lastX = e.clientX; yaw += dx * 0.012; vel = dx * 0.012 * 60; };
  const onUp = (e) => { dragging = false; idleSpin = 1.2; canvas.releasePointerCapture?.(e.pointerId); canvas.style.cursor = 'grab'; };
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);

  let raf = 0, last = performance.now(), alive = true;
  function frame(now) {
    if (!alive) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!dragging) {
      if (Math.abs(vel) > 0.01) { yaw += vel * dt; vel *= Math.exp(-4 * dt); }
      if (idleSpin > 0) idleSpin -= dt; else yaw += dt * 0.35;
    }
    pivot.rotation.y = yaw;
    ch.update(dt);
    renderer.render(scene, camera);
  }
  raf = requestAnimationFrame(frame);
  renderer.render(scene, camera);

  return {
    character: ch,
    update(a) { ch.setAvatar(a); renderer.render(scene, camera); },
    dispose() {
      alive = false;
      cancelAnimationFrame(raf);
      ro?.disconnect();
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      ch.dispose();
      shadowGeo.dispose();
      renderer.dispose();
      renderer.forceContextLoss?.();
      canvas.remove();
    },
  };
}
