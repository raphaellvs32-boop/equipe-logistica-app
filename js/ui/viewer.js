// Visualizador de documento: conteúdo, fontes, histórico e ações (validar, aval, devolver, baixar).
import { OUTPUTS } from '../config.js';
import { api, startRun } from '../api.js';
import { h, esc, openDialog, toast, fmtDate, agentById, agentName, statusChip } from './dom.js';
import { scene } from './scene-bridge.js';
import { docs } from './docs.js';

// ---------------------------------------------------------------- Markdown (Exportação) com reserva
const fallbackMd = {
  mdToHtml: (md) => String(md || '').split(/\n{2,}/).map((p) => `<p class="plain">${esc(p).replace(/\n/g, '<br>')}</p>`).join(''),
  finalMd: (doc) => {
    if (doc.status !== 'aprovado') return doc.md || '';
    const stamp = `Status: APROVADO — aval de ${doc.approvedBy || '—'} em ${fmtDate(doc.approvedAt)} (registrado no portal)`;
    const re = /^.*Status:\s*RASCUNHO.*$/m;
    return re.test(doc.md || '') ? doc.md.replace(re, stamp) : stamp + '\n\n' + (doc.md || '');
  },
};
let mdP = null;
const loadMd = () => (mdP ||= import('../markdown.js')
  .then((m) => ({ mdToHtml: m.mdToHtml || fallbackMd.mdToHtml, finalMd: m.finalMd || fallbackMd.finalMd, real: true }))
  .catch(() => ({ ...fallbackMd, real: false })));

let exportP = null;
const loadExport = () => (exportP ||= import('../export/index.js').then((m) => (typeof m.exportDoc === 'function' ? m.exportDoc : null)).catch(() => null));

const ACTIONS = { generate: 'gerou', create: 'pediu', request: 'pediu', validate: 'validou (Jurídico)', approve: 'deu o aval', return: 'devolveu', retry: 'pediu nova geração', error: 'registrou erro', done: 'concluiu a geração' };
const outName = (id) => OUTPUTS.find((o) => o.id === id)?.name || id;

let currentDlg = null;

/** Abre o documento (busca a versão completa). */
export async function openViewer(id) {
  let doc;
  try { doc = (await api.json('GET', '/api/docs/' + encodeURIComponent(id))).doc; }
  catch (e) { toast('Não foi possível abrir o documento: ' + e.message, 'crit'); return; }
  docs.put(doc);
  const md = await loadMd();
  currentDlg?.close();

  const titleEl = h('h2', { id: 'vTitle' });
  const metaEl = h('div.v-meta');
  const body = h('div.v-body', { tabindex: '0', 'aria-label': 'Conteúdo do documento' });
  const foot = h('footer.v-foot');
  const closeBtn = h('button.icon-btn', { type: 'button', 'aria-label': 'Fechar documento', id: 'vClose' }, '×');
  let unsub = null;

  const dlg = openDialog({
    label: 'Documento',
    className: 'viewer-dlg',
    onClose: () => { unsub?.(); if (currentDlg === dlg) currentDlg = null; },
    content: [h('header.dlg-head', {}, h('div', {}, titleEl, metaEl), closeBtn), body, foot],
  });
  currentDlg = dlg;
  closeBtn.addEventListener('click', () => dlg.close());
  dlg.panel.setAttribute('aria-labelledby', 'vTitle');

  function render() {
    titleEl.textContent = doc.title || '(sem título)';
    metaEl.replaceChildren(statusChip(doc.status),
      h('span', {}, `${agentName(doc.agent)} · por ${doc.createdBy || '—'} · ${fmtDate(doc.createdAt)}${doc.output ? ' · ' + outName(doc.output) : ''}`));
    renderBody();
    renderFoot();
    if (!dlg.panel.contains(document.activeElement)) dlg.panel.focus();   // o foco não pode cair fora do diálogo
  }

  function renderBody() {
    const parts = [];
    if (doc.status === 'gerando') {
      parts.push(h('div.v-state', {}, h('span.spin.big', { 'aria-hidden': 'true' }),
        h('p', {}, `${agentName(doc.agent)} está gerando este documento. Você pode fechar esta janela — o pedido continua e você recebe um aviso ao terminar.`)));
    } else if (doc.status === 'erro') {
      parts.push(h('div.note.n-crit', { role: 'note' }, h('b', {}, 'A geração falhou. '), doc.error || 'Sem detalhes do servidor.'));
    }
    if (doc.truncated) parts.push(h('div.note.n-warn', {}, h('b', {}, 'Atenção: '), 'a resposta da IA foi cortada por tamanho. Confira o final do documento.'));
    if (doc.md) {
      const art = h('article.md', { html: md.mdToHtml(md.finalMd(doc)) });
      if (!md.real) art.classList.add('md-plain');
      parts.push(art);
    }
    if (doc.sources?.length) {
      parts.push(h('section.v-sources', {}, h('h3', {}, 'Fontes consultadas'),
        h('ol', {}, ...doc.sources.map((s) => {
          let safe = '';
          try { const u = new URL(s.url); if (u.protocol === 'https:' || u.protocol === 'http:') safe = u.href; } catch { /* ignora */ }
          return h('li', {}, safe ? h('a', { href: safe, target: '_blank', rel: 'noopener noreferrer' }, s.title || safe) : (s.title || s.url || ''));
        }))));
    }
    if (doc.history?.length) {
      parts.push(h('section.v-hist', {}, h('h3', {}, 'Histórico'),
        h('ol', {}, ...doc.history.map((x) => h('li', {},
          h('time', { datetime: x.at || '' }, fmtDate(x.at)), ' — ', h('b', {}, x.by || '—'), ' ', ACTIONS[x.action] || x.action,
          x.self ? h('span.self', {}, ' (autoaprovado)') : null,
          x.note ? h('q', {}, x.note) : null)))));
    }
    body.replaceChildren(...parts);
  }

  // --- ações
  function renderFoot() {
    foot.replaceChildren();
    const s = doc.status;
    if (s === 'pendente_juridico' || s === 'pendente_diretor') {
      const main = s === 'pendente_juridico'
        ? h('button.btn', { type: 'button', id: 'actValidate', onclick: () => act('validate') }, 'Validar (Coordenador Jurídico)')
        : h('button.btn', { type: 'button', id: 'actApprove', onclick: () => act('approve') }, 'Dar aval (Diretor)');
      foot.append(main, h('button.btn.sec.crit-text', { type: 'button', id: 'actReturn', onclick: showReturn }, 'Devolver'),
        h('span.grow'), h('span.hint', {}, 'Download liberado após o aval do Diretor.'));
    } else if (s === 'aprovado') {
      foot.append(downloadBox());
    } else if (s === 'erro') {
      foot.append(h('button.btn', { type: 'button', id: 'actRetry', onclick: retry }, 'Tentar de novo'), h('span.grow'));
    } else if (s === 'devolvido') {
      foot.append(h('span.hint', {}, 'Devolvido. Faça um novo pedido com os ajustes indicados no histórico.'));
    } else if (s === 'gerando') {
      foot.append(h('span.hint', {}, 'Aguardando o especialista terminar…'));
    }
  }

  function busy(on) { foot.querySelectorAll('button,select,textarea').forEach((b) => { b.disabled = on; }); }

  async function act(action, extra = {}) {
    busy(true);
    const prevStatus = doc.status;
    try {
      const j = await api.json('POST', `/api/docs/${encodeURIComponent(doc.id)}/${action}`, extra);
      doc = j.doc || doc;
      docs.put(doc);
      render();
      after(action, prevStatus);
    } catch (e) {
      if (e.status === 409 && e.code === 'self_approval') { busy(false); confirmSelf(action, extra); return; }
      busy(false);
      toast(e.message, 'crit');
    }
  }

  function after(action, prevStatus) {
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

  function confirmSelf(action, extra) {
    const what = action === 'validate' ? 'validação' : 'aval';
    const yes = h('button.btn', { type: 'button', id: 'selfYes', onclick: () => act(action, { ...extra, confirmSelf: true }) }, `Confirmar ${what}`);
    const box = h('div.inline-confirm', { role: 'alertdialog', 'aria-labelledby': 'selfMsg' },
      h('p', { id: 'selfMsg' }, h('b', {}, 'Você gerou este documento. '), `Confirmar ${what} mesmo assim?`,
        h('small', {}, ' O histórico vai registrar como autoaprovado.')),
      h('div.row', {}, yes, h('button.btn.ghost', { type: 'button', onclick: renderFoot }, 'Cancelar')));
    foot.replaceChildren(box);
    yes.focus();
  }

  function showReturn() {
    const ta = h('textarea', { id: 'retNote', rows: 3, maxlength: 2000, placeholder: 'O que precisa ser ajustado?', 'aria-describedby': 'retErr' });
    const err = h('p.form-err', { id: 'retErr', role: 'alert' });
    const send = h('button.btn.danger', { type: 'button', id: 'retSend' }, 'Confirmar devolução');
    send.addEventListener('click', () => {
      const note = ta.value.trim();
      if (!note) { err.textContent = 'A observação é obrigatória para devolver.'; ta.setAttribute('aria-invalid', 'true'); ta.focus(); return; }
      act('return', { note });
    });
    ta.addEventListener('input', () => { err.textContent = ''; ta.removeAttribute('aria-invalid'); });
    foot.replaceChildren(h('div.inline-return', {},
      h('label', { for: 'retNote' }, 'Observação para quem vai refazer (obrigatória)'), ta, err,
      h('div.row', {}, send, h('button.btn.ghost', { type: 'button', onclick: renderFoot }, 'Cancelar'))));
    ta.focus();
  }

  async function retry() {
    busy(true);
    try {
      const j = await api.json('POST', `/api/docs/${encodeURIComponent(doc.id)}/retry`);
      doc = j.doc || doc; docs.put(doc); render();
      startRun(doc.id);
      toast('Nova tentativa iniciada.', 'info');
    } catch (e) { busy(false); toast(e.message, 'crit'); }
  }

  function downloadBox() {
    const sel = h('select', { id: 'dlFmt', 'aria-label': 'Formato do download' },
      ...OUTPUTS.map((o) => h('option', { value: o.id, selected: o.id === (doc.output || 'word') }, o.name + (o.id === doc.output ? ' — pedido' : ''))));
    const btn = h('button.btn', { type: 'button', id: 'dlBtn' }, 'Baixar');
    const bar = h('progress', { id: 'dlProg', max: 100, value: 0, hidden: true, 'aria-label': 'Progresso do download' });
    const status = h('span.hint', { id: 'dlStatus', 'aria-live': 'polite' });
    btn.addEventListener('click', async () => {
      const exportDoc = await loadExport();
      if (!exportDoc) { toast('A exportação de arquivos ainda não está disponível neste portal. Tente mais tarde.', 'warn'); status.textContent = 'Exportação indisponível.'; return; }
      busy(true); bar.hidden = false; bar.value = 0; status.textContent = 'Preparando…';
      const onProgress = (p, label) => {
        let v = p, l = label;
        if (p && typeof p === 'object') { v = p.value ?? p.progress ?? p.p ?? p.pct; l = p.label ?? p.msg ?? p.message ?? label; }
        if (typeof v === 'number' && isFinite(v)) bar.value = Math.max(0, Math.min(100, v <= 1 ? v * 100 : v));
        if (l) status.textContent = String(l);
      };
      try {
        await exportDoc(doc, sel.value, { api, onProgress });
        bar.value = 100; status.textContent = 'Download iniciado.';
        toast('Download iniciado.', 'ok', 2500);
      } catch (e) {
        status.textContent = '';
        toast(e.code === 'tts_off' ? 'A narração (voz) não está configurada no servidor. Escolha outro formato.' : 'Falha no download: ' + (e.message || e), 'crit');
      } finally {
        busy(false);
        setTimeout(() => { bar.hidden = true; }, 1500);
      }
    });
    return h('div.dl', {}, h('label', { for: 'dlFmt' }, 'Formato'), sel, btn, bar, status);
  }

  // atualiza ao vivo enquanto está aberto (ex.: pedido em geração termina)
  unsub = docs.onChange(() => {
    const d = docs.get(doc.id);
    if (d && d.status !== doc.status) {
      doc = { ...doc, status: d.status };
      api.json('GET', '/api/docs/' + encodeURIComponent(doc.id)).then((j) => { doc = j.doc; docs.put(doc); render(); }).catch(() => {});
    }
  });

  render();
  return dlg;
}

export function closeViewer() { currentDlg?.close(); }
