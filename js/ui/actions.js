// Ações do fluxo de aval (validar, dar aval, devolver), compartilhadas pelo visualizador e pelo quadro.
import { api } from '../api.js';
import { toast, agentById } from './dom.js';
import { scene } from './scene-bridge.js';
import { docs } from './docs.js';

/** POST /api/docs/:id/<action>. Lança o erro da API (inclusive 409 self_approval). */
export async function docAction(id, action, extra = {}) {
  const j = await api.json('POST', `/api/docs/${encodeURIComponent(id)}/${action}`, extra);
  if (j.doc) docs.put(j.doc);
  return j.doc;
}

/** Efeitos na cena e aviso depois de uma ação bem-sucedida. */
export function afterAction(action, prevStatus) {
  if (action === 'approve') {
    scene.setFloor(3);
    scene.bubble('diretor', '✓ APROVADO', 'ok');
    toast('Aval registrado — download liberado.', 'ok');
  } else if (action === 'validate') {
    scene.setFloor(1);
    scene.bubble('coord_juridico', '✓ VALIDADO', 'ok');
    scene.deliver('coord_juridico', 'diretor');
    toast('Validado — o Coordenador Jurídico leva o documento ao Diretor.', 'ok');
  } else if (action === 'return') {
    const who = prevStatus === 'pendente_juridico' ? 'coord_juridico' : 'diretor';
    scene.setFloor(agentById[who]?.floor ?? 0);
    scene.bubble(who, '↩ DEVOLVIDO', 'crit');
    toast('Documento devolvido com a observação.', 'warn');
  }
}

export const ACTION_WORD = { validate: 'validação', approve: 'aval', return: 'devolução' };
