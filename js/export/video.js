// Vídeo (.webm): slides desenhados em canvas + narração de cada slide (POST /api/tts {docId, part}),
// gravados em tempo real com MediaRecorder.
import { extractSlides, extractCover, formatDateTimeBR } from '../markdown.js';
import { downloadBlob, safeFileName, progress, loadScript } from './util.js';
import { fetchTts, ttsError } from './audio.js';
import { W, H, drawCover, drawSlide, drawProgress } from './slide-canvas.js';

const GAP = 0.6;          // pausa após a narração (s)
const SILENT = 5;         // slide sem áudio (s)
const COVER = 3;          // capa (s)
const MIME = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];

export function videoSupport() {
  const AC = window.AudioContext || window.webkitAudioContext;
  const ok = typeof window.MediaRecorder === 'function' && !!AC &&
    typeof HTMLCanvasElement !== 'undefined' && typeof HTMLCanvasElement.prototype.captureStream === 'function';
  const mime = ok ? (MIME.find((m) => { try { return MediaRecorder.isTypeSupported(m); } catch (e) { return false; } }) || '') : '';
  return { ok, mime };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function exportVideo(doc, md, { api, onProgress } = {}) {
  const sup = videoSupport();
  if (!sup.ok) throw new Error('Este navegador não consegue gravar vídeo. Use o Google Chrome, o Microsoft Edge ou o Firefox atualizados no computador.');
  const slides = extractSlides(md);
  if (!slides.length) throw new Error('O documento não tem seções ("## Título") para virar slides.');
  const cover = extractCover(md);
  const meta = { title: doc.title || cover.title || 'Documento', status: cover.status, date: formatDateTimeBR(doc.approvedAt || doc.updatedAt || doc.createdAt) };
  const total = slides.length + 1;

  const AC = window.AudioContext || window.webkitAudioContext;
  const actx = new AC();
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:fixed;left:-20000px;top:0;width:640px;height:360px;pointer-events:none;';
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  let stream = null, ticker = null;

  try {
    // 1) narração de cada slide
    const buffers = new Array(slides.length).fill(null);
    let voiceOff = false, failed = 0;
    for (let i = 0; i < slides.length; i++) {
      if (voiceOff) break;
      progress(onProgress, `Preparando a narração do slide ${i + 1} de ${slides.length}…`, { value: 0.05 + 0.25 * (i / slides.length) });
      try {
        const blob = await fetchTts(api, { docId: doc.id, part: i });
        const buf = await blob.arrayBuffer();
        buffers[i] = await actx.decodeAudioData(buf);
      } catch (e) {
        if (e && (e.code === 'tts_off' || e.status === 501)) {
          voiceOff = true;
          progress(onProgress, 'A voz não está ativada no servidor: o vídeo será gerado sem narração.', { kind: 'warn' });
        } else if (e && (e.status === 401 || e.status === 403 || e.status === 409 || e.code === 'no_api')) {
          throw new Error(ttsError(e));
        } else {
          failed++;
        }
      }
    }
    if (failed) progress(onProgress, `Não foi possível narrar ${failed} slide(s); eles aparecem sem áudio por ${SILENT} segundos.`, { kind: 'warn' });

    // 2) gravação
    const scenes = [{ cover: true, dur: COVER }].concat(slides.map((s, i) => ({ slide: s, buffer: buffers[i], dur: buffers[i] ? buffers[i].duration + GAP : SILENT })));
    const totalDur = scenes.reduce((a, s) => a + s.dur, 0);
    if (actx.state === 'suspended') { try { await actx.resume(); } catch (e) { /* segue sem áudio audível */ } }
    const dest = actx.createMediaStreamDestination();
    // fonte silenciosa contínua: mantém a trilha de áudio ativa entre os slides
    const keep = actx.createConstantSource ? actx.createConstantSource() : null;
    if (keep) { const g = actx.createGain(); g.gain.value = 0; keep.connect(g).connect(dest); keep.start(); }
    const draw = (sc, i) => (sc.cover ? drawCover(ctx, meta, total) : drawSlide(ctx, sc.slide, i + 1, total));
    draw(scenes[0], 0);
    stream = new MediaStream([...canvas.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()]);
    const opts = { videoBitsPerSecond: 2500000, audioBitsPerSecond: 128000 };
    if (sup.mime) opts.mimeType = sup.mime;
    const rec = new MediaRecorder(stream, opts);
    const chunks = [];
    rec.ondataavailable = (ev) => { if (ev.data && ev.data.size) chunks.push(ev.data); };
    const stopped = new Promise((res, rej) => { rec.onstop = res; rec.onerror = (ev) => rej(ev.error || new Error('erro na gravação')); });

    let current = 0, sceneStart = 0, elapsed = 0;
    ticker = setInterval(() => {
      const sc = scenes[current];
      draw(sc, current);
      drawProgress(ctx, (performance.now() - sceneStart) / (sc.dur * 1000));
    }, 1000 / 30);

    rec.start(1000);
    const t0 = performance.now();
    for (current = 0; current < scenes.length; current++) {
      const sc = scenes[current];
      sceneStart = performance.now();
      draw(sc, current);
      if (sc.buffer) {
        const src = actx.createBufferSource();
        src.buffer = sc.buffer;
        src.connect(dest);
        src.start();
      }
      const left = Math.max(0, Math.round(totalDur - elapsed));
      progress(onProgress, current === 0
        ? `Gravando o vídeo: capa (cerca de ${left} s no total)…`
        : `Gravando o slide ${current + 1} de ${total} (faltam cerca de ${left} s)…`, { value: 0.3 + 0.65 * (elapsed / totalDur), slide: current + 1, total });
      await sleep(sc.dur * 1000);
      elapsed += sc.dur;
    }
    clearInterval(ticker); ticker = null;
    rec.stop();
    await stopped;
    const realMs = performance.now() - t0;

    progress(onProgress, 'Finalizando o arquivo de vídeo…', { value: 0.97 });
    let blob = new Blob(chunks, { type: 'video/webm' });
    if (!blob.size) throw new Error('A gravação terminou sem conteúdo. Tente de novo com a aba do portal visível.');
    try {
      const fix = await loadScript('fix-webm-duration-1.0.6.js', 'ysFixWebmDuration');
      blob = await fix(blob, realMs, { logger: false });
    } catch (e) { /* sem duração gravada o vídeo ainda toca normalmente */ }
    downloadBlob(blob, safeFileName(doc.title) + '.webm');
    progress(onProgress, `Vídeo baixado (${total} slides, ${Math.round(realMs / 1000)} s).`, { value: 1, kind: 'ok' });
  } finally {
    if (ticker) clearInterval(ticker);
    if (stream) stream.getTracks().forEach((t) => t.stop());
    try { await actx.close(); } catch (e) { /* já fechado */ }
    canvas.remove();
  }
}
