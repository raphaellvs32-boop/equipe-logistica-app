// Rosto do especialista: retrato em pixel art quando o motor oferece (drawAvatarPortrait); senão, iniciais na cor do setor.
import { h, agentById, sectorById, initials } from './dom.js';
import { scene } from './scene-bridge.js';

export function agentFace(agentId, cls = 'face') {
  const a = agentById[agentId];
  const color = sectorById[a?.sector]?.color || '#5F6B79';
  if (a && scene.hasPortrait) {
    const c = h('canvas.' + cls + '.face-px', { 'aria-hidden': 'true' });
    if (scene.portrait(a.look, c)) return c;
  }
  return h('span.' + cls + '.face-ini', { 'aria-hidden': 'true', style: `--c:${color}` }, initials(a?.short || a?.name || agentId));
}
