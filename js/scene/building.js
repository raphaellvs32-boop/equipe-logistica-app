// Prédio: 4 níveis (Térreo, 1º, 2º, Cobertura), cascas/fachada, telhado e exteriores.
// Monta os interiores com props.js, junta a geometria estática por andar e gera a grade de navegação.
// Dono: Motor 3D.
import * as THREE from 'three';
import { getMat } from './materials.js';
import { NavGrid } from './nav.js';
import {
  FloorBuilder, G, M, C, sign, mergeGroup, tree,
  workstation, plant, rug, sectorZone, partition, glassWall, bookshelf, coffeeStation, cooler, printer, bin,
  sofa, coffeeTable, roundTable, longTable, planterBox, fileCabinet, binderShelf, safeBox, boardStand, wallPanel, tvStand,
  palletRack, palletJack, palletBoxes, epiBench, extinguisher, cameraTripod, magazineRack, glassRoom, privateOffice,
  receptionCounter, entranceDoor,
} from './props.js';

export const FH = 3.6;                                   // altura de cada andar
export const WALL_H = FH - 0.4;                          // parede até a laje de cima
export const BOUNDS = { minX: -10, maxX: 10, minZ: -7.5, maxZ: 7.5 };
export const ELEVATOR = { in: [8.2, -4.95], out: [8.2, -4.0] };
export const ENTRANCE = { spawn: [4.3, 9.6], door: [4.3, 7.45], inside: [4.3, 6.5] };
const PAD = 0.22;                                        // raio do personagem (inflar obstáculos)
const FLOOR_COL = [0xc9cfd6, 0xb9a27f, 0xc4cad1, 0xc2ad8c];

const hexToCss = (c) => '#' + new THREE.Color(c).getHexString();
function lum(hex) { const c = new THREE.Color(hex); return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; }
/** placa de setor: fundo na cor do setor; texto escuro se a cor for clara (contraste) */
export function sectorSign(text, color, h = 0.46) {
  const light = lum(color) > 0.3;
  return sign(text, color, h, { fg: light ? '#1C2630' : '#ffffff' });
}
export function nameTag(text, color) { return sign(text, '#1C2630', 0.28, { border: color, renderOrder: 11 }); }

// ===================================================================== interiores
function services(B, pois, f) {
  coffeeStation(B, 9.35, -2.3, -Math.PI / 2); pois.push({ floor: f, type: 'coffee', pos: [8.45, -2.3], face: Math.PI / 2 });
  cooler(B, 9.45, -0.85, -Math.PI / 2); pois.push({ floor: f, type: 'water', pos: [8.6, -0.85], face: Math.PI / 2 });
  printer(B, 9.3, 0.55, -Math.PI / 2); pois.push({ floor: f, type: 'printer', pos: [8.45, 0.55], face: Math.PI / 2 });
}
function elevatorCore(B, f, floors) {
  const core = getMat(0xc9d1d9, { r: 0.7 });
  B.box(2.4, WALL_H, 1.8, core, 8.2, WALL_H / 2, -6.3);
  B.box(1.5, 2.45, 0.06, getMat(0x5f6b79, { r: 0.5 }), 8.2, 1.225, -5.4, { noSolid: true });  // portal
  B.box(0.5, 0.14, 0.03, getMat(0x84bd00, { e: 0x84bd00, ei: 0.7 }), 8.2, 2.62, -5.385, { noSolid: true });
  B.box(0.08, 0.16, 0.03, getMat(0xe9edf1, { e: 0xffffff, ei: 0.3 }), 9.1, 1.2, -5.385, { noSolid: true });
  const steel = C.steel();
  const l = M(G.box(0.6, 2.2, 0.04), steel, 7.9, 1.1, -5.36); const r = M(G.box(0.6, 2.2, 0.04), steel, 8.5, 1.1, -5.36);
  B.dyn.add(l, r);
  B.sprite(sign(floors[f].name.toUpperCase(), '#5F6B79', 0.34), 8.2, 3.0, -5.3);
  return { l, r, open: 0, target: 0 };
}

function team(B, f, sec, seats, extras) {
  const col = sec.equipe.color;
  sectorZone(B, -9.7, -7.2, -4.2, -3.0, col);
  glassWall(B, -4.2, -7.2, -4.2, -3.0); glassWall(B, -9.7, -3.0, -5.25, -3.0);
  extras.teamDesks = [-8.85, -7.35, -5.85].map((x, i) => ({ floor: f, ...workstation(B, x, -5.75, 0, i) }));
  wallPanel(B, -7.35, 1.85, -7.17, 0, 'kanban', 2.0);
  plant(B, -9.25, -3.5, 0.8);
  B.sprite(sectorSign(sec.equipe.name.toUpperCase(), col), -7.35, 2.95, -6.9);
}

function buildTerreo(B, ctx) {
  const { sec, seats, pois, extras, agentsOn, tag } = ctx; const f = 0;
  team(B, f, sec, seats, extras);
  // ---- Logística
  const lc = sec.logistica.color;
  sectorZone(B, -3.8, -7.2, 6.6, -3.3, lc);
  partition(B, -3.8, -3.3, 0.4, -3.3, lc); partition(B, 1.6, -3.3, 5.0, -3.3, lc);
  palletRack(B, -2.2, -6.6, 0, 2.8, 11); palletRack(B, 1.0, -6.6, 0, 2.8, 12); palletRack(B, 3.9, -6.6, 0, 2.2, 13);
  palletJack(B, 5.85, -5.9, -0.4); palletBoxes(B, 5.4, -4.3, 0.2, 5);
  boardStand(B, 2.9, -4.25, 0, 'cargas', 1.5);
  const lg = agentsOn(f).filter((a) => a.sector === 'logistica');
  lg.forEach((a, i) => { seats[a.id] = { floor: f, ...workstation(B, -1.2 + i * 1.6, -4.6, 0, i + 5) }; tag(a, seats[a.id]); });
  B.sprite(sectorSign(sec.logistica.name.toUpperCase(), lc), 1.0, 3.05, -6.7);
  // ---- Suprimentos & Compras
  const sc = sec.suprimentos.color;
  sectorZone(B, -9.7, -1.0, -0.6, 7.2, sc);
  partition(B, -0.6, 1.4, -0.6, 5.6, sc);
  const sp = agentsOn(f).filter((a) => a.sector === 'suprimentos');
  const SP = [[-8.5, 0.6], [-6.6, 0.6], [-4.7, 0.6], [-8.5, 3.5], [-6.6, 3.5], [-4.7, 3.5]];
  sp.forEach((a, i) => { const q = SP[i]; seats[a.id] = { floor: f, ...workstation(B, q[0], q[1], 0, i) }; tag(a, seats[a.id]); });
  boardStand(B, -2.6, 4.2, -0.35, 'cotacoes', 1.6);
  fileCabinet(B, -1.2, 0.2, -Math.PI / 2, 4); fileCabinet(B, -1.2, 0.75, -Math.PI / 2, 4);
  binderShelf(B, -8.1, 6.75, 0, 2.0, 7);
  plant(B, -9.25, -0.5); plant(B, -1.1, 6.7);
  pois.push({ floor: f, type: 'window', pos: [-4.6, 6.95], face: 0 });
  B.sprite(sectorSign(sec.suprimentos.name.toUpperCase(), sc), -4.6, 1.25, 6.9);
  // ---- Reunião aberta (mesa redonda)
  roundTable(B, 2.0, 0.6, 0.6, 4, 0);
  extras.meeting[f] = { center: [2.0, 0.6], r: 1.55 };
  pois.push({ floor: f, type: 'meeting', pos: [3.15, -0.5], face: -Math.PI / 4 * 3 });
  // ---- Portaria
  rug(B, 0.4, 1.8, 9.7, 7.2, 0xd9dde2, 0.004);
  receptionCounter(B, 7.6, 4.3);
  extras.reception = { floor: f, pos: [7.6, 3.4], rot: 0, stand: [7.6, 2.55] };
  sofa(B, 1.6, 5.6, Math.PI / 2, 1.8, 0x5f6b79); coffeeTable(B, 2.6, 5.6, 0.6, 1.0);
  tvStand(B, 6.9, 6.7, -0.5, 'boasvindas', 1.6);
  plant(B, 0.9, 6.8); plant(B, 9.3, 6.8); plant(B, 6.2, 1.6, 0.8); bin(B, 3.2, 6.9);
  B.sprite(sign('PORTARIA', '#1C2630', 0.46, { border: '#84BD00' }), 7.6, 2.75, 4.3);
  pois.push({ floor: f, type: 'window', pos: [0.4, 2.4], face: Math.PI / 2 });
}

function buildJuridico(B, ctx) {
  const { sec, seats, pois, extras, agentsOn, tag } = ctx; const f = 1;
  const jc = sec.juridico.color;
  sectorZone(B, -9.7, -2.6, 6.6, 7.2, jc);
  rug(B, -4.6, -7.2, 6.4, -3.0, 0x8d7357, 0.004); // biblioteca
  const coord = agentsOn(f).find((a) => a.id === 'coord_juridico');
  const off = privateOffice(B, -7.35, -5.1, { rugCol: 0x4c5560, panel: 'juridico' });
  if (coord) { seats[coord.id] = { floor: f, ...off.seat }; extras.visitors.coord_juridico = off.visitor; }
  B.sprite(sectorSign('COORDENADOR JURÍDICO', jc, 0.4), -7.35, 2.85, -5.1);
  // biblioteca
  [-3.5, -1.6, 0.3, 2.2, 4.1].forEach((x, i) => bookshelf(B, x, -6.95, 0, 1.8, 20 + i));
  longTable(B, 0.3, -4.6, 2.4, 0.9, 3);
  B.sprite(sectorSign('BIBLIOTECA', '#5a3e28', 0.4), 0.3, 2.75, -5.4);
  // advogados
  const adv = agentsOn(f).filter((a) => a.id !== 'coord_juridico');
  const AP = [[-8.4, 0.4], [-6.5, 0.4], [-4.6, 0.4], [-8.4, 3.4], [-6.5, 3.4], [-4.6, 3.4]];
  adv.forEach((a, i) => { const q = AP[i]; seats[a.id] = { floor: f, ...workstation(B, q[0], q[1], 0, i + 2) }; tag(a, seats[a.id]); });
  bookshelf(B, -4.6, 4.0, 0, 1.8, 31); bookshelf(B, -2.7, 4.0, 0, 1.8, 32);
  partition(B, -9.7, -1.4, -5.6, -1.4, jc); partition(B, -0.9, -0.6, -0.9, 3.2, jc);
  B.sprite(sectorSign(sec.juridico.name.toUpperCase(), jc), -6.5, 1.35, 6.9);
  pois.push({ floor: f, type: 'window', pos: [-2.0, 6.95], face: 0 });
  // sala de pareceres
  const room = glassRoom(B, 2.6, 4.4, 4.4, 4.2, { back: true, door: 1.3 });
  longTable(B, 2.6, 4.4, 2.2, 1.0, 2);
  boardStand(B, 0.95, 4.4, Math.PI / 2, 'pareceres', 1.3);
  extras.meeting[f] = { center: [2.6, 4.4], r: 1.6, door: room.door };
  pois.push({ floor: f, type: 'meeting', pos: [2.6, 2.95], face: 0 });
  B.sprite(sectorSign('SALA DE PARECERES', '#2d6a7a', 0.4), 2.6, 2.75, 4.4);
  plant(B, -9.25, 6.8); plant(B, 6.2, -2.6, 0.8); bin(B, -0.4, -2.0);
  planterBox(B, -6.5, 7.0, 3.0, 0, 41);
}

function buildSegundo(B, ctx) {
  const { sec, seats, pois, extras, agentsOn, tag } = ctx; const f = 2;
  const on = (s) => agentsOn(f).filter((a) => a.sector === s);
  const put = (list, P, base = 0) => list.forEach((a, i) => { const q = P[i]; seats[a.id] = { floor: f, ...workstation(B, q[0], q[1], 0, i + base) }; tag(a, seats[a.id]); });
  // ---- Planejamento & Dados
  const pc = sec.planejamento.color;
  sectorZone(B, -9.7, -7.2, -0.6, -2.9, pc);
  partition(B, -9.7, -2.9, -5.6, -2.9, pc); partition(B, -4.2, -2.9, -0.6, -2.9, pc); partition(B, -0.6, -7.2, -0.6, -2.9, pc);
  put(on('planejamento'), [[-7.6, -5.4], [-4.4, -5.4], [-2.4, -5.4]]);
  wallPanel(B, -7.6, 1.9, -7.17, 0, 'curvaS', 2.6);
  wallPanel(B, -4.4, 1.95, -7.17, 0, 'bi1', 1.8);
  wallPanel(B, -2.05, 1.95, -7.17, 0, 'bi2', 1.8);
  B.sprite(sectorSign(sec.planejamento.name.toUpperCase(), pc), -5.9, 3.25, -7.0);
  // ---- Técnico & Qualidade
  const tc = sec.tecnico.color;
  sectorZone(B, -0.6, -7.2, 6.6, -2.9, tc);
  partition(B, -0.6, -2.9, 3.6, -2.9, tc);
  epiBench(B, 2.1, -6.75, 0);
  wallPanel(B, 4.9, 1.95, -7.17, 0, 'epi', 1.4);
  extinguisher(B, 6.3, -6.95); fileCabinet(B, 4.9, -6.85, 0, 3);
  put(on('tecnico'), [[0.7, -4.7], [2.6, -4.7], [4.5, -4.7]], 3);
  B.sprite(sectorSign(sec.tecnico.name.toUpperCase(), tc), 2.1, 2.95, -7.0);
  // ---- Financeiro & Custos
  const cc = sec.custos.color;
  sectorZone(B, -9.7, -0.9, -0.6, 7.2, cc);
  put(on('custos'), [[-7.6, 0.8], [-5.0, 0.8], [-7.6, 3.6]], 6);
  boardStand(B, -5.0, 3.9, 0, 'custos', 1.6);
  safeBox(B, -9.25, 2.4, Math.PI / 2);
  [3.6, 4.15, 4.7].forEach((z) => fileCabinet(B, -9.35, z, Math.PI / 2, 4));
  plant(B, -9.25, 6.8); plant(B, -1.1, -0.4, 0.8);
  pois.push({ floor: f, type: 'window', pos: [-3.5, 6.95], face: 0 });
  B.sprite(sectorSign(sec.custos.name.toUpperCase(), cc), -5.6, 1.25, 6.9);
  // ---- Comunicação & Documentação
  const mc = sec.comunicacao.color;
  sectorZone(B, -0.6, -0.9, 7.2, 7.2, mc);
  partition(B, -0.6, 1.8, -0.6, 5.8, mc);
  put(on('comunicacao'), [[0.9, 0.8], [3.0, 0.8], [5.1, 0.8]], 9);
  boardStand(B, 5.3, 1.1, 0, 'editorial', 1.6);
  cameraTripod(B, 5.0, 3.2, -0.6); magazineRack(B, 3.8, 6.8, 0);
  binderShelf(B, 5.8, 6.75, 0, 1.6, 8);
  roundTable(B, 2.0, 4.4, 0.6, 4, 0);
  extras.meeting[f] = { center: [2.0, 4.4], r: 1.55 };
  pois.push({ floor: f, type: 'meeting', pos: [3.15, 3.25], face: -Math.PI / 4 * 3 });
  pois.push({ floor: f, type: 'window', pos: [1.6, 6.95], face: 0 });
  B.sprite(sectorSign(sec.comunicacao.name.toUpperCase(), mc), 1.6, 1.25, 6.9);
}

function buildCobertura(B, ctx) {
  const { sec, seats, pois, extras, agentsOn } = ctx; const f = 3;
  const dc = sec.diretoria.color;
  sectorZone(B, -9.7, -7.2, 6.6, 7.2, dc);
  const dir = agentsOn(f).find((a) => a.id === 'diretor');
  const off = privateOffice(B, -7.35, -5.1, { rugCol: 0x6d5a48, panel: 'metas' });
  if (dir) { seats[dir.id] = { floor: f, ...off.seat }; extras.visitors.diretor = off.visitor; }
  B.sprite(sectorSign('DIRETOR', dc, 0.42), -7.35, 2.85, -5.1);
  // sala de reunião
  glassRoom(B, 1.4, -5.05, 5.0, 4.1, { door: 1.3, skipBack: true });
  longTable(B, 1.4, -5.05, 2.6, 1.1, 3);
  wallPanel(B, 1.4, 1.85, -7.17, 0, 'diretoria', 1.8);
  extras.meeting[f] = { center: [1.4, -5.05], r: 1.75 };
  pois.push({ floor: f, type: 'meeting', pos: [1.4, -2.45], face: Math.PI });
  B.sprite(sectorSign('SALA DE REUNIÃO', '#2d6a7a', 0.4), 1.4, 2.75, -5.05);
  // lounge
  rug(B, -8.9, 1.2, -2.6, 6.2, 0x8a7a66, 0.01);
  sofa(B, -5.8, 1.75, 0, 2.0); sofa(B, -8.3, 3.8, Math.PI / 2, 1.8); sofa(B, -3.2, 3.8, -Math.PI / 2, 1.8);
  coffeeTable(B, -5.8, 3.8, 1.3, 0.7);
  B.mesh(G.cyl(0.12, 0.12, 0.22, 10), getMat(0xd9a441, { r: 0.3, m: 0.6 }), -5.8, 0.555, 3.8, { noSolid: true });
  B.sprite(sectorSign('LOUNGE · DIRETORIA', dc, 0.42), -5.8, 2.75, 3.6);
  plant(B, -9.25, 0.8); plant(B, -2.1, 1.0, 0.9); plant(B, 6.2, -2.7, 0.9); plant(B, 6.2, 2.0, 0.9);
  for (const [x, len] of [[-6.6, 3.2], [0.6, 3.0], [5.6, 3.0]]) planterBox(B, x, 7.0, len, 0, 50 + x);
  pois.push({ floor: f, type: 'window', pos: [-2.8, 6.95], face: 0 });
  // assessoria, mesa bistrô e escultura
  workstation(B, 3.0, 0.9, 0, 1);
  roundTable(B, 3.4, 4.4, 0.5, 2, Math.PI / 2);
  rug(B, -1.6, 2.2, 0.4, 4.2, 0x6d5a48, 0.01);
  B.mesh(G.cyl(0.32, 0.36, 0.9, 16), C.white(), -0.6, 0.45, 3.2);
  B.mesh(G.torus(0.3, 0.09, 8, 24), getMat(0x84bd00, { r: 0.35, m: 0.5 }), -0.6, 1.3, 3.2, { ry: 0.6 });
  B.mesh(G.ico(0.16, 0), getMat(0x8a6420, { r: 0.35, m: 0.6 }), -0.6, 1.05, 3.2);
  // credenza com troféus
  B.box(2.2, 0.85, 0.45, C.woodDark(), 4.6, 0.425, -6.95);
  [4.0, 4.6, 5.2].forEach((x, i) => B.mesh(G.cyl(0.07, 0.1, 0.3 + i * 0.05, 10), getMat(0xd9a441, { r: 0.3, m: 0.7 }), x, 1.0 + i * 0.025, -6.95, { noSolid: true }));
}

// ===================================================================== casca, fachada, telhado e exterior
function shell(f) {
  const g = new THREE.Group();
  const wall = C.wall();
  g.add(M(G.box(20.2, 0.4, 15.2), getMat(FLOOR_COL[f], { r: 0.92 }), 0, -0.2, 0));
  g.add(M(G.box(20.3, 0.42, 0.12), getMat(0x5f6b79, { r: 0.7 }), 0, -0.2, 7.62));
  g.add(M(G.box(0.12, 0.42, 15.3), getMat(0x5f6b79, { r: 0.7 }), 10.12, -0.2, 0));
  g.add(M(G.box(20, WALL_H, 0.3), wall, 0, WALL_H / 2, -7.35));
  g.add(M(G.box(0.3, WALL_H, 15), wall, -9.85, WALL_H / 2, 0));
  g.add(M(G.box(20, 0.12, 0.34), getMat(0xb3bcc6), 0, 0.06, -7.2));
  g.add(M(G.box(0.34, 0.12, 15), getMat(0xb3bcc6), -9.7, 0.06, 0));
  const win = getMat(0xbfe0f3, { e: 0x6fa6cd, ei: 0.3, r: 0.25 }), fr = getMat(0x8f99a4, { r: 0.5, m: 0.3 });
  for (const z of [-5.6, -2.1, 1.6, 5.2]) { g.add(M(G.box(0.36, 1.5, 2.2), win, -9.85, 1.85, z)); g.add(M(G.box(0.38, 0.08, 2.3), fr, -9.85, 1.08, z)); }
  if (f === 0) {
    const frm = getMat(0x3a424e, { r: 0.4, m: 0.4 });
    [-1, 1].forEach((s) => g.add(M(G.box(0.14, 2.6, 0.2), frm, ENTRANCE.door[0] + s * 1.0, 1.3, 7.45)));
    g.add(M(G.box(2.3, 0.22, 0.2), frm, ENTRANCE.door[0], 2.7, 7.45));
  }
  const m = mergeGroup(g, { castShadow: true }); m.name = `casca-${f}`;
  return m;
}
function facade(f) {
  const g = new THREE.Group();
  const glass = getMat(0x7fa9c6, { r: 0.08, m: 0.4, opacity: 0.82 }), mul = getMat(0x2c3540, { r: 0.5, m: 0.3 });
  const span = getMat(0x3a424e, { r: 0.7 });
  const H = WALL_H;
  const front = (x0, x1) => { g.add(M(G.box(x1 - x0, H, 0.05), glass, (x0 + x1) / 2, H / 2, 7.55)); };
  if (f === 0) { front(-10.1, ENTRANCE.door[0] - 1.1); front(ENTRANCE.door[0] + 1.1, 10.1); g.add(M(G.box(2.2, 0.5, 0.05), glass, ENTRANCE.door[0], 3.0, 7.55)); }
  else front(-10.1, 10.1);
  g.add(M(G.box(0.05, H, 15.2), glass, 10.08, H / 2, 0));
  for (let x = -10; x <= 10.01; x += 2.5) if (!(f === 0 && Math.abs(x - ENTRANCE.door[0]) < 1.2)) g.add(M(G.box(0.1, H, 0.14), mul, x, H / 2, 7.58));
  for (let z = -7.5; z <= 7.51; z += 2.5) g.add(M(G.box(0.14, H, 0.1), mul, 10.1, H / 2, z));
  g.add(M(G.box(20.3, 0.1, 0.16), mul, 0, 1.0, 7.58)); g.add(M(G.box(0.16, 0.1, 15.3), mul, 10.1, 1.0, 0));
  if (f === 0) { // marquise da entrada (só aparece com a fachada, para não cobrir a portaria na vista interna)
    g.add(M(G.box(3.6, 0.14, 2.2), getMat(0x3a424e, { r: 0.5, m: 0.3 }), ENTRANCE.door[0], 3.0, 8.6));
    g.add(M(G.box(3.6, 0.1, 0.06), getMat(0x84bd00, { e: 0x84bd00, ei: 0.5 }), ENTRANCE.door[0], 3.0, 9.72));
  }
  g.add(M(G.box(20.4, 0.42, 0.16), span, 0, H + 0.2, 7.6)); g.add(M(G.box(0.16, 0.42, 15.4), span, 10.12, H + 0.2, 0));
  const m = mergeGroup(g); m.name = `fachada-${f}`; return m;
}
function roof() {
  const g = new THREE.Group(); const y = 4 * FH;
  g.add(M(G.box(20.3, 0.4, 15.3), getMat(0x8f99a4, { r: 0.9 }), 0, y - 0.2, 0));
  const par = getMat(0x3a424e, { r: 0.7 });
  g.add(M(G.box(20.3, 0.8, 0.2), par, 0, y + 0.4, 7.55)); g.add(M(G.box(20.3, 0.8, 0.2), par, 0, y + 0.4, -7.55));
  g.add(M(G.box(0.2, 0.8, 15.3), par, 10.05, y + 0.4, 0)); g.add(M(G.box(0.2, 0.8, 15.3), par, -10.05, y + 0.4, 0));
  const hv = getMat(0xb9c2cb, { r: 0.5, m: 0.4 });
  [[4.5, 2.0], [7.2, 2.0], [4.5, 4.8]].forEach(([x, z]) => { g.add(M(G.box(2.0, 1.1, 1.6), hv, x, y + 0.55, z)); g.add(M(G.cyl(0.55, 0.55, 0.08, 16), C.dark(), x, y + 1.14, z)); });
  g.add(M(G.box(2.4, 3.0, 1.8), getMat(0xc9d1d9, { r: 0.7 }), 8.2, y + 1.5, -6.3)); // casa de máquinas
  g.add(M(G.cyl(0.9, 0.9, 1.6, 16), getMat(0xe9eef3, { r: 0.6 }), -7.5, y + 0.8, 4.5));
  const m = mergeGroup(g, { castShadow: true }); m.name = 'telhado'; return m;
}
function outdoor() {
  const g = new THREE.Group(); const gy = -0.4;
  g.add(M(G.box(90, 0.2, 90), getMat(0xa9bfa0, { r: 1 }), 0, gy - 0.1, 0));
  g.add(M(G.box(30, 0.04, 26), getMat(0xd9dde2, { r: 0.95 }), 0, gy + 0.02, 1.5));
  g.add(M(G.box(90, 0.03, 6), getMat(0x5b6370, { r: 0.95 }), 0, gy + 0.02, 17));
  for (let x = -40; x <= 40; x += 4) g.add(M(G.box(2, 0.035, 0.18), getMat(0xf2f2f2, { r: 0.9 }), x, gy + 0.03, 17));
  // degrau e marquise da entrada
  g.add(M(G.box(3.0, 0.2, 0.8), getMat(0xb3bcc6), ENTRANCE.door[0], gy + 0.1, 8.0));
  [[-12.5, 9], [12.8, 8.5], [13.2, -3], [-13, -2.5], [-6.5, 11.2], [9.5, 11.5], [-13, -9], [13, -10]].forEach(([x, z], i) => tree(g, x, z, 0.9 + (i % 3) * 0.15));
  const m = mergeGroup(g, { castShadow: true }); m.name = 'exterior'; return m;
}

// ===================================================================== montagem
export function buildBuilding({ scene, agents, sectors, floors }) {
  const sec = Object.fromEntries(sectors.map((s) => [s.id, s]));
  const floorOf = (a) => a.floor ?? sec[a.sector]?.floor ?? 0;
  const agentsOn = (f) => agents.filter((a) => floorOf(a) === f);
  const seats = {}, pois = [];
  const extras = { teamDesks: [], meeting: {}, visitors: {}, reception: null };
  const groups = [], shells = [], facades = [], grids = [], elevatorDoors = [];
  const tagOf = {};
  const builders = [buildTerreo, buildJuridico, buildSegundo, buildCobertura];
  for (let f = 0; f < 4; f++) {
    const B = new FloorBuilder(f);
    const tag = (a, seat) => {
      const [fx, fz] = [Math.sin(seat.rot), Math.cos(seat.rot)];
      tagOf[a.id] = B.sprite(nameTag(a.short || a.name, sec[a.sector]?.color || '#84BD00'), seat.pos[0] + fx * 0.9, 1.75, seat.pos[1] + fz * 0.9);
    };
    const ctx = { sec, seats, pois, extras, agentsOn, tag };
    elevatorDoors[f] = elevatorCore(B, f, floors);
    services(B, pois, f);
    builders[f](B, ctx);
    const { group, solids } = B.bake();
    group.position.y = f * FH; scene.add(group); groups.push(group);
    const sh = shell(f); sh.position.y = f * FH; scene.add(sh); shells.push(sh);
    const fa = facade(f); fa.position.y = f * FH; facades.push(fa);
    // ---- grade de navegação
    const grid = new NavGrid(BOUNDS);
    for (const [x0, z0, x1, z1] of solids) grid.blockRect(x0, z0, x1, z1, PAD);
    grid.blockRect(-10, -7.5, 10, -7.2, PAD); grid.blockRect(-10, -7.5, -9.7, 7.5, PAD);  // paredes
    grid.blockRect(-10, 7.3, 10, 7.5); grid.blockRect(9.75, -7.5, 10, 7.5);              // bordas abertas
    grids.push(grid);
  }
  // pilhas: andares abaixo do visível (casca + fachada) juntados por material → poucas chamadas de desenho
  const stacks = [null];
  for (let n = 1; n <= 4; n++) {
    const c = new THREE.Group();
    for (let f = 0; f < n; f++) { c.add(shells[f].clone(), facades[f].clone()); }
    const st = mergeGroup(c, { castShadow: n === 4 }); st.name = `pilha-${n}`; scene.add(st); stacks.push(st);
  }
  // folhas de vidro da porta de entrada (abrem na chegada do usuário)
  const entry = new THREE.Group(); entry.name = 'porta-entrada'; scene.add(entry);
  const doorLeafs = [-1, 1].map((s) => { const l = M(G.box(0.96, 2.45, 0.04), C.glass(), ENTRANCE.door[0] + s * 0.5, 1.25, 7.45); l.userData.x0 = l.position.x; l.userData.s = s; entry.add(l); return l; });
  const rf = roof(); scene.add(rf);
  const out = outdoor(); scene.add(out);
  return { groups, shells, stacks, doorLeafs, roof: rf, outdoor: out, grids, seats, pois, extras, elevatorDoors, tagOf };
}
