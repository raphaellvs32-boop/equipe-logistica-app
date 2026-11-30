// Móveis e objetos do prédio + construtor de andar que junta a geometria estática por material
// (mergeGeometries) e instancia móveis repetidos (InstancedMesh). Dono: Motor 3D.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getMat } from './materials.js';

// ===================================================================== utilidades
export function rng(seed = 1) { // mulberry32 (determinístico: screenshots estáveis)
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const R = rng(7);

const _geo = new Map();
function cached(key, make) { let g = _geo.get(key); if (!g) { g = make(); _geo.set(key, g); } return g; }
export const G = {
  box: (w, h, d) => cached(`b${w}|${h}|${d}`, () => new THREE.BoxGeometry(w, h, d)),
  cyl: (rt, rb, h, s = 12) => cached(`c${rt}|${rb}|${h}|${s}`, () => new THREE.CylinderGeometry(rt, rb, h, s)),
  sph: (r, ws = 12, hs = 10, ts = 0, tl = Math.PI) => cached(`s${r}|${ws}|${hs}|${ts}|${tl}`, () => new THREE.SphereGeometry(r, ws, hs, 0, Math.PI * 2, ts, tl)),
  ico: (r, d = 0) => cached(`i${r}|${d}`, () => new THREE.IcosahedronGeometry(r, d)),
  plane: (w, h) => cached(`p${w}|${h}`, () => new THREE.PlaneGeometry(w, h)),
  cone: (r, h, s = 8) => cached(`k${r}|${h}|${s}`, () => new THREE.ConeGeometry(r, h, s)),
  torus: (r, t, rs = 6, ts = 16, arc = Math.PI * 2) => cached(`t${r}|${t}|${rs}|${ts}|${arc}`, () => new THREE.TorusGeometry(r, t, rs, ts, arc)),
};

export function M(geo, mat, x = 0, y = 0, z = 0, o = {}) {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z);
  if (o.rx || o.ry || o.rz) m.rotation.set(o.rx || 0, o.ry || 0, o.rz || 0);
  if (o.s) m.scale.setScalar(o.s);
  if (o.noSolid) m.userData.noSolid = true;
  return m;
}
const B3 = (g, w, h, d, mat, x, y, z, o) => { const m = M(G.box(w, h, d), mat, x, y, z, o); g.add(m); return m; };

// ===================================================================== paleta (sempre via getMat)
export const C = {
  wall: () => getMat(0xe9eef3, { r: 0.95 }),
  white: () => getMat(0xf0f3f6, { r: 0.5 }),
  dark: () => getMat(0x3a424e, { r: 0.6 }),
  black: () => getMat(0x15181d, { r: 0.6 }),
  ink: () => getMat(0x20262e, { r: 0.6 }),
  grey: () => getMat(0x5f6b79, { r: 0.9 }),
  fabric: () => getMat(0x2b313b, { r: 0.85 }),
  steel: () => getMat(0xa7b2bd, { r: 0.35, m: 0.4 }),
  wood: () => getMat(0x7a5436, { r: 0.55 }),
  woodDark: () => getMat(0x5a3e28, { r: 0.7 }),
  woodLight: () => getMat(0xb08a5a, { r: 0.8 }),
  paper: () => getMat(0xf4f1e6, { r: 0.9 }),
  leaf: () => getMat(0x3f8f5a, { r: 0.85 }),
  leaf2: () => getMat(0x2f7a4a, { r: 0.85 }),
  pot: () => getMat(0xb1683f, { r: 0.8 }),
  soil: () => getMat(0x4a3324, { r: 1 }),
  glass: () => getMat(0xcfe6f2, { r: 0.08, m: 0.1, opacity: 0.2 }),
  frame: () => getMat(0x9aa6b2, { r: 0.5, m: 0.2 }),
  screen: () => getMat(0x86c5ef, { basic: true }),
  sofa: () => getMat(0xcbb89a, { r: 0.9 }),
  cardboard: () => getMat(0xc89f6a, { r: 0.95 }),
  tape: () => getMat(0x9c7647, { r: 0.95 }),
  red: () => getMat(0xc0392b, { r: 0.5 }),
  brand: () => getMat(0x84bd00, { r: 0.6 }),
};

// ===================================================================== placas (sprites)
function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
const FONT = '"Inter", system-ui, "Segoe UI", Verdana, sans-serif';

/** placa larga com texto branco; largura medida pelo texto (não corta) */
export function sign(text, color = '#3A5200', h = 0.5, o = {}) {
  const c = document.createElement('canvas'), g = c.getContext('2d');
  const fs = 30, font = `bold ${fs}px ${FONT}`; g.font = font;
  const w = Math.ceil(g.measureText(text).width) + 48; c.width = w; c.height = 64;
  g.font = font;
  g.fillStyle = color; roundRect(g, 3, 5, w - 6, 54, 12); g.fill();
  if (o.border) { g.strokeStyle = o.border; g.lineWidth = 3; roundRect(g, 4.5, 6.5, w - 9, 51, 11); g.stroke(); }
  g.fillStyle = o.fg || '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, 33);
  const tex = new THREE.CanvasTexture(c); tex.anisotropy = 4; tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
  sp.scale.set(h * w / 64, h, 1); sp.renderOrder = o.renderOrder ?? 10;
  sp.userData.isSign = true;
  return sp;
}
export function disposeSprite(sp) { sp.material.map?.dispose(); sp.material.dispose(); }

// ===================================================================== atlas de painéis (1 material para todos os quadros/telas)
const AW = 2048, AH = 1024, RW = 512, RH = 256;
const REGIONS = ['curvaS', 'bi1', 'bi2', 'cotacoes', 'epi', 'kanban', 'cargas', 'editorial', 'juridico', 'metas', 'custos', 'boasvindas', 'pareceres', 'diretoria', 'qualidade', 'mapa'];
let _atlas = null;
function drawAtlas() {
  const c = document.createElement('canvas'); c.width = AW; c.height = AH; const g = c.getContext('2d');
  const at = (name) => { const i = REGIONS.indexOf(name); return [(i % 4) * RW, ((i / 4) | 0) * RH]; };
  const panel = (name, bg, title, tc = '#1C2630') => {
    const [x, y] = at(name); g.save(); g.translate(x, y);
    g.fillStyle = bg; g.fillRect(0, 0, RW, RH);
    g.fillStyle = tc; g.font = `bold 24px ${FONT}`; g.textBaseline = 'top'; g.fillText(title, 18, 14);
    return g;
  };
  const end = () => g.restore();
  // Curva S
  panel('curvaS', '#ffffff', 'CURVA S — AVANÇO FÍSICO (%)');
  g.strokeStyle = '#D4DCE3'; g.lineWidth = 2; for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(50, 60 + i * 42); g.lineTo(490, 60 + i * 42); g.stroke(); }
  g.fillStyle = '#5F6B79'; g.font = `16px ${FONT}`; ['100', '75', '50', '25', '0'].forEach((t, i) => g.fillText(t, 14, 52 + i * 42));
  const sig = (t) => 1 / (1 + Math.exp(-10 * (t - 0.5)));
  g.setLineDash([10, 8]); g.strokeStyle = '#5F6B79'; g.lineWidth = 4; g.beginPath();
  for (let i = 0; i <= 50; i++) { const t = i / 50; const px = 50 + t * 440, py = 228 - sig(t) * 168; i ? g.lineTo(px, py) : g.moveTo(px, py); } g.stroke(); g.setLineDash([]);
  g.strokeStyle = '#84BD00'; g.lineWidth = 7; g.beginPath();
  for (let i = 0; i <= 31; i++) { const t = i / 50; const px = 50 + t * 440, py = 228 - sig(t) * 168 * (0.92 + 0.05 * Math.sin(i)); i ? g.lineTo(px, py) : g.moveTo(px, py); } g.stroke();
  g.strokeStyle = '#C0392B'; g.lineWidth = 3; g.beginPath(); g.moveTo(50 + 0.62 * 440, 56); g.lineTo(50 + 0.62 * 440, 230); g.stroke();
  g.font = `bold 16px ${FONT}`; g.fillStyle = '#C0392B'; g.fillText('HOJE', 50 + 0.62 * 440 + 6, 196);
  g.fillStyle = '#5F6B79'; g.fillText('- - Planejado', 330, 200); g.fillStyle = '#5F8A00'; g.fillText('— Realizado', 330, 220); end();
  // BI 1
  panel('bi1', '#1C2630', 'PAINEL BI · SUPRIMENTOS', '#ffffff');
  [['OTIF', '94%', '#4CA64C'], ['LEAD TIME', '12 d', '#19E3FF'], ['SAVING', '8,4%', '#84BD00']].forEach(([k, v, col], i) => {
    g.fillStyle = '#26323e'; roundRect(g, 18 + i * 162, 52, 150, 74, 10); g.fill();
    g.fillStyle = '#9fb0c0'; g.font = `bold 14px ${FONT}`; g.fillText(k, 30 + i * 162, 60);
    g.fillStyle = col; g.font = `bold 34px ${FONT}`; g.fillText(v, 30 + i * 162, 82);
  });
  [0.5, 0.72, 0.6, 0.86, 0.66, 0.92, 0.78, 0.95].forEach((v, i) => { g.fillStyle = i === 7 ? '#84BD00' : '#2F6F8A'; g.fillRect(24 + i * 58, 240 - v * 100, 40, v * 100); });
  end();
  // BI 2
  panel('bi2', '#1C2630', 'DADOS · DEMANDA x CAPACIDADE', '#ffffff');
  g.lineWidth = 5; g.strokeStyle = '#19E3FF'; g.beginPath(); for (let i = 0; i <= 12; i++) { const px = 24 + i * 24, py = 200 - (Math.sin(i * 0.7) * 0.35 + 0.5) * 120; i ? g.lineTo(px, py) : g.moveTo(px, py); } g.stroke();
  g.strokeStyle = '#FF2BD6'; g.beginPath(); for (let i = 0; i <= 12; i++) { const px = 24 + i * 24, py = 200 - (0.45 + i * 0.02) * 120; i ? g.lineTo(px, py) : g.moveTo(px, py); } g.stroke();
  const donut = (cx, cy, r, parts) => { let a0 = -Math.PI / 2; parts.forEach(([p, col]) => { g.strokeStyle = col; g.lineWidth = 26; g.beginPath(); g.arc(cx, cy, r, a0, a0 + p * Math.PI * 2); g.stroke(); a0 += p * Math.PI * 2; }); };
  donut(410, 150, 58, [[0.46, '#84BD00'], [0.3, '#2F6F8A'], [0.24, '#D99A2B']]);
  g.fillStyle = '#ffffff'; g.font = `bold 26px ${FONT}`; g.fillText('46%', 386, 136); end();
  // Quadro de cotações
  panel('cotacoes', '#ffffff', 'QUADRO DE COTAÇÕES');
  [['Fornecedor A', 'Aprovado', '#4CA64C'], ['Fornecedor B', 'Em análise', '#D99A2B'], ['Fornecedor C', 'Pendente', '#2F6F8A'], ['Fornecedor D', 'Recusado', '#C0392B']].forEach(([f, s, col], i) => {
    const yy = 56 + i * 46; g.fillStyle = '#1C2630'; g.font = `20px ${FONT}`; g.fillText(f, 22, yy + 8);
    g.fillStyle = '#D4DCE3'; g.fillRect(200, yy + 16, 120, 6);
    g.fillStyle = col; roundRect(g, 344, yy + 2, 150, 34, 17); g.fill(); g.fillStyle = '#fff'; g.font = `bold 17px ${FONT}`; g.fillText(s, 360, yy + 10);
  }); end();
  // EPI
  panel('epi', '#F2C230', 'USO OBRIGATÓRIO DE EPI');
  ['CAPACETE', 'ÓCULOS', 'LUVAS', 'BOTA'].forEach((t, i) => {
    g.fillStyle = '#2F6F8A'; g.beginPath(); g.arc(70 + i * 122, 140, 44, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.arc(70 + i * 122, 140, 22, Math.PI, 0); g.fill(); g.fillRect(44 + i * 122, 138, 52, 8);
    g.fillStyle = '#1C2630'; g.font = `bold 16px ${FONT}`; g.textAlign = 'center'; g.fillText(t, 70 + i * 122, 196); g.textAlign = 'left';
  }); end();
  // Kanban
  panel('kanban', '#ffffff', 'EQUIPE · KANBAN');
  ['A FAZER', 'FAZENDO', 'FEITO'].forEach((t, i) => {
    g.fillStyle = '#5F6B79'; g.font = `bold 16px ${FONT}`; g.fillText(t, 22 + i * 164, 50);
    g.fillStyle = '#D4DCE3'; g.fillRect(16 + i * 164, 72, 150, 2);
    for (let k = 0; k < 3 - (i === 2 ? 1 : 0); k++) { g.fillStyle = ['#FFE27A', '#B9E6FF', '#C9F08A'][(i + k) % 3]; g.fillRect(22 + i * 164 + (k % 2) * 70, 84 + Math.floor(k / 2) * 76 + (k % 2) * 8, 62, 62); }
  }); end();
  // Programação de cargas
  panel('cargas', '#ffffff', 'PROGRAMAÇÃO DE CARGAS');
  [['DOCA 1', '08:00', 'Carregando', '#D99A2B'], ['DOCA 2', '10:30', 'Liberada', '#4CA64C'], ['DOCA 3', '13:00', 'Aguardando', '#2F6F8A'], ['DOCA 4', '15:30', 'Atrasada', '#C0392B']].forEach(([d, h, s, col], i) => {
    const yy = 56 + i * 46; g.fillStyle = '#1C2630'; g.font = `bold 19px ${FONT}`; g.fillText(d, 22, yy + 8); g.font = `19px ${FONT}`; g.fillText(h, 140, yy + 8);
    g.fillStyle = col; roundRect(g, 250, yy + 2, 170, 34, 17); g.fill(); g.fillStyle = '#fff'; g.font = `bold 17px ${FONT}`; g.fillText(s, 266, yy + 10);
  }); end();
  // Calendário editorial
  panel('editorial', '#ffffff', 'CALENDÁRIO EDITORIAL');
  for (let r = 0; r < 4; r++) for (let k = 0; k < 7; k++) {
    g.strokeStyle = '#D4DCE3'; g.lineWidth = 2; g.strokeRect(22 + k * 66, 52 + r * 48, 62, 44);
    if ((r * 7 + k) % 4 === 1) { g.fillStyle = ['#84BD00', '#2F6F8A', '#D99A2B'][(r + k) % 3]; g.fillRect(28 + k * 66, 74 + r * 48, 48, 10); }
  } end();
  // Jurídico
  panel('juridico', '#3A424D', 'JURÍDICO', '#ffffff');
  g.strokeStyle = '#E8C66A'; g.fillStyle = '#E8C66A'; g.lineWidth = 6;
  g.beginPath(); g.moveTo(256, 70); g.lineTo(256, 220); g.moveTo(150, 100); g.lineTo(362, 100); g.moveTo(200, 222); g.lineTo(312, 222); g.stroke();
  [[150, 1], [362, -1]].forEach(([px]) => { g.beginPath(); g.moveTo(px, 100); g.lineTo(px - 36, 170); g.moveTo(px, 100); g.lineTo(px + 36, 170); g.stroke(); g.beginPath(); g.arc(px, 170, 38, 0, Math.PI); g.fill(); });
  g.beginPath(); g.arc(256, 66, 10, 0, Math.PI * 2); g.fill(); end();
  // Metas
  panel('metas', '#ffffff', 'METAS 2026 · DIRETORIA');
  [['Custo total', 0.82, '#84BD00'], ['Prazo médio', 0.64, '#2F6F8A'], ['Qualidade', 0.91, '#4CA64C'], ['Segurança', 1.0, '#D99A2B']].forEach(([t, v, col], i) => {
    const yy = 58 + i * 46; g.fillStyle = '#1C2630'; g.font = `19px ${FONT}`; g.fillText(t, 22, yy + 6);
    g.fillStyle = '#E8EDF2'; g.fillRect(180, yy + 4, 290, 24); g.fillStyle = col; g.fillRect(180, yy + 4, 290 * v, 24);
  }); end();
  // Custos
  panel('custos', '#ffffff', 'CUSTOS x ORÇAMENTO (R$ mil)');
  [[0.7, 0.62], [0.8, 0.85], [0.65, 0.6], [0.9, 0.82], [0.75, 0.79], [0.85, 0.7]].forEach(([o, r], i) => {
    g.fillStyle = '#D4DCE3'; g.fillRect(30 + i * 78, 230 - o * 160, 28, o * 160);
    g.fillStyle = r > o ? '#C0392B' : '#5FA8A0'; g.fillRect(60 + i * 78, 230 - r * 160, 28, r * 160);
  }); end();
  // Boas-vindas (portaria)
  panel('boasvindas', '#1C2630', 'BEM-VINDO · DIRETÓRIO', '#84BD00');
  [['COBERTURA', 'Diretoria'], ['2º ANDAR', 'Planejamento · Custos · Técnico · Comunicação'], ['1º ANDAR', 'Jurídico'], ['TÉRREO', 'Portaria · Equipe · Suprimentos · Logística']].forEach(([a, b], i) => {
    const yy = 58 + i * 46; g.fillStyle = '#ffffff'; g.font = `bold 18px ${FONT}`; g.fillText(a, 22, yy + 6); g.fillStyle = '#C7D0D9'; g.font = `15px ${FONT}`; g.fillText(b, 140, yy + 8);
  }); end();
  // Pareceres
  panel('pareceres', '#ffffff', 'PARECERES · FILA');
  [['Contrato de frete', 'Em revisão', '#D99A2B'], ['Aditivo nº 3', 'Pronto', '#4CA64C'], ['Licença ambiental', 'Pendente', '#2F6F8A'], ['Compliance fornecedor', 'Urgente', '#C0392B']].forEach(([t, s, col], i) => {
    const yy = 56 + i * 46; g.fillStyle = '#1C2630'; g.font = `19px ${FONT}`; g.fillText(t, 22, yy + 8);
    g.fillStyle = col; roundRect(g, 330, yy + 2, 160, 34, 17); g.fill(); g.fillStyle = '#fff'; g.font = `bold 17px ${FONT}`; g.fillText(s, 346, yy + 10);
  }); end();
  // Diretoria (quadro / organograma)
  panel('diretoria', '#F7F9FB', 'ORGANOGRAMA');
  const node = (x, y, t, col) => { g.fillStyle = col; roundRect(g, x, y, 110, 40, 8); g.fill(); g.fillStyle = '#fff'; g.font = `bold 15px ${FONT}`; g.textAlign = 'center'; g.fillText(t, x + 55, y + 12); g.textAlign = 'left'; };
  g.strokeStyle = '#5F6B79'; g.lineWidth = 3; g.beginPath(); g.moveTo(256, 96); g.lineTo(256, 130); g.moveTo(80, 130); g.lineTo(432, 130); [80, 196, 316, 432].forEach((px) => { g.moveTo(px, 130); g.lineTo(px, 160); }); g.stroke();
  node(201, 56, 'DIRETOR', '#8A6420'); [['JURÍDICO', '#3A424D'], ['SUPRIM.', '#2F6F8A'], ['PLANEJ.', '#7E6BB0'], ['TÉCNICO', '#C0566B']].forEach(([t, col], i) => node([25, 141, 261, 377][i], 160, t, col)); end();
  // Qualidade
  panel('qualidade', '#ffffff', 'INDICADORES DE QUALIDADE');
  [['Não conformidades', '3', '#C0392B'], ['Inspeções no mês', '48', '#2F6F8A'], ['Dias sem acidente', '212', '#4CA64C']].forEach(([t, v, col], i) => {
    const yy = 62 + i * 60; g.fillStyle = '#1C2630'; g.font = `20px ${FONT}`; g.fillText(t, 22, yy + 12); g.fillStyle = col; g.font = `bold 36px ${FONT}`; g.fillText(v, 380, yy);
  }); end();
  // Mapa logístico
  panel('mapa', '#EEF3F7', 'ROTAS · ENTREGAS');
  g.strokeStyle = '#C7D0D9'; g.lineWidth = 2; for (let i = 0; i < 9; i++) { g.beginPath(); g.moveTo(20 + i * 58, 50); g.lineTo(20 + i * 58, 245); g.stroke(); }
  g.strokeStyle = '#D99A2B'; g.lineWidth = 6; g.beginPath(); g.moveTo(60, 210); g.lineTo(170, 120); g.lineTo(300, 160); g.lineTo(440, 80); g.stroke();
  [[60, 210], [170, 120], [300, 160], [440, 80]].forEach(([px, py], i) => { g.fillStyle = i === 0 ? '#84BD00' : '#2F6F8A'; g.beginPath(); g.arc(px, py, 12, 0, Math.PI * 2); g.fill(); }); end();

  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }); // único material com textura dos painéis
  return { tex, mat, at };
}
export function atlas() { if (!_atlas) _atlas = drawAtlas(); return _atlas; }
export function disposeAtlas() { if (_atlas) { _atlas.tex.dispose(); _atlas.mat.dispose(); _atlas = null; } }
function decalGeo(name, w, h) {
  return cached(`d${name}|${w}|${h}`, () => {
    const { at } = atlas(); const [x, y] = at(name); const g = new THREE.PlaneGeometry(w, h);
    const uv = g.attributes.uv; const u0 = x / AW, v0 = 1 - (y + RH) / AH, du = RW / AW, dv = RH / AH;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * du, v0 + uv.getY(i) * dv);
    return g;
  });
}

// ===================================================================== modelos instanciados
const TEMPLATES = {
  desk: { solid: true, build(g) {
    B3(g, 1.4, 0.05, 0.72, C.white(), 0, 0.735, 0);
    [[-0.65, -0.31], [0.65, -0.31], [-0.65, 0.31], [0.65, 0.31]].forEach(([x, z]) => B3(g, 0.05, 0.71, 0.05, C.dark(), x, 0.355, z));
    B3(g, 1.3, 0.3, 0.03, C.grey(), 0, 0.5, 0.33);
    B3(g, 0.44, 0.025, 0.15, C.ink(), 0, 0.773, -0.14);
  } },
  monitor: { solid: false, build(g) {
    B3(g, 0.22, 0.02, 0.16, C.black(), 0, 0.77, 0);
    B3(g, 0.04, 0.2, 0.04, C.black(), 0, 0.87, 0.02);
    B3(g, 0.6, 0.36, 0.04, C.black(), 0, 1.08, 0);
    g.add(M(G.plane(0.54, 0.3), C.screen(), 0, 1.08, -0.021, { ry: Math.PI }));
  } },
  chair: { solid: true, build(g) {
    B3(g, 0.5, 0.08, 0.5, C.fabric(), 0, 0.46, 0);
    B3(g, 0.48, 0.55, 0.08, C.fabric(), 0, 0.8, -0.24);
    g.add(M(G.cyl(0.035, 0.035, 0.38, 8), C.black(), 0, 0.24, 0));
    for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; g.add(M(G.box(0.05, 0.04, 0.28), C.black(), Math.sin(a) * 0.14, 0.04, Math.cos(a) * 0.14, { ry: a })); }
  } },
  plant: { solid: true, build(g) {
    g.add(M(G.cyl(0.26, 0.2, 0.5, 12), C.pot(), 0, 0.25, 0));
    const r = rng(3);
    for (let i = 0; i < 4; i++) g.add(M(G.ico(0.3, 0), C.leaf(), (r() - 0.5) * 0.25, 0.7 + i * 0.2, (r() - 0.5) * 0.25, { s: 0.8 + r() * 0.35, ry: r() * 3 }));
  } },
};
const _tpl = new Map();
function template(name) {
  let t = _tpl.get(name); if (t) return t;
  const def = TEMPLATES[name]; const g = new THREE.Group(); def.build(g); g.updateMatrixWorld(true);
  const buckets = new Map(); const box = new THREE.Box3();
  g.traverse((o) => { if (!o.isMesh) return; const geo = prepGeo(o.geometry, o.matrixWorld); geo.computeBoundingBox(); box.union(geo.boundingBox); push(buckets, o.material, geo); });
  t = { parts: [...buckets].map(([mat, geos]) => ({ mat, geo: mergeGeometries(geos, false) })), box, solid: def.solid };
  _tpl.set(name, t); return t;
}
function push(map, k, v) { let a = map.get(k); if (!a) { a = []; map.set(k, a); } a.push(v); }
function prepGeo(src, matrix) {
  let g = src.index ? src.toNonIndexed() : src.clone();
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  if (!g.attributes.normal) g.computeVertexNormals();
  g.applyMatrix4(matrix); return g;
}

// ===================================================================== construtor de andar
export class FloorBuilder {
  constructor(floor) {
    this.floor = floor;
    this.root = new THREE.Group();   // estático: será fundido por material
    this.dyn = new THREE.Group();    // dinâmico: placas, portas, objetos animados
    this.inst = new Map();           // template -> Matrix4[]
    this.solids = [];                // retângulos extras [x0,z0,x1,z1]
  }
  add(obj, x = 0, z = 0, ry = 0, y = 0) { obj.position.set(x, y, z); obj.rotation.y = ry; this.root.add(obj); return obj; }
  group(x = 0, z = 0, ry = 0, y = 0) { return this.add(new THREE.Group(), x, z, ry, y); }
  box(w, h, d, mat, x, y, z, o) { const m = M(G.box(w, h, d), mat, x, y, z, o); this.root.add(m); return m; }
  mesh(geo, mat, x, y, z, o) { const m = M(geo, mat, x, y, z, o); this.root.add(m); return m; }
  place(name, x, z, ry = 0, y = 0, s = 1) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), new THREE.Vector3(s, s, s));
    push(this.inst, name, m); return m;
  }
  sprite(sp, x, y, z) { sp.position.set(x, y, z); this.dyn.add(sp); return sp; }
  decal(name, w, h, x, y, z, ry = 0, parent = this.root) { const m = M(decalGeo(name, w, h), atlas().mat, x, y, z, { ry, noSolid: true }); parent.add(m); return m; }
  solid(x0, z0, x1, z1) { this.solids.push([Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1)]); }

  /** junta tudo: retorna { group, solids } (solids em coordenadas do andar, ainda sem inflar) */
  bake({ castShadow = true } = {}) {
    const out = new THREE.Group(); out.name = `andar-${this.floor}`;
    this.root.updateMatrixWorld(true);
    const buckets = new Map(); const solids = this.solids.slice(); const bb = new THREE.Box3();
    this.root.traverse((o) => {
      if (!o.isMesh) return;
      const geo = prepGeo(o.geometry, o.matrixWorld);
      if (!o.userData.noSolid) {
        geo.computeBoundingBox(); bb.copy(geo.boundingBox);
        if (bb.max.y > 0.1 && bb.min.y < 1.6) solids.push([bb.min.x, bb.min.z, bb.max.x, bb.max.z]);
      }
      push(buckets, o.material, geo);
    });
    for (const [mat, geos] of buckets) {
      const merged = mergeGeometries(geos, false); geos.forEach((g) => g.dispose());
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, mat);
      mesh.receiveShadow = true; mesh.castShadow = castShadow && !mat.transparent && !mat.isMeshBasicMaterial;
      if (mat.transparent) mesh.renderOrder = 2;
      mesh.userData.merged = true; out.add(mesh);
    }
    for (const [name, mats] of this.inst) {
      const t = template(name);
      for (const p of t.parts) {
        const im = new THREE.InstancedMesh(p.geo, p.mat, mats.length);
        mats.forEach((m, i) => im.setMatrixAt(i, m)); im.instanceMatrix.needsUpdate = true;
        im.castShadow = castShadow && !p.mat.isMeshBasicMaterial; im.receiveShadow = true; im.frustumCulled = false;
        im.userData.template = name; out.add(im);
      }
      if (t.solid) {
        const c = [[t.box.min.x, t.box.min.z], [t.box.max.x, t.box.min.z], [t.box.min.x, t.box.max.z], [t.box.max.x, t.box.max.z]];
        const v = new THREE.Vector3();
        for (const m of mats) {
          let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
          for (const [cx, cz] of c) { v.set(cx, 0, cz).applyMatrix4(m); x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); z0 = Math.min(z0, v.z); z1 = Math.max(z1, v.z); }
          solids.push([x0, z0, x1, z1]);
        }
      }
    }
    out.add(this.dyn);
    this.root.clear();
    return { group: out, solids };
  }
}

// ===================================================================== móveis
const fwd = (rot) => [Math.sin(rot), Math.cos(rot)];

/** estação de trabalho: pessoa sentada em (x,z) olhando para rot. Retorna o assento (§6.2). */
export function workstation(B, x, z, rot = 0, idx = 0) {
  const [fx, fz] = fwd(rot);
  const dx = x + fx * 0.75, dz = z + fz * 0.75;
  B.place('desk', dx, dz, rot);
  B.place('monitor', dx + fx * 0.2, dz + fz * 0.2, rot);
  B.place('chair', x, z, rot);
  const g = B.group(dx, dz, rot);
  if (idx % 2 === 0) { B3(g, 0.26, 0.1, 0.34, C.paper(), 0.48, 0.81, 0.02, { noSolid: true }); }
  if (idx % 3 === 1) B3(g, 0.22, 0.16, 0.3, getMat(0x9c5361, { r: 0.8 }), -0.5, 0.84, 0.05, { noSolid: true });
  B3(g, 0.16, 0.05, 0.2, C.ink(), -0.5, 0.785, -0.12, { noSolid: true });
  if (idx % 4 !== 2) g.add(M(G.cyl(0.045, 0.04, 0.09, 10), getMat(0xffffff, { r: 0.4 }), 0.25, 0.805, -0.12, { noSolid: true }));
  return { pos: [x, z], rot, stand: [x - fx * 0.82, z - fz * 0.82] };
}

/** cadeira solta (sem pessoa) olhando para rot */
export function chair(B, x, z, rot) { B.place('chair', x, z, rot); }
export function plant(B, x, z, s = 1) { B.place('plant', x, z, 0, 0, s); }

export function rug(B, x0, z0, x1, z1, color, y = 0.006) {
  B.mesh(G.plane(x1 - x0, z1 - z0), getMat(color, { r: 0.98 }), (x0 + x1) / 2, y, (z0 + z1) / 2, { rx: -Math.PI / 2, noSolid: true });
}

/** zona do setor: piso tingido + faixa na cor do setor */
export function sectorZone(B, x0, z0, x1, z1, color) {
  const c = new THREE.Color(color); const tint = new THREE.Color(0xe4e9ee).lerp(c, 0.28);
  rug(B, x0, z0, x1, z1, tint.getHex(), 0.004);
  const t = 0.08, y = 0.008, m = getMat(color, { r: 0.9 });
  B.mesh(G.plane(x1 - x0, t), m, (x0 + x1) / 2, y, z0 + t / 2, { rx: -Math.PI / 2, noSolid: true });
  B.mesh(G.plane(x1 - x0, t), m, (x0 + x1) / 2, y, z1 - t / 2, { rx: -Math.PI / 2, noSolid: true });
  B.mesh(G.plane(t, z1 - z0), m, x0 + t / 2, y, (z0 + z1) / 2, { rx: -Math.PI / 2, noSolid: true });
  B.mesh(G.plane(t, z1 - z0), m, x1 - t / 2, y, (z0 + z1) / 2, { rx: -Math.PI / 2, noSolid: true });
}

/** divisória baixa (segmento alinhado aos eixos) com acabamento na cor do setor */
export function partition(B, x0, z0, x1, z1, color, h = 1.1) {
  const len = Math.hypot(x1 - x0, z1 - z0); if (len < 0.05) return;
  const along = Math.abs(x1 - x0) > Math.abs(z1 - z0);
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const w = along ? len : 0.06, d = along ? 0.06 : len;
  B.box(w, h, d, getMat(0xd9dfe5, { r: 0.9 }), cx, h / 2, cz);
  B.box(along ? len : 0.09, 0.05, along ? 0.09 : len, getMat(color, { r: 0.7 }), cx, h + 0.025, cz);
}
/** parede de vidro (segmento) com moldura superior */
export function glassWall(B, x0, z0, x1, z1, h = 2.3) {
  const len = Math.hypot(x1 - x0, z1 - z0); if (len < 0.05) return;
  const along = Math.abs(x1 - x0) > Math.abs(z1 - z0);
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  B.box(along ? len : 0.04, h, along ? 0.04 : len, C.glass(), cx, h / 2, cz);
  B.box(along ? len : 0.07, 0.07, along ? 0.07 : len, C.frame(), cx, h, cz);
  B.box(along ? len : 0.07, 0.05, along ? 0.07 : len, C.frame(), cx, 0.025, cz);
}

export function bookshelf(B, x, z, ry = 0, w = 1.8, seed = 1) {
  const g = B.group(x, z, ry); const r = rng(seed);
  B3(g, w, 2.2, 0.4, C.woodDark(), 0, 1.1, 0);
  B3(g, w - 0.08, 2.1, 0.02, getMat(0x3e2a1b, { r: 0.8 }), 0, 1.1, 0.19, { noSolid: true });
  const cols = [0x7a2e2e, 0x27314a, 0x2d6a4f, 0x8a6a2a, 0x4a3a5a, 0x9c5361];
  for (let row = 0; row < 4; row++) {
    let bx = -w / 2 + 0.08;
    while (bx < w / 2 - 0.14) {
      const bw = 0.06 + r() * 0.05, bh = 0.3 + r() * 0.12;
      B3(g, bw, bh, 0.26, getMat(cols[(r() * cols.length) | 0], { r: 0.8 }), bx + bw / 2, 0.16 + row * 0.52 + bh / 2, 0.08, { noSolid: true });
      bx += bw + 0.012;
    }
  }
}

export function coffeeStation(B, x, z, ry = 0) {
  const g = B.group(x, z, ry);
  B3(g, 1.4, 0.9, 0.6, getMat(0xdfe4ea, { r: 0.6 }), 0, 0.45, 0);
  B3(g, 1.44, 0.05, 0.64, getMat(0x9099a3, { r: 0.4 }), 0, 0.925, 0);
  B3(g, 0.34, 0.42, 0.3, C.ink(), -0.38, 1.16, -0.05);
  B3(g, 0.12, 0.08, 0.12, C.black(), -0.38, 1.02, 0.12);
  g.add(M(G.cyl(0.11, 0.09, 0.26, 10), C.dark(), 0.3, 1.08, -0.05));
  [0.05, 0.16].forEach((cx) => g.add(M(G.cyl(0.04, 0.035, 0.08, 8), getMat(0xffffff, { r: 0.4 }), cx, 0.99, 0.15)));
  B3(g, 1.4, 0.6, 0.35, getMat(0xdfe4ea, { r: 0.6 }), 0, 2.0, -0.12); // armário alto
}
export function cooler(B, x, z, ry = 0) {
  const g = B.group(x, z, ry);
  B3(g, 0.42, 1.0, 0.42, getMat(0xeef2f6, { r: 0.6 }), 0, 0.5, 0);
  g.add(M(G.cyl(0.18, 0.18, 0.42, 12), getMat(0x6fc3e8, { r: 0.25, e: 0x225577, ei: 0.25 }), 0, 1.21, 0));
  B3(g, 0.1, 0.06, 0.06, C.dark(), 0, 0.82, 0.22);
}
export function printer(B, x, z, ry = 0) {
  const g = B.group(x, z, ry);
  B3(g, 0.9, 0.75, 0.65, getMat(0xe9edf1, { r: 0.6 }), 0, 0.375, 0);
  B3(g, 0.9, 0.22, 0.62, getMat(0xd2d8de, { r: 0.6 }), 0, 0.86, -0.01);
  B3(g, 0.35, 0.04, 0.05, getMat(0x84bd00, { e: 0x84bd00, ei: 0.4 }), 0.2, 0.95, 0.3);
  B3(g, 0.5, 0.03, 0.3, C.paper(), -0.1, 0.99, 0.0, { noSolid: true });
  for (let i = 0; i < 3; i++) B3(g, 0.8, 0.02, 0.02, C.grey(), 0, 0.2 + i * 0.2, 0.33, { noSolid: true });
}
export function bin(B, x, z) { B.mesh(G.cyl(0.18, 0.15, 0.5, 10), getMat(0x5b6675), x, 0.25, z); }

export function sofa(B, x, z, ry = 0, len = 1.8, color = 0xcbb89a) {
  const g = B.group(x, z, ry); const m = getMat(color, { r: 0.9 });
  B3(g, len, 0.2, 0.8, m, 0, 0.32, 0);
  B3(g, len, 0.12, 0.7, getMat(new THREE.Color(color).offsetHSL(0, 0, 0.06).getHex(), { r: 0.95 }), 0, 0.48, 0.03);
  B3(g, len, 0.55, 0.18, m, 0, 0.62, -0.32);
  [-1, 1].forEach((s) => B3(g, 0.16, 0.42, 0.8, m, s * (len / 2 - 0.08), 0.48, 0));
  [-1, 1].forEach((s) => B3(g, 0.06, 0.2, 0.06, C.black(), s * (len / 2 - 0.12), 0.1, 0.3));
}
export function coffeeTable(B, x, z, w = 1.1, d = 0.6) {
  B.box(w, 0.05, d, C.wood(), x, 0.42, z);
  B.box(w - 0.15, 0.38, d - 0.15, C.dark(), x, 0.2, z);
}
export function roundTable(B, x, z, r = 0.65, chairs = 4, a0 = Math.PI / 4) {
  B.mesh(G.cyl(r, r, 0.06, 24), C.white(), x, 0.74, z);
  B.mesh(G.cyl(0.08, 0.25, 0.72, 12), C.dark(), x, 0.36, z);
  for (let i = 0; i < chairs; i++) { const a = a0 + i / chairs * Math.PI * 2; const cr = r + 0.42; chair(B, x + Math.sin(a) * cr, z + Math.cos(a) * cr, a + Math.PI); }
}
export function longTable(B, x, z, w, d, chairsPerSide = 3) {
  B.box(w, 0.06, d, C.wood(), x, 0.74, z);
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz]) => B.box(0.06, 0.71, 0.06, C.dark(), x + sx * (w / 2 - 0.12), 0.355, z + sz * (d / 2 - 0.1)));
  for (let i = 0; i < chairsPerSide; i++) {
    const cx = x - w / 2 + (i + 0.5) * (w / chairsPerSide);
    chair(B, cx, z - d / 2 - 0.38, 0); chair(B, cx, z + d / 2 + 0.38, Math.PI);
  }
}
export function planterBox(B, x, z, len, ry = 0, seed = 2) {
  const g = B.group(x, z, ry); const r = rng(seed);
  B3(g, len, 0.42, 0.45, getMat(0x8a5a38, { r: 0.8 }), 0, 0.21, 0);
  B3(g, len - 0.08, 0.04, 0.37, C.soil(), 0, 0.43, 0, { noSolid: true });
  for (let i = 0; i < Math.floor(len / 0.45); i++) { const h = 0.35 + r() * 0.45; g.add(M(G.cone(0.18, h, 6), C.leaf2(), -len / 2 + 0.3 + i * 0.45, 0.43 + h / 2, (r() - 0.5) * 0.12)); }
}
export function fileCabinet(B, x, z, ry = 0, n = 4) {
  const g = B.group(x, z, ry);
  B3(g, 0.5, 0.33 * n, 0.6, getMat(0x8f99a4, { r: 0.5, m: 0.3 }), 0, 0.165 * n, 0);
  for (let i = 0; i < n; i++) B3(g, 0.16, 0.03, 0.03, C.dark(), 0, 0.2 + i * 0.33, 0.31, { noSolid: true });
}
export function binderShelf(B, x, z, ry = 0, w = 1.6, seed = 5) {
  const g = B.group(x, z, ry); const r = rng(seed);
  B3(g, w, 1.0, 0.42, getMat(0xdfe4ea, { r: 0.6 }), 0, 0.5, 0);
  const cols = [0x2f6f8a, 0x84bd00, 0xd99a2b, 0xc0566b, 0x5fa8a0];
  for (let row = 0; row < 2; row++) for (let i = 0; i < Math.floor((w - 0.1) / 0.09); i++) {
    B3(g, 0.07, 0.34, 0.3, getMat(cols[(r() * cols.length) | 0], { r: 0.7 }), -w / 2 + 0.09 + i * 0.09, 0.24 + row * 0.47, 0.07, { noSolid: true });
  }
}
export function safeBox(B, x, z, ry = 0) {
  const g = B.group(x, z, ry);
  B3(g, 0.7, 0.9, 0.6, getMat(0x4a5562, { r: 0.4, m: 0.5 }), 0, 0.45, 0);
  g.add(M(G.cyl(0.09, 0.09, 0.04, 16), C.steel(), 0.12, 0.5, 0.31, { rx: Math.PI / 2, noSolid: true }));
  B3(g, 0.05, 0.22, 0.04, C.steel(), -0.2, 0.5, 0.31, { noSolid: true });
}
export function boardStand(B, x, z, ry, region, w = 1.6) {
  const g = B.group(x, z, ry); const h = w / 2;
  B3(g, w + 0.08, h + 0.08, 0.04, getMat(0xb9c2cb, { r: 0.4, m: 0.3 }), 0, 1.0 + h / 2, 0);
  B.decal(region, w, h, 0, 1.0 + h / 2, 0.022, 0, g);
  [-1, 1].forEach((s) => { B3(g, 0.04, 1.0, 0.04, C.dark(), s * w * 0.4, 0.5, 0); B3(g, 0.05, 0.03, 0.5, C.dark(), s * w * 0.4, 0.015, 0); });
}
/** quadro/tela na parede: frame + painel do atlas (dir = rotação do painel) */
export function wallPanel(B, x, y, z, ry, region, w = 1.6, frameCol = 0x1c2630) {
  const g = B.group(x, z, ry, y); const h = w / 2;
  B3(g, w + 0.1, h + 0.1, 0.05, getMat(frameCol, { r: 0.5 }), 0, 0, 0, { noSolid: true });
  B.decal(region, w, h, 0, 0, 0.027, 0, g);
}
export function tvStand(B, x, z, ry, region, w = 1.5) {
  const g = B.group(x, z, ry); const h = w / 2;
  B3(g, w + 0.08, h + 0.08, 0.06, C.black(), 0, 1.25 + h / 2, 0);
  B.decal(region, w, h, 0, 1.25 + h / 2, 0.032, 0, g);
  B3(g, 0.08, 1.25, 0.08, C.dark(), 0, 0.625, -0.05); B3(g, 0.7, 0.05, 0.45, C.dark(), 0, 0.025, -0.05);
}

// ---- Logística
export function palletRack(B, x, z, ry = 0, len = 2.8, seed = 9) {
  const g = B.group(x, z, ry); const r = rng(seed);
  const up = getMat(0x2f5f9a, { r: 0.5, m: 0.3 }), beam = getMat(0xe07b1f, { r: 0.5 });
  const D = 1.0, H = 2.7, n = Math.max(1, Math.round(len / 1.4));
  for (let i = 0; i <= n; i++) { const px = -len / 2 + i * len / n; [-D / 2, D / 2].forEach((pz) => B3(g, 0.08, H, 0.08, up, px, H / 2, pz)); }
  for (let lv = 0; lv < 3; lv++) {
    const y = 0.12 + lv * 0.95;
    [-D / 2, D / 2].forEach((pz) => B3(g, len, 0.1, 0.06, beam, 0, y, pz));
    for (let i = 0; i < n; i++) {
      const px = -len / 2 + (i + 0.5) * len / n;
      B3(g, 1.1, 0.12, 0.9, C.woodLight(), px, y + 0.11, 0, { noSolid: true });
      if (r() < 0.85) {
        const bh = 0.35 + r() * 0.3; B3(g, 1.0, bh, 0.8, C.cardboard(), px, y + 0.17 + bh / 2, 0, { noSolid: true });
        B3(g, 1.01, 0.05, 0.81, C.tape(), px, y + 0.17 + bh * 0.7, 0, { noSolid: true });
      }
    }
  }
}
export function palletJack(B, x, z, ry = 0) {
  const g = B.group(x, z, ry); const y = getMat(0xf2c230, { r: 0.5 });
  [-0.2, 0.2].forEach((px) => B3(g, 0.16, 0.08, 1.1, y, px, 0.06, 0.2));
  B3(g, 0.55, 0.3, 0.2, y, 0, 0.2, -0.4);
  B3(g, 0.05, 1.0, 0.05, C.dark(), 0, 0.75, -0.48, { rx: -0.25 });
  B3(g, 0.32, 0.05, 0.05, C.black(), 0, 1.22, -0.6);
}
export function palletBoxes(B, x, z, ry = 0, seed = 4) {
  const g = B.group(x, z, ry); const r = rng(seed);
  B3(g, 1.2, 0.14, 1.0, C.woodLight(), 0, 0.07, 0);
  for (let i = 0; i < 4; i++) { const bx = (i % 2 - 0.5) * 0.56, bz = ((i >> 1) - 0.5) * 0.46; const h = 0.35 + r() * 0.15; B3(g, 0.52, h, 0.42, C.cardboard(), bx, 0.14 + h / 2, bz); }
  B3(g, 0.6, 0.35, 0.45, C.cardboard(), 0.1, 0.14 + 0.55 + 0.175, 0);
}

// ---- Técnico & Qualidade
export function epiBench(B, x, z, ry = 0) {
  const g = B.group(x, z, ry);
  B3(g, 2.6, 0.06, 0.75, C.steel(), 0, 0.9, 0);
  B3(g, 2.5, 0.04, 0.65, getMat(0x5b6675), 0, 0.3, 0);
  [[-1.25, -0.33], [1.25, -0.33], [-1.25, 0.33], [1.25, 0.33]].forEach(([px, pz]) => B3(g, 0.06, 0.9, 0.06, C.dark(), px, 0.45, pz));
  B3(g, 2.6, 0.9, 0.04, getMat(0x8f99a4, { r: 0.6 }), 0, 1.38, -0.36); // painel de ferramentas
  const hats = [0xf2c230, 0xf4f4f4, 0x2f6f8a, 0xf2c230];
  hats.forEach((col, i) => {
    const hx = -1.0 + i * 0.32; const hm = getMat(col, { r: 0.4 });
    g.add(M(G.sph(0.14, 12, 8, 0, Math.PI / 2), hm, hx, 0.93, 0.05, { noSolid: true }));
    g.add(M(G.cyl(0.17, 0.17, 0.02, 14), hm, hx, 0.94, 0.07, { noSolid: true }));
  });
  // coletes refletivos pendurados
  [0.25, 0.65].forEach((vx) => { B3(g, 0.34, 0.45, 0.04, getMat(0xff7a1a, { r: 0.7 }), vx, 1.35, -0.32, { noSolid: true }); B3(g, 0.34, 0.05, 0.045, getMat(0xe8edf2, { r: 0.3, m: 0.4 }), vx, 1.3, -0.32, { noSolid: true }); });
  B3(g, 0.28, 0.32, 0.04, C.black(), 1.05, 1.38, -0.32, { noSolid: true }); // máscara de solda
  B3(g, 0.2, 0.06, 0.08, getMat(0x5fb8e0, { r: 0.2, opacity: 0.7 }), 0.45, 0.96, 0.12, { noSolid: true }); // óculos
  [0.85, 1.0].forEach((gx) => B3(g, 0.1, 0.03, 0.18, getMat(0xe6b34a, { r: 0.9 }), gx, 0.945, 0.12, { noSolid: true })); // luvas
}
export function extinguisher(B, x, z) {
  B.mesh(G.cyl(0.1, 0.1, 0.55, 12), C.red(), x, 0.3, z);
  B.mesh(G.cyl(0.03, 0.04, 0.12, 8), C.black(), x, 0.62, z);
}

// ---- Comunicação
export function cameraTripod(B, x, z, ry = 0) {
  const g = B.group(x, z, ry);
  for (let i = 0; i < 3; i++) { const a = i / 3 * Math.PI * 2; g.add(M(G.box(0.03, 1.3, 0.03), C.black(), Math.sin(a) * 0.18, 0.64, Math.cos(a) * 0.18, { rx: Math.cos(a) * 0.25, rz: -Math.sin(a) * 0.25 })); }
  B3(g, 0.26, 0.18, 0.14, C.black(), 0, 1.38, 0);
  g.add(M(G.cyl(0.06, 0.07, 0.14, 12), C.ink(), 0, 1.38, 0.13, { rx: Math.PI / 2 }));
}
export function magazineRack(B, x, z, ry = 0) {
  const g = B.group(x, z, ry);
  B3(g, 0.9, 1.3, 0.3, C.woodDark(), 0, 0.65, 0);
  const cols = [0x84bd00, 0x2f6f8a, 0xd99a2b, 0xc0566b, 0x7e6bb0, 0x5fa8a0];
  for (let r = 0; r < 3; r++) for (let i = 0; i < 2; i++) B3(g, 0.36, 0.3, 0.02, getMat(cols[(r * 2 + i) % 6], { r: 0.8 }), -0.2 + i * 0.4, 0.3 + r * 0.4, 0.16, { noSolid: true, rx: -0.15 });
}

// ---- salas
/** sala de vidro W×D com vão de porta no centro da frente (+z local). Retorna pontos úteis em coords do andar. */
export function glassRoom(B, cx, cz, W, D, { door = 1.2, h = 2.3, back = false, skipBack = false } = {}) {
  const x0 = cx - W / 2, x1 = cx + W / 2, z0 = cz - D / 2, z1 = cz + D / 2;
  const zd = back ? z0 : z1, zs = back ? z1 : z0;
  if (!(skipBack && !back)) glassWall(B, x0, zs, x1, zs, h);
  glassWall(B, x0, z0, x0, z1, h); glassWall(B, x1, z0, x1, z1, h);
  glassWall(B, x0, zd, cx - door / 2, zd, h); glassWall(B, cx + door / 2, zd, x1, zd, h);
  const s = back ? -1 : 1;
  return { door: [cx, zd + s * 0.5], inside: [cx, zd - s * 0.6] };
}
/** sala privativa (Diretor, Coordenador): pessoa voltada para a frente (+z). */
export function privateOffice(B, cx, cz, { W = 4.6, D = 4.2, rug: rugCol = 0x6d5a48, panel = null } = {}) {
  glassRoom(B, cx, cz, W, D, { door: 1.3, h: 2.4, skipBack: true });
  rug(B, cx - W / 2 + 0.15, cz - D / 2 + 0.15, cx + W / 2 - 0.15, cz + D / 2 - 0.15, rugCol);
  const deskZ = cz - 0.1;
  const g = B.group(cx, deskZ, 0);
  B3(g, 2.1, 0.08, 1.0, C.wood(), 0, 0.76, 0);
  B3(g, 2.0, 0.66, 0.06, C.woodDark(), 0, 0.38, 0.46);
  [-0.98, 0.98].forEach((px) => B3(g, 0.08, 0.72, 0.9, C.woodDark(), px, 0.36, 0));
  B3(g, 0.66, 0.4, 0.04, C.black(), 0.1, 1.08, 0.3, { noSolid: true });
  g.add(M(G.plane(0.6, 0.34), C.screen(), 0.1, 1.08, 0.278, { ry: Math.PI, noSolid: true }));
  B3(g, 0.3, 0.05, 0.22, C.paper(), -0.6, 0.825, 0.05, { noSolid: true });
  g.add(M(G.cyl(0.05, 0.05, 0.25, 8), getMat(0xd9a441, { r: 0.3, m: 0.6 }), 0.75, 0.92, 0.2, { noSolid: true }));
  const seat = [cx, deskZ - 0.78];
  B.place('chair', seat[0], seat[1], 0, 0, 1.08);
  // credenza no fundo
  B.box(2.4, 0.8, 0.45, C.woodDark(), cx, 0.4, cz - D / 2 + 0.3);
  if (panel) wallPanel(B, cx, 1.75, cz - D / 2 + 0.06, 0, panel, 1.4);
  // poltronas de visita
  [-0.75, 0.75].forEach((s) => chair(B, cx + s, deskZ + 1.0, Math.PI));
  plant(B, cx - W / 2 + 0.45, cz - D / 2 + 0.45, 0.8);
  return { seat: { pos: seat, rot: 0, stand: [cx + 1.5, cz - 1.05] }, visitor: [cx, deskZ + 1.0] };
}

// ---- portaria
export function receptionCounter(B, x, z) {
  const g = B.group(x, z, 0);
  B3(g, 2.6, 1.05, 0.5, getMat(0x1c2630, { r: 0.5 }), 0, 0.525, 0.22);
  B3(g, 2.7, 0.05, 0.62, C.white(), 0, 1.075, 0.24);
  B3(g, 2.6, 0.08, 0.04, C.brand(), 0, 0.9, 0.49, { noSolid: true });
  [-1.25, 1.25].forEach((px) => B3(g, 0.5, 1.05, 1.1, getMat(0x1c2630, { r: 0.5 }), px * 1.04, 0.525, -0.3));
  B3(g, 2.2, 0.05, 0.6, C.white(), 0, 0.74, -0.25);
  B3(g, 0.5, 0.32, 0.04, C.black(), 0.4, 1.0, -0.1, { noSolid: true });
  g.add(M(G.plane(0.45, 0.27), C.screen(), 0.4, 1.0, -0.122, { ry: Math.PI, noSolid: true }));
}
/** porta de entrada (moldura + 2 folhas de vidro) na borda da frente; largura w */
export function entranceDoor(B, x, z, w = 1.8) {
  const fr = getMat(0x3a424e, { r: 0.4, m: 0.4 }), h = 2.5;
  [-1, 1].forEach((s) => B.box(0.12, h, 0.16, fr, x + s * (w / 2 + 0.06), h / 2, z));
  B.box(w + 0.36, 0.2, 0.18, fr, x, h + 0.1, z);
  const leafs = [];
  [-1, 1].forEach((s) => { const m = M(G.box(w / 2 - 0.04, h - 0.06, 0.04), C.glass(), x + s * w / 4, h / 2, z); B.dyn.add(m); leafs.push({ m, x0: x + s * w / 4, s }); });
  rug(B, x - w / 2, z - 1.2, x + w / 2, z - 0.1, 0x3a424e, 0.01);
  return leafs;
}

// ===================================================================== exteriores
export function tree(group, x, z, s = 1) {
  group.add(M(G.cyl(0.12 * s, 0.16 * s, 1.4 * s, 8), getMat(0x6b4a30, { r: 0.9 }), x, 0.7 * s, z));
  group.add(M(G.ico(0.9 * s, 1), getMat(0x4f9a5e, { r: 0.9 }), x, 1.9 * s, z));
  group.add(M(G.ico(0.6 * s, 1), getMat(0x5fae6a, { r: 0.9 }), x + 0.3 * s, 2.5 * s, z - 0.1));
}

/** junta todos os meshes de um grupo por material (para cascas, telhado e exteriores) */
export function mergeGroup(src, { castShadow = false, receiveShadow = true } = {}) {
  src.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(src.matrixWorld).invert(); const rel = new THREE.Matrix4();
  const buckets = new Map();
  src.traverse((o) => { if (o.isMesh) { rel.multiplyMatrices(inv, o.matrixWorld); push(buckets, o.material, prepGeo(o.geometry, rel)); } });
  const out = new THREE.Group();
  for (const [mat, geos] of buckets) {
    const mesh = new THREE.Mesh(mergeGeometries(geos, false), mat); geos.forEach((g) => g.dispose());
    mesh.castShadow = castShadow && !mat.transparent; mesh.receiveShadow = receiveShadow; if (mat.transparent) mesh.renderOrder = 2;
    out.add(mesh);
  }
  return out;
}
