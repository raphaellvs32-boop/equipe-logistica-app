// Áudio (.mp3) e acesso à narração do backend (POST /api/tts).
import { downloadBlob, safeFileName, progress } from './util.js';

export function ttsError(e) {
  const code = e && e.code;
  if (code === 'tts_off' || (e && e.status === 501)) {
    return 'A narração por voz ainda não foi ativada no servidor. Peça ao responsável pelo portal para configurar a voz e tente de novo.';
  }
  if (e && (e.status === 401 || code === 'unauthorized')) return 'Sua sessão expirou. Entre de novo para baixar o áudio.';
  if (e && (e.status === 403 || e.status === 409)) return 'A narração só fica disponível depois do aval do Diretor.';
  if (e && e.status === 404) return 'Documento não encontrado. Atualize a lista e tente de novo.';
  const msg = e && e.message ? String(e.message) : '';
  return 'Não foi possível gerar a narração agora' + (msg ? `: ${msg}` : '.') ;
}

export async function fetchTts(api, body) {
  if (!api || typeof api.binary !== 'function') throw Object.assign(new Error('Conexão com o servidor indisponível.'), { code: 'no_api' });
  const blob = await api.binary('POST', '/api/tts', body);
  if (!blob || !blob.size) throw Object.assign(new Error('O servidor devolveu um áudio vazio.'), { code: 'empty' });
  return blob;
}

export async function exportAudio(doc, md, { api, onProgress } = {}) {
  progress(onProgress, 'Gerando a narração do documento… isso pode levar alguns segundos.', { value: 0.1 });
  let blob;
  try { blob = await fetchTts(api, { docId: doc.id }); } catch (e) {
    const err = new Error(ttsError(e)); err.code = e && e.code; throw err;
  }
  const mp3 = blob.type === 'audio/mpeg' ? blob : new Blob([blob], { type: 'audio/mpeg' });
  downloadBlob(mp3, safeFileName(doc.title) + '.mp3');
  progress(onProgress, 'Áudio baixado.', { value: 1, kind: 'ok' });
}
