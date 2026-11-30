// Cache de materiais compartilhado por todo o 3D. Dono: coordenação.
// Regra: NUNCA criar MeshStandardMaterial direto em código de cena; usar getMat().
// Materiais iguais (mesma cor + opções) são reaproveitados — base para baixar as chamadas de desenho.
import * as THREE from 'three';

const cache = new Map();

/**
 * @param {number|string} color  0xRRGGBB ou '#RRGGBB'
 * @param {{r?:number,m?:number,e?:number,ei?:number,opacity?:number,basic?:boolean}} o
 *   r=roughness (0.82), m=metalness (0), e=emissive, ei=emissiveIntensity, opacity (<1 = transparente), basic=MeshBasicMaterial
 */
export function getMat(color, o = {}) {
  const c = typeof color === 'string' ? parseInt(color.replace('#', ''), 16) : color;
  const key = [c, o.r ?? 0.82, o.m ?? 0, o.e ?? 0, o.ei ?? 1, o.opacity ?? 1, o.basic ? 1 : 0].join('|');
  let m = cache.get(key);
  if (!m) {
    if (o.basic) m = new THREE.MeshBasicMaterial({ color: c });
    else m = new THREE.MeshStandardMaterial({
      color: c, roughness: o.r ?? 0.82, metalness: o.m ?? 0,
      emissive: o.e ?? 0x000000, emissiveIntensity: o.ei ?? 1,
    });
    if ((o.opacity ?? 1) < 1) { m.transparent = true; m.opacity = o.opacity; m.depthWrite = false; }
    cache.set(key, m);
  }
  return m;
}

export function materialCount() { return cache.size; }
