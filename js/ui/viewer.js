// Visualizador de documento: conteúdo, versões, conversa com o especialista (§12.2), campos da tarefa,
// fontes, histórico e ações (validar, aval, devolver, baixar).
import { OUTPUTS } from '../config.js';
import { api, startRun } from '../api.js';
import { h, esc, openDialog, toast, fmtDate, agentById, agentName, statusChip, PRIORITIES, dueInfo, WORKING } from './dom.js';
import { docs } from './docs.js';
import { users, fillUserSelect } from './users.js';
import { agentFace } from './faces.js';
import { docAction, afterAction } from './actions.js';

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

const ACTIONS = {
  generate: 'gerou', create: 'pediu', request: 'pediu', validate: 'validou (Jurídico)', approve: 'deu o aval', return: 'devolveu',
  retry: 'pediu nova geração', error: 'registrou erro', done: 'concluiu a geração', edit: 'editou a tarefa', message: 'pediu um ajuste',
  revise: 'gerou nova versão', revision: 'gerou nova versão', consolidate: 'pediu a consolidação',
};
const outName = (id) => OUTPUTS.find((o) => o.id === id)?.name || id;
const CHAT_OK = new Set(['pendente_juridico', 'pendente_diretor', 'devolvido', 'aprovado']);

/** Baixa um documento aprovado no formato pedido (Biblioteca). */
export async function downloadDoc(id, fmt) {
  let doc;
  try { doc = (await api.json('GET', '/api/docs/' + encodeURIComponent(id))).doc; }
  catch (e) { toast('Não foi possível carregar o documento: ' + e.message, 'crit'); return false; }
  const exportDoc = await loadExport();
  if (!exportDoc) { toast('A exportação de arquivos ainda não está disponível neste portal. Tente mais tarde.', 'warn'); return false; }
  try {
    await exportDoc(doc, fmt || doc.output || 'word', { api, onProgress: () => {} });
    toast('Download iniciado.', 'ok', 2500);
    return true;
  } catch (e) {
    toast(e.code === 'tts_off' ? 'A narração (voz) não está configurada no servidor. Abra o documento e escolha outro formato.' : 'Falha no download: ' + (e.message || e), 'crit');
    return false;
  }
}

/** Divide o markdown em blocos (parágrafos) para a comparação simples entre versões. */
const blocks = (md) => String(md || '').split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
const flat = (b) => b.replace(/\s+/g, ' ').trim();

let currentDlg = null;

/** Abre o documento (busca a versão completa). */
export async function openViewer(id) {
  let doc;
  try { doc = (await api.json('GET', '/api/docs/' + encodeURIComponent(id))).doc; }
  catch (e) { toast('Não foi possível abrir o documento: ' + e.message, 'crit'); return; }
  docs.put(doc);
  const md = await loadMd();
  currentDlg?.close();
  users.load();

  const titleEl = h('h2', { id: 'vTitle' });
  const metaEl = h('div.v-meta');
  const fieldsEl = h('div.v-fields');
  const verEl = h('div.v-ver');
  const body = h('div.v-body', { tabindex: '0', 'aria-label': 'Conteúdo do documento' });
  const chat = h('aside.v-chat', { 'aria-labelledby': 'vChatTitle' });
  const foot = h('footer.v-foot');
  const closeBtn = h('button.icon-btn', { type: 'button', 'aria-label': 'Fechar documento', id: 'vClose', autofocus: true }, '×');
  let unsub = null;
  let viewV = null;          // versão exibida (null = atual)
  let compare = false;
  const verCache = new Map();
  let verLoading = false;

  const dlg = openDialog({
    label: 'Documento',
    className: 'viewer-dlg',
    onClose: () => { unsub?.(); unsubUsers?.(); if (currentDlg === dlg) currentDlg = null; },
    content: [h('header.dlg-head.v-head', {}, h('div.v-head-main', {}, titleEl, metaEl, fieldsEl), closeBtn), verEl, h('div.v-main', {}, body, chat), foot],
  });
  currentDlg = dlg;
  closeBtn.addEventListener('click', () => dlg.close());
  dlg.panel.setAttribute('aria-labelledby', 'vTitle');

  const curV = () => doc.version || (doc.versions?.length ? Math.max(...doc.versions.map((x) => x.v)) : 1);
  const shownV = () => viewV ?? curV();

  function render() {
    titleEl.textContent = doc.title || '(sem título)';
    metaEl.replaceChildren(...[statusChip(doc.status),
      doc.part ? h('span.chip.tag-part', {}, 'Parte de projeto') : null,
      doc.projectId && !doc.part ? h('span.chip.tag-proj', {}, 'Projeto consolidado') : null].filter(Boolean),
      h('span', {}, `${agentName(doc.agent)} · por ${doc.createdBy || '—'} · ${fmtDate(doc.createdAt)}${doc.output ? ' · ' + outName(doc.output) : ''}`));
    renderFields();
    renderVersions();
    renderBody();
    renderChat();
    renderFoot();
    if (!dlg.panel.contains(document.activeElement)) dlg.panel.focus();   // o foco não pode cair fora do diálogo
  }

  // --- campos editáveis da tarefa (PATCH)
  const dueIn = h('input', { type: 'date', id: 'vDue', 'aria-label': 'Prazo' });
  const prioSel = h('select', { id: 'vPrio', 'aria-label': 'Prioridade' }, ...PRIORITIES.slice().reverse().map((p) => h('option', { value: p.id }, p.name)));
  const assSel = h('select', { id: 'vAssignee', 'aria-label': 'Responsável' });
  const dueNote = h('span.v-due-note');
  const unsubUsers = users.onLoad(() => fillUserSelect(assSel, { value: doc.assignee || '', empty: 'Sem responsável' }));
  async function patch(field, value, label) {
    const prev = doc[field] ?? null;
    if ((value || null) === (prev || null)) return;
    try {
      const j = await api.json('PATCH', '/api/docs/' + encodeURIComponent(doc.id), { [field]: value || null });
      doc = { ...doc, ...(j.doc || { [field]: value || null }) };
      docs.put(doc);
      renderFields();
      toast(label === 'Prioridade' ? 'Prioridade atualizada.' : `${label} atualizado.`, 'ok', 2000);
    } catch (e) {
      toast(`Não foi possível alterar ${label.toLowerCase()}: ${e.message}`, 'crit');
      renderFields();
    }
  }
  dueIn.addEventListener('change', () => patch('dueDate', dueIn.value, 'Prazo'));
  prioSel.addEventListener('change', () => patch('priority', prioSel.value, 'Prioridade'));
  assSel.addEventListener('change', () => patch('assignee', assSel.value, 'Responsável'));
  const fieldBox = (label, ctl, extra) => h('label.v-field', {}, h('span', {}, label), ctl, extra);
  fieldsEl.append(fieldBox('Prazo', dueIn, dueNote), fieldBox('Prioridade', prioSel), fieldBox('Responsável', assSel));
  function renderFields() {
    if (document.activeElement !== dueIn) dueIn.value = doc.dueDate ? String(doc.dueDate).slice(0, 10) : '';
    prioSel.value = doc.priority || 'media';
    prioSel.className = 'pr-sel pr-' + (doc.priority || 'media');
    fillUserSelect(assSel, { value: doc.assignee || '', empty: 'Sem responsável' });
    const di = dueInfo(doc);
    dueNote.textContent = di?.overdue ? 'Vencida' : di?.today ? 'Hoje' : '';
    dueNote.className = 'v-due-note' + (di?.overdue ? ' late' : di?.today ? ' today' : '');
    dueIn.classList.toggle('late', !!di?.overdue);
  }

  // --- versões
  function renderVersions() {
    const n = curV();
    verEl.hidden = n < 2;
    if (n < 2) { verEl.replaceChildren(); return; }
    const list = (doc.versions?.length ? [...doc.versions] : Array.from({ length: n }, (_, i) => ({ v: i + 1 }))).sort((a, b) => b.v - a.v);
    const sel = h('select', { id: 'vVersion', 'aria-label': 'Versão exibida' },
      ...list.map((x) => h('option', { value: x.v, selected: x.v === shownV() },
        `v${x.v}${x.v === n ? ' (atual)' : ''}${x.at ? ' · ' + fmtDate(x.at) : ''}`)));
    sel.addEventListener('change', () => { viewV = +sel.value === n ? null : +sel.value; renderVersions(); renderBody(); sel.focus(); });
    const cmp = h('button.btn.sec.small', { type: 'button', id: 'vCompare', 'aria-pressed': compare ? 'true' : 'false', disabled: shownV() < 2 },
      compare ? 'Ocultar comparação' : 'Comparar com a anterior');
    cmp.addEventListener('click', () => { compare = !compare; renderVersions(); renderBody(); document.getElementById('vCompare')?.focus(); });
    const note = list.find((x) => x.v === shownV())?.note;
    verEl.replaceChildren(h('label', { for: 'vVersion' }, 'Versão'), sel, cmp);
    if (note) verEl.append(h('span.hint.v-ver-note', {}, note));
  }
  async function mdOf(v) {
    if (v === curV()) return doc.md || '';
    if (verCache.has(v)) return verCache.get(v);
    const j = await api.json('GET', `/api/docs/${encodeURIComponent(doc.id)}/versions/${v}`);
    verCache.set(v, j.md || '');
    return j.md || '';
  }

  async function renderBody() {
    const parts = [];
    const v = shownV();
    const isCur = v === curV();
    if (doc.status === 'gerando') {
      parts.push(h('div.v-state', {}, h('span.spin.big', { 'aria-hidden': 'true' }),
        h('p', {}, `${agentName(doc.agent)} está gerando este documento. Você pode fechar esta janela — o pedido continua e você recebe um aviso ao terminar.`)));
    } else if (doc.status === 'revisando') {
      parts.push(h('div.note.n-info.v-revising', { role: 'status' }, h('span.spin', { 'aria-hidden': 'true' }),
        h('span', {}, h('b', {}, 'Revisando… '), `${agentName(doc.agent)} está preparando a versão ${curV() + 1}. Abaixo, a versão atual.`)));
    } else if (doc.status === 'erro') {
      parts.push(h('div.note.n-crit', { role: 'note' }, h('b', {}, 'A geração falhou. '), doc.error || 'Sem detalhes do servidor.'));
    }
    if (doc.truncated) parts.push(h('div.note.n-warn', {}, h('b', {}, 'Atenção: '), 'a resposta da IA foi cortada por tamanho. Confira o final do documento.'));
    if (!isCur) {
      parts.push(h('div.note.n-info.v-old', { role: 'status' }, h('span', {}, h('b', {}, `Você está vendo a versão ${v}`), ' (anterior). Ações e download valem para a versão atual.'),
        h('button.btn.sec.small', { type: 'button', id: 'vBackCur', onclick: () => { viewV = null; renderVersions(); renderBody(); } }, 'Voltar à atual')));
    }
    const head = parts.slice();
    let art = null;
    if (doc.md || !isCur) {
      if (!isCur && !verCache.has(v)) verLoading = true;
      body.replaceChildren(...head, h('p.hint.v-loading', {}, (verLoading ? 'Carregando versão…' : '')));
      try {
        const text = isCur ? md.finalMd(doc) : await mdOf(v);
        if (compare && v > 1) {
          const prev = new Set(blocks(await mdOf(v - 1)).map(flat));
          art = h('article.md.md-diff');
          let changed = 0;
          for (const b of blocks(text)) {
            const isNew = !prev.has(flat(b));
            if (isNew) changed++;
            art.append(h('div' + (isNew ? '.diff-new' : ''), { html: md.mdToHtml(b) }));
          }
          head.push(h('p.diff-legend', { id: 'vDiffLegend' }, h('span.diff-swatch', { 'aria-hidden': 'true' }),
            changed ? `${changed} ${changed === 1 ? 'trecho novo ou alterado' : 'trechos novos ou alterados'} em relação à v${v - 1} (destacados).` : `Sem diferenças de texto em relação à v${v - 1}.`));
        } else {
          art = h('article.md', { html: md.mdToHtml(text) });
        }
        if (!md.real) art.classList.add('md-plain');
      } catch (e) {
        art = h('div.note.n-crit', {}, 'Não foi possível carregar a versão: ' + e.message);
      } finally { verLoading = false; }
      if (shownV() !== v) return;                    // a pessoa trocou de versão enquanto carregava
    }
    const tail = [];
    if (doc.sources?.length) {
      tail.push(h('section.v-sources', {}, h('h3', {}, 'Fontes consultadas'),
        h('ol', {}, ...doc.sources.map((s) => {
          let safe = '';
          try { const u = new URL(s.url); if (u.protocol === 'https:' || u.protocol === 'http:') safe = u.href; } catch { /* ignora */ }
          return h('li', {}, safe ? h('a', { href: safe, target: '_blank', rel: 'noopener noreferrer' }, s.title || safe) : (s.title || s.url || ''));
        }))));
    }
    if (doc.history?.length) {
      tail.push(h('section.v-hist', {}, h('h3', {}, 'Histórico'),
        h('ol', {}, ...doc.history.map((x) => h('li', {},
          h('time', { datetime: x.at || '' }, fmtDate(x.at)), ' — ', h('b', {}, x.by || '—'), ' ', ACTIONS[x.action] || x.action,
          x.self ? h('span.self', {}, ' (autoaprovado)') : null,
          x.note ? h('q', {}, x.note) : null)))));
    }
    body.replaceChildren(...head, ...(art ? [art] : []), ...tail);
  }

  // --- conversa com o especialista
  const msgIn = h('textarea', { id: 'vMsg', rows: 3, maxlength: 4000, 'aria-describedby': 'vMsgHint' });
  const msgSend = h('button.btn.small', { type: 'submit', id: 'vMsgSend' }, 'Enviar');
  const msgErr = h('p.form-err', { id: 'vMsgErr', role: 'alert' });
  const msgHint = h('p.hint', { id: 'vMsgHint' }, 'Enter envia · Shift+Enter quebra a linha');
  const msgForm = h('form.v-compose', { novalidate: true }, h('label.sr-only', { for: 'vMsg' }, 'Mensagem ao especialista'), msgIn, msgErr, h('div.v-compose-row', {}, msgHint, msgSend));
  const threadEl = h('ol.thread', { id: 'vThread', 'aria-live': 'polite', 'aria-label': 'Mensagens' });
  const chatTitle = h('h3', { id: 'vChatTitle' }, 'Conversa');
  chat.append(h('div.v-chat-head', {}, chatTitle, h('span.hint', { id: 'vChatSub' })), threadEl, msgForm);
  msgIn.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); msgForm.requestSubmit(); }
  });
  msgIn.addEventListener('input', () => { msgErr.textContent = ''; msgIn.removeAttribute('aria-invalid'); });
  msgForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = msgIn.value.trim();
    if (!text) { msgErr.textContent = 'Escreva o ajuste que você precisa.'; msgIn.setAttribute('aria-invalid', 'true'); msgIn.focus(); return; }
    msgSend.disabled = true; msgIn.disabled = true;
    try {
      const j = await api.json('POST', `/api/docs/${encodeURIComponent(doc.id)}/messages`, { text });
      doc = j.doc || doc;
      docs.put(doc);
      startRun(doc.id);
      msgIn.value = '';
      viewV = null; compare = false;
      render();
      toast(`Pedido de ajuste enviado — ${agentName(doc.agent)} está revisando.`, 'info');
    } catch (err) {
      msgErr.textContent = 'Não foi possível enviar: ' + err.message;
    } finally {
      msgSend.disabled = false; msgIn.disabled = false;
      renderChatState();
      if (!msgIn.disabled) msgIn.focus();
    }
  });

  function bubble(m) {
    const agent = m.role === 'agent';
    const who = agent ? agentName(doc.agent) : (m.byName || users.name(m.by) || m.by || 'Você');
    return h('li.msg' + (agent ? '.msg-agent' : '.msg-user') + (m.error ? '.msg-err' : ''), {},
      agent ? agentFace(doc.agent, 'msg-face') : null,
      h('div.msg-bubble', {},
        h('div.msg-meta', {}, h('b', {}, who), m.at ? h('time', { datetime: m.at }, fmtDate(m.at)) : null,
          m.version ? h('span.chip.msg-v', {}, 'v' + m.version) : null),
        h('p.msg-text', {}, m.text || '')));
  }
  function renderChat() {
    const t = doc.thread || [];
    chatTitle.textContent = 'Conversa';
    document.getElementById('vChatSub') && (document.getElementById('vChatSub').textContent = `com ${agentName(doc.agent)}`);
    msgIn.placeholder = `Pedir ajuste ao ${agentName(doc.agent)}…`;
    const items = t.map(bubble);
    if (doc.status === 'revisando') {
      items.push(h('li.msg.msg-agent.msg-typing', {}, agentFace(doc.agent, 'msg-face'),
        h('div.msg-bubble', {}, h('span.spin', { 'aria-hidden': 'true' }), ` ${agentName(doc.agent)} está revisando o documento…`)));
    }
    if (!items.length) {
      items.push(h('li.thread-empty', {}, h('span.thread-empty-ic', { 'aria-hidden': 'true' }, '💬'),
        h('p', {}, h('b', {}, 'Nenhuma mensagem ainda.'), ` Peça um ajuste e ${agentName(doc.agent)} gera uma nova versão do documento — a anterior fica guardada.`)));
    }
    threadEl.replaceChildren(...items);
    threadEl.scrollTop = threadEl.scrollHeight;
    renderChatState();
  }
  function renderChatState() {
    const s = doc.status;
    let why = '';
    if (doc.part) why = 'Partes de projeto não recebem ajustes — peça no documento consolidado.';
    else if (s === 'revisando') why = 'Aguarde a revisão terminar para pedir outro ajuste.';
    else if (s === 'gerando') why = 'A conversa abre quando o documento ficar pronto.';
    else if (!CHAT_OK.has(s)) why = s === 'erro' ? 'Tente gerar de novo antes de pedir ajustes.' : 'Ajustes indisponíveis neste status.';
    const off = !!why;
    msgIn.disabled = off; msgSend.disabled = off;
    msgHint.textContent = off ? why : (s === 'aprovado' ? 'Ajustar um documento aprovado reabre o fluxo de aval. Enter envia · Shift+Enter quebra a linha' : 'Enter envia · Shift+Enter quebra a linha');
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
      foot.append(h('span.hint', {}, 'Devolvido. Peça o ajuste na conversa — o especialista gera uma nova versão e o documento volta ao fluxo de aval.'));
    } else if (s === 'gerando') {
      foot.append(h('span.hint', {}, 'Aguardando o especialista terminar…'));
    } else if (s === 'revisando') {
      foot.append(h('span.hint', {}, 'Aguardando a nova versão…'));
    } else if (s === 'concluido') {
      foot.append(h('span.hint', {}, 'Parte concluída — entra no documento consolidado do projeto.'));
    }
  }

  function busy(on) { foot.querySelectorAll('button,select,textarea').forEach((b) => { b.disabled = on; }); }

  async function act(action, extra = {}) {
    busy(true);
    const prevStatus = doc.status;
    try {
      doc = (await docAction(doc.id, action, extra)) || doc;
      render();
      afterAction(action, prevStatus);
    } catch (e) {
      if (e.status === 409 && e.code === 'self_approval') { busy(false); confirmSelf(action, extra); return; }
      busy(false);
      toast(e.message, 'crit');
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

  // atualiza ao vivo enquanto está aberto (ex.: geração ou revisão termina)
  unsub = docs.onChange(() => {
    const d = docs.get(doc.id);
    if (d && (d.status !== doc.status || (d.version && d.version !== doc.version))) {
      const was = doc.status;
      doc = { ...doc, status: d.status };
      api.json('GET', '/api/docs/' + encodeURIComponent(doc.id)).then((j) => {
        doc = j.doc; docs.put(doc);
        if (was === 'revisando' && doc.status !== 'revisando') { viewV = null; }
        render();
      }).catch(() => {});
    }
  });

  render();
  return dlg;
}

export function closeViewer() { currentDlg?.close(); }

