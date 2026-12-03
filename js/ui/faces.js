// Rosto do especialista: avatar plano em vetor (js/ui/avatar-icon.js) a partir da aparência do config.
import { h, agentById, sectorById, initials } from './dom.js';
import { avatarEl } from './avatar-icon.js';

export function agentFace(agentId, cls = 'face') {
  const a = agentById[agentId];
  if (a?.look) return avatarEl(a.look, { seed: a.id, cls });
  const color = sectorById[a?.sector]?.color || '#5F6B79';
  return h('span.' + cls + '.face-ini', { 'aria-hidden': 'true', style: `--c:${color}` }, initials(a?.short || a?.name || agentId));
}
