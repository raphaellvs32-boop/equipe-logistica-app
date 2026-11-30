// Letreiro neon do topo do prédio: estrutura metálica + painel de matriz de LEDs com hora e dia
// (fuso America/Sao_Paulo, pt-BR). Brilho por camadas aditivas, tremulação sutil, atualiza a cada minuto.
// Dono: Motor 3D.
import * as THREE from 'three';
import { getMat } from './materials.js';
import { G, M, mergeGroup } from './props.js';

export const NEON = { magenta: '#FF2BD6', cyan: '#19E3FF', green: '#84BD00' };

// fonte de matriz 5×7 (só os caracteres usados)
const GLYPHS = {
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  '3': ['11111', '00010', '00100', '00010', '00001', '10001', '01110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  ':': ['00000', '01100', '01100', '00000', '01100', '01100', '00000'],
  '/': ['00001', '00010', '00010', '00100', '01000', '01000', '10000'],
  '·': ['00000', '00000', '00000', '01100', '01100', '00000', '00000'],
  '&': ['01100', '10010', '10100', '01000', '10101', '10010', '01101'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11100', '10010', '10001', '10001', '10001', '10010', '11100'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01111'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
};
const ACCENT = { 'Á': 'A', 'É': 'E', 'Í': 'I', 'Ó': 'O', 'Ú': 'U', 'Ã': 'A', 'Ç': 'C' };

/** "18:42 · SEG 30/11" no fuso de São Paulo */
export function clockText(date = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hour12: false, weekday: 'short', day: '2-digit', month: '2-digit',
  }).formatToParts(date).map((x) => [x.type, x.value]));
  const wd = (p.weekday || '').replace('.', '').toUpperCase().slice(0, 3);
  const hh = p.hour === '24' ? '00' : p.hour;
  return { time: `${hh}:${p.minute}`, day: `${wd} ${p.day}/${p.month}` };
}

// segmentos coloridos de uma linha: [[texto, cor], ...]. lit=false desenha a matriz apagada (todos os pontos em `dim`).
function drawLine(g, segs, x0, y0, pitch, r, lit, dim) {
  let col = 0;
  for (const [text, color] of segs) {
    g.fillStyle = lit ? color : dim;
    for (const chRaw of text) {
      const ch = ACCENT[chRaw] || chRaw; const gl = GLYPHS[ch] || GLYPHS[' '];
      for (let row = 0; row < 7; row++) for (let c = 0; c < 5; c++) {
        if (lit && gl[row][c] !== '1') continue;
        g.beginPath(); g.arc(x0 + (col + c) * pitch + pitch / 2, y0 + row * pitch + pitch / 2, r, 0, Math.PI * 2); g.fill();
      }
      if (ACCENT[chRaw] && lit) accent(g, x0, y0, col, pitch, r);
      col += 6;
    }
  }
  return col;
}
// acento agudo: dois pontos em diagonal acima da letra
function accent(g, x0, y0, col, pitch, r) {
  for (const [dx, dy] of [[3.2, -1.7], [2.5, -1.0]]) { g.beginPath(); g.arc(x0 + (col + dx) * pitch, y0 + dy * pitch, r * 0.9, 0, Math.PI * 2); g.fill(); }
}
const cols = (segs) => segs.reduce((n, [t]) => n + [...t].length * 6, 0) - 1;

export function createNeon({ quality = 'alta' } = {}) {
  const W = 2048, H = 512;
  const face = document.createElement('canvas'); face.width = W; face.height = H;
  const glow = document.createElement('canvas'); glow.width = W / 2; glow.height = H / 2;
  const faceTex = new THREE.CanvasTexture(face); faceTex.colorSpace = THREE.SRGBColorSpace; faceTex.anisotropy = 8;
  const glowTex = new THREE.CanvasTexture(glow); glowTex.colorSpace = THREE.SRGBColorSpace;
  let lastKey = '';

  function redraw(now = new Date()) {
    const { time, day } = clockText(now);
    const key = time + day; if (key === lastKey) return; lastKey = key;
    const l1 = [[time, NEON.magenta], [' · ', NEON.green], [day, NEON.cyan]];
    const l2 = [['PRÉDIO · LOGÍSTICA & SUPRIMENTOS', NEON.green]];
    const p1 = Math.min(18, (W - 120) / cols(l1)), p2 = Math.min(11, (W - 160) / cols(l2));
    const x1 = (W - cols(l1) * p1) / 2, x2 = (W - cols(l2) * p2) / 2;
    const y1 = 70, y2 = y1 + 7 * p1 + 70;
    // face: fundo escuro + LEDs apagados + LEDs acesos com halo
    const g = face.getContext('2d');
    g.fillStyle = '#06080c'; g.fillRect(0, 0, W, H);
    g.strokeStyle = '#1c2630'; g.lineWidth = 10; g.strokeRect(5, 5, W - 10, H - 10);
    drawLine(g, l1, x1, y1, p1, p1 * 0.36, false, '#141922');
    drawLine(g, l2, x2, y2, p2, p2 * 0.36, false, '#11161d');
    g.save(); g.shadowBlur = p1 * 0.9;
    drawLineGlow(g, l1, x1, y1, p1, p1 * 0.4);
    g.shadowBlur = p2 * 0.9; drawLineGlow(g, l2, x2, y2, p2, p2 * 0.4);
    g.restore();
    // listras de acento
    g.fillStyle = NEON.magenta; g.fillRect(40, H - 34, W / 2 - 60, 8); g.fillStyle = NEON.cyan; g.fillRect(W / 2 + 20, H - 34, W / 2 - 60, 8);
    // halo (camada aditiva)
    const h = glow.getContext('2d'); h.clearRect(0, 0, glow.width, glow.height);
    h.save(); h.scale(0.5, 0.5); h.filter = 'blur(14px)';
    drawLine(h, l1, x1, y1, p1, p1 * 0.75, true, null); drawLine(h, l2, x2, y2, p2, p2 * 0.7, true, null);
    h.restore();
    faceTex.needsUpdate = true; glowTex.needsUpdate = true;
  }
  function drawLineGlow(g, segs, x0, y0, pitch, r) {
    let col = 0;
    for (const [text, color] of segs) {
      g.shadowColor = color; g.fillStyle = color;
      for (const chRaw of text) {
        const ch = ACCENT[chRaw] || chRaw; const gl = GLYPHS[ch] || GLYPHS[' '];
        for (let row = 0; row < 7; row++) for (let c = 0; c < 5; c++) if (gl[row][c] === '1') { g.beginPath(); g.arc(x0 + (col + c) * pitch + pitch / 2, y0 + row * pitch + pitch / 2, r, 0, Math.PI * 2); g.fill(); }
        if (ACCENT[chRaw]) accent(g, x0, y0, col, pitch, r);
        col += 6;
      }
    }
  }
  redraw();

  // ---- geometria
  const PW = 8.0, PH = 2.0, base = 1.3;
  const group = new THREE.Group(); group.name = 'letreiro-neon';
  const st = new THREE.Group();
  const steel = getMat(0x6b7682, { r: 0.35, m: 0.7 }), dark = getMat(0x1c2630, { r: 0.5, m: 0.4 });
  st.add(M(G.box(PW + 0.3, PH + 0.3, 0.25), dark, 0, base + PH / 2, -0.16));
  [-1, 1].forEach((s) => { st.add(M(G.box(0.12, PH + 0.4, 0.12), steel, s * (PW / 2 + 0.2), base + PH / 2, -0.05)); });
  st.add(M(G.box(PW + 0.5, 0.12, 0.12), steel, 0, base + PH + 0.2, -0.05)); st.add(M(G.box(PW + 0.5, 0.12, 0.12), steel, 0, base - 0.2, -0.05));
  for (const x of [-PW / 2 + 0.4, -PW / 6, PW / 6, PW / 2 - 0.4]) {
    st.add(M(G.box(0.14, base + 0.6, 0.14), steel, x, (base - 0.2) / 2 - 0.2, -0.3));
    st.add(M(G.box(0.08, 1.6, 0.08), steel, x, 0.6, -0.9, { rx: 0.7 }));
    st.add(M(G.box(0.5, 0.08, 0.5), dark, x, 0.04, -0.3));
  }
  st.add(M(G.box(PW + 0.5, 0.06, 0.7), getMat(0x8f99a4, { r: 0.6, m: 0.5 }), 0, base - 0.35, 0.3)); // passarela
  const merged = mergeGroup(st, { castShadow: true });
  group.add(merged);
  const faceMat = new THREE.MeshBasicMaterial({ map: faceTex, toneMapped: false });
  const panel = new THREE.Mesh(G.plane(PW, PH), faceMat); panel.position.set(0, base + PH / 2, 0); group.add(panel);
  const glowMats = [0.75, 0.38].map((op) => new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  const glows = glowMats.map((m, i) => { const g = new THREE.Mesh(G.plane(PW * (1.02 + i * 0.1), PH * (1.06 + i * 0.3)), m); g.position.set(0, base + PH / 2, 0.02 + i * 0.02); g.renderOrder = 3; group.add(g); return g; });
  // tubos de acento (néon) no contorno
  const tube = (col, y) => { const m = M(G.box(PW + 0.2, 0.06, 0.06), getMat(col, { basic: true }), 0, y, 0.1); group.add(m); };
  tube(0xff2bd6, base + PH + 0.12); tube(0x19e3ff, base - 0.12);

  let t = 0, acc = 0, dip = 0;
  function setQuality(q) { glows[1].visible = q === 'alta'; }
  setQuality(quality);
  return {
    group,
    update(dt) {
      t += dt; acc += dt;
      if (acc > 1) { acc = 0; redraw(); }
      if (dip <= 0 && Math.random() < dt * 0.08) dip = 0.12 + Math.random() * 0.1;
      const k = dip > 0 ? 0.55 : 1; dip -= dt;
      const fl = (0.94 + 0.05 * Math.sin(t * 13.1) * Math.sin(t * 7.3)) * k;
      glowMats[0].opacity = 0.75 * fl; glowMats[1].opacity = 0.38 * fl;
      faceMat.color.setScalar(0.9 + 0.1 * fl);
    },
    setQuality,
    redraw: () => { lastKey = ''; redraw(); },
    text: () => clockText(),
    dispose() { faceTex.dispose(); glowTex.dispose(); faceMat.dispose(); glowMats.forEach((m) => m.dispose()); merged.traverse((o) => o.geometry?.dispose()); },
  };
}
