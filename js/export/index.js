// Ponto de entrada da exportação (§9): exportDoc(doc, fmt, { api, onProgress }) dispara o download.
// onProgress(mensagem, { value?: 0..1, kind?: 'ok'|'warn', slide?, total? }) — mensagens em português.
// As bibliotecas pesadas só são carregadas quando o formato é pedido.
import { finalMd } from '../markdown.js';
import { exportHtml, exportPdf } from './html.js';
import { progress } from './util.js';

export const FORMATS = [
  { id: 'word', name: 'Word (.docx)', ext: 'docx' },
  { id: 'excel', name: 'Excel (.xlsx)', ext: 'xlsx' },
  { id: 'pptx', name: 'PowerPoint (.pptx)', ext: 'pptx' },
  { id: 'pdf', name: 'PDF (imprimir)', ext: 'pdf' },
  { id: 'html', name: 'Página HTML (.html)', ext: 'html' },
  { id: 'audio', name: 'Áudio narrado (.mp3)', ext: 'mp3' },
  { id: 'video', name: 'Vídeo com slides (.webm)', ext: 'webm' },
];

const ALIAS = { docx: 'word', doc: 'word', xlsx: 'excel', xls: 'excel', ppt: 'pptx', powerpoint: 'pptx', mp3: 'audio', webm: 'video' };

const LOADERS = {
  word: () => import('./word.js').then((m) => m.exportWord),
  excel: () => import('./excel.js').then((m) => m.exportExcel),
  pptx: () => import('./pptx.js').then((m) => m.exportPptx),
  audio: () => import('./audio.js').then((m) => m.exportAudio),
  video: () => import('./video.js').then((m) => m.exportVideo),
};

export async function exportDoc(doc, fmt, { api, onProgress } = {}) {
  if (!doc || typeof doc !== 'object') throw new Error('Nenhum documento selecionado para exportar.');
  const f = ALIAS[String(fmt || '').toLowerCase()] || String(fmt || '').toLowerCase();
  const md = finalMd(doc);
  const opts = { api, onProgress };

  // HTML e PDF não esperam nada antes: o PDF precisa abrir a janela ainda no clique do usuário.
  if (f === 'pdf') return exportPdf(doc, md, opts);
  if (f === 'html') return exportHtml(doc, md, opts);

  const load = LOADERS[f];
  if (!load) throw new Error(`Formato de exportação desconhecido: "${fmt}".`);
  if ((f === 'audio' || f === 'video') && doc.status && doc.status !== 'aprovado') {
    throw new Error('A narração só fica disponível depois do aval do Diretor.');
  }
  if (f !== 'audio' && !md.trim()) throw new Error('O documento está vazio: não há conteúdo para exportar.');
  progress(onProgress, 'Preparando a exportação…', { value: 0.02 });
  let run;
  try { run = await load(); } catch (e) {
    throw new Error('Não foi possível carregar o módulo de exportação. Verifique a conexão e tente de novo.');
  }
  return run(doc, md, opts);
}
