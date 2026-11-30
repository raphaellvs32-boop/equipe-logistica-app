// Navegação por andar: grade de ocupação (0,25 m) gerada a partir das caixas dos móveis
// + A* (8 vizinhos, sem cortar quinas) + suavização por linha de visada.
// Dono: Motor 3D.

export const CELL = 0.25;

export class NavGrid {
  /** @param {{minX:number,maxX:number,minZ:number,maxZ:number,cell?:number}} b */
  constructor({ minX, maxX, minZ, maxZ, cell = CELL }) {
    this.minX = minX; this.minZ = minZ; this.cell = cell;
    this.w = Math.round((maxX - minX) / cell);
    this.h = Math.round((maxZ - minZ) / cell);
    this.blocked = new Uint8Array(this.w * this.h);
  }
  // ---- conversões
  cx(x) { return Math.floor((x - this.minX) / this.cell); }
  cz(z) { return Math.floor((z - this.minZ) / this.cell); }
  center(i, j) { return [this.minX + (i + 0.5) * this.cell, this.minZ + (j + 0.5) * this.cell]; }
  inside(i, j) { return i >= 0 && j >= 0 && i < this.w && j < this.h; }
  isFreeCell(i, j) { return this.inside(i, j) && !this.blocked[j * this.w + i]; }
  isFree(x, z) { return this.isFreeCell(this.cx(x), this.cz(z)); }

  /** bloqueia o retângulo [x0,x1]×[z0,z1] (coordenadas do andar), inflado por pad */
  blockRect(x0, z0, x1, z1, pad = 0) {
    const i0 = Math.max(0, this.cx(x0 - pad)), i1 = Math.min(this.w - 1, this.cx(x1 + pad - 1e-6));
    const j0 = Math.max(0, this.cz(z0 - pad)), j1 = Math.min(this.h - 1, this.cz(z1 + pad - 1e-6));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) this.blocked[j * this.w + i] = 1;
  }
  /** libera um retângulo (vãos de porta etc.) */
  clearRect(x0, z0, x1, z1) {
    const i0 = Math.max(0, this.cx(x0)), i1 = Math.min(this.w - 1, this.cx(x1 - 1e-6));
    const j0 = Math.max(0, this.cz(z0)), j1 = Math.min(this.h - 1, this.cz(z1 - 1e-6));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) this.blocked[j * this.w + i] = 0;
  }

  /** célula livre mais próxima (busca em largura), ou null */
  nearestFree(x, z, maxR = 4) {
    let i = Math.min(this.w - 1, Math.max(0, this.cx(x))), j = Math.min(this.h - 1, Math.max(0, this.cz(z)));
    if (this.isFreeCell(i, j)) return [i, j];
    const lim = Math.ceil(maxR / this.cell);
    let best = null, bd = Infinity;
    for (let r = 1; r <= lim; r++) {
      for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
        const a = i + di, b = j + dj;
        if (!this.isFreeCell(a, b)) continue;
        const [px, pz] = this.center(a, b); const d = (px - x) ** 2 + (pz - z) ** 2;
        if (d < bd) { bd = d; best = [a, b]; }
      }
      if (best) return best;
    }
    return null;
  }
  nearestFreePoint(x, z, maxR = 4) {
    if (this.isFree(x, z)) return [x, z];
    const c = this.nearestFree(x, z, maxR); return c ? this.center(c[0], c[1]) : [x, z];
  }

  /** linha de visada entre dois pontos, amostrando o segmento */
  los(ax, az, bx, bz) {
    const d = Math.hypot(bx - ax, bz - az); const n = Math.max(1, Math.ceil(d / (this.cell * 0.35)));
    for (let k = 0; k <= n; k++) {
      const t = k / n; if (!this.isFree(ax + (bx - ax) * t, az + (bz - az) * t)) return false;
    }
    return true;
  }

  /** A* entre dois pontos. Retorna [[x,z],...] começando em from e terminando em to (ou no livre mais próximo). */
  findPath(from, to) {
    const s = this.nearestFree(from[0], from[1]); const g = this.nearestFree(to[0], to[1]);
    if (!s || !g) return [from.slice(), to.slice()];
    const goalPt = this.isFree(to[0], to[1]) ? to.slice() : this.center(g[0], g[1]);
    const startPt = from.slice();
    if (s[0] === g[0] && s[1] === g[1]) return [startPt, goalPt];
    const W = this.w, N = W * this.h;
    const gScore = new Float32Array(N).fill(Infinity);
    const came = new Int32Array(N).fill(-1);
    const closed = new Uint8Array(N);
    const heap = new MinHeap();
    const si = s[1] * W + s[0], gi = g[1] * W + g[0];
    const h = (i) => { const dx = Math.abs((i % W) - g[0]), dz = Math.abs(((i / W) | 0) - g[1]); return Math.max(dx, dz) + 0.41421356 * Math.min(dx, dz); };
    gScore[si] = 0; heap.push(si, h(si));
    const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.41421356], [1, -1, 1.41421356], [-1, 1, 1.41421356], [-1, -1, 1.41421356]];
    let found = false;
    while (heap.size) {
      const cur = heap.pop();
      if (cur === gi) { found = true; break; }
      if (closed[cur]) continue; closed[cur] = 1;
      const ci = cur % W, cj = (cur / W) | 0;
      for (const [di, dj, cost] of DIRS) {
        const ni = ci + di, nj = cj + dj;
        if (!this.isFreeCell(ni, nj)) continue;
        if (di && dj && (!this.isFreeCell(ci + di, cj) || !this.isFreeCell(ci, cj + dj))) continue; // sem cortar quina
        const n = nj * W + ni; if (closed[n]) continue;
        const ng = gScore[cur] + cost;
        if (ng < gScore[n]) { gScore[n] = ng; came[n] = cur; heap.push(n, ng + h(n)); }
      }
    }
    if (!found) return [startPt, goalPt];
    const cells = []; for (let c = gi; c !== -1; c = came[c]) cells.push(c);
    cells.reverse();
    const raw = cells.map((c) => this.center(c % W, (c / W) | 0));
    raw[0] = this.isFree(startPt[0], startPt[1]) ? startPt : raw[0];
    raw[raw.length - 1] = goalPt;
    // suavização: puxa a corda (mantém só os pontos necessários para a linha de visada)
    const out = [raw[0]]; let anchor = 0;
    while (anchor < raw.length - 1) {
      let k = raw.length - 1;
      while (k > anchor + 1 && !this.los(raw[anchor][0], raw[anchor][1], raw[k][0], raw[k][1])) k--;
      out.push(raw[k]); anchor = k;
    }
    if (out[0] !== startPt) out.unshift(startPt);
    return out;
  }
}

class MinHeap {
  constructor() { this.k = []; this.p = []; }
  get size() { return this.k.length; }
  push(key, pri) {
    const k = this.k, p = this.p; k.push(key); p.push(pri);
    let i = k.length - 1;
    while (i > 0) { const par = (i - 1) >> 1; if (p[par] <= p[i]) break; [k[i], k[par]] = [k[par], k[i]]; [p[i], p[par]] = [p[par], p[i]]; i = par; }
  }
  pop() {
    const k = this.k, p = this.p; const top = k[0]; const lk = k.pop(), lp = p.pop();
    if (k.length) {
      k[0] = lk; p[0] = lp; let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1; let m = i;
        if (l < k.length && p[l] < p[m]) m = l;
        if (r < k.length && p[r] < p[m]) m = r;
        if (m === i) break;
        [k[i], k[m]] = [k[m], k[i]]; [p[i], p[m]] = [p[m], p[i]]; i = m;
      }
    }
    return top;
  }
}

/** objeto `nav` do world (§6.2) a partir de uma grade por andar */
export function createNav(grids) {
  return {
    grids,
    findPath(floor, from, to) { const g = grids[floor]; return g ? g.findPath(from, to) : [from.slice(), to.slice()]; },
    isFree(floor, x, z) { const g = grids[floor]; return g ? g.isFree(x, z) : true; },
    nearestFree(floor, x, z) { const g = grids[floor]; return g ? g.nearestFreePoint(x, z) : [x, z]; },
  };
}
