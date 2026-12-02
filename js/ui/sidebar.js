// Guia lateral: andares + abas Solicitar / Pesquisar / Pedidos / Equipe.
import { FLOORS, SECTORS, AGENTS, DOCTYPES, OUTPUTS, STATUS } from '../config.js';
import { api, startRun } from '../api.js';
import { h, $, $$, toast, fmtDate, agentById, agentName, statusChip, PRIORITIES, todayISO, norm } from './dom.js';
import { session } from './session.js';
import { users, fillUserSelect } from './users.js';
import { projects } from './projects.js';
import { scene } from './scene-bridge.js';
import { docs } from './docs.js';
import { toAttachments, fmtSize, MAX_FILES } from './attachments.js';

const K_OPEN = 'predio_guide_open';
const K_TAB = 'predio_guide_tab';
const mobileMQ = matchMedia('(max-width: 760px)');
const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* ignora */ } };

const agentFloor = (id) => agentById[id]?.floor ?? -1;

/** @param {{ openDoc:(id)=>void, onSent?:()=>void }} o */
export function mountSidebar({ openDoc, onSent }) {
  // ------------------------------------------------------------ andares
  const floorBtns = new Map();
  const floorNav = h('nav.floors', { 'aria-label': 'Andares do prédio' },
    ...[...FLOORS].reverse().map((f) => {
      const cnt = h('span.count', { hidden: true });
      const b = h('button.floor', { type: 'button', dataset: { floor: f.id }, onclick: () => scene.setFloor(f.id) },
        h('span.floor-txt', {}, h('b', {}, f.name), h('small', {}, f.sub)), cnt);
      floorBtns.set(f.id, { b, cnt, f });
      return b;
    }));
  const extBtn = h('button.btn.sec.small.ext-btn', { type: 'button', id: 'viewExt', 'aria-pressed': 'false',
    onclick: () => scene.setView(scene.view === 'exterior' ? 'interior' : 'exterior') }, h('span', { 'aria-hidden': 'true' }, '🏢'), ' Vista externa');

  function renderFloors() {
    const counts = docs.pendingByFloor(agentFloor);
    for (const [id, { b, cnt, f }] of floorBtns) {
      const on = scene.view !== 'exterior' && scene.floor === id;
      b.classList.toggle('on', on);
      b.setAttribute('aria-current', on ? 'true' : 'false');
      const n = counts[id];
      cnt.hidden = !n;
      cnt.textContent = n;
      b.setAttribute('aria-label', `${f.name} — ${f.sub}${n ? `, ${n} ${n === 1 ? 'pendência' : 'pendências'}` : ''}`);
    }
    const ext = scene.view === 'exterior';
    extBtn.setAttribute('aria-pressed', ext);
    extBtn.classList.toggle('on', ext);
  }
  const unsubs = [scene.onFloor(renderFloors)];

  // ------------------------------------------------------------ abas
  const tabs = [['solicitar', 'Solicitar'], ['pesquisar', 'Pesquisar'], ['pedidos', 'Pedidos'], ['equipe', 'Equipe']];
  const tabBtns = {}, panels = {};
  const genBadge = h('span.count.c-info', { hidden: true });
  const tablist = h('div.tabs', { role: 'tablist', 'aria-label': 'Seções da guia' },
    ...tabs.map(([id, label]) => (tabBtns[id] = h('button.tab', { type: 'button', role: 'tab', id: 'tab-' + id, 'aria-controls': 'panel-' + id,
      onclick: () => selectTab(id), onkeydown: tabKeys }, label, id === 'pedidos' ? genBadge : null))));
  function tabKeys(e) {
    const ids = tabs.map((t) => t[0]);
    const i = ids.indexOf(e.currentTarget.id.slice(4));
    let j = null;
    if (e.key === 'ArrowRight') j = (i + 1) % ids.length;
    if (e.key === 'ArrowLeft') j = (i - 1 + ids.length) % ids.length;
    if (e.key === 'Home') j = 0;
    if (e.key === 'End') j = ids.length - 1;
    if (j !== null) { e.preventDefault(); selectTab(ids[j]); tabBtns[ids[j]].focus(); }
  }
  function selectTab(id) {
    for (const [t] of tabs) {
      const on = t === id;
      tabBtns[t].setAttribute('aria-selected', on);
      tabBtns[t].tabIndex = on ? 0 : -1;
      panels[t].hidden = !on;
    }
    lsSet(K_TAB, id);
    if (id === 'equipe') renderTeam(true);
  }

  // ------------------------------------------------------------ Solicitar
  const agentSel = h('select', { id: 'reqAgent', name: 'agent', required: true },
    h('option', { value: '' }, 'Escolha o especialista…'),
    ...FLOORS.flatMap((f) => SECTORS.filter((s) => s.floor === f.id).map((s) => {
      const list = AGENTS.filter((a) => a.sector === s.id && a.id !== 'diretor');
      return list.length ? h('optgroup', { label: `${f.name} · ${s.name}` }, ...list.map((a) => h('option', { value: a.id }, a.name))) : null;
    })));
  const docSel = h('select', { id: 'reqDoc', name: 'docType' }, ...DOCTYPES.map((d) => h('option', { value: d.id }, d.name)));
  const outSel = h('select', { id: 'reqOut', name: 'output' }, ...OUTPUTS.map((o) => h('option', { value: o.id }, o.name)));
  const kindDoc = h('input', { type: 'radio', name: 'kind', value: 'documento', id: 'kindDoc', checked: true });
  const kindWeb = h('input', { type: 'radio', name: 'kind', value: 'pesquisa', id: 'kindWeb' });
  const desc = h('textarea', { id: 'reqDesc', name: 'desc', rows: 5, maxlength: 4000, required: true,
    placeholder: 'O que você precisa? Contexto, prazos, quantidades, restrições…' });
  const descCount = h('span.counter', { 'aria-hidden': 'true' }, '0/4000');
  desc.addEventListener('input', () => { descCount.textContent = `${desc.value.length}/4000`; desc.removeAttribute('aria-invalid'); });
  let files = [];
  const fileInput = h('input.sr-only', { type: 'file', id: 'reqFiles', multiple: true, accept: '.pdf,.txt,.csv,.md,.markdown,.xlsx,application/pdf,text/plain,text/csv,text/markdown' });
  const fileList = h('ul.files');
  const fileLabel = h('label.btn.sec.small.file-btn', { for: 'reqFiles' }, h('span', { 'aria-hidden': 'true' }, '📎'), ' Anexar arquivos');
  fileInput.addEventListener('change', () => {
    const add = [...fileInput.files];
    fileInput.value = '';
    if (files.length + add.length > MAX_FILES) toast(`No máximo ${MAX_FILES} anexos por pedido.`, 'warn');
    files = files.concat(add).slice(0, MAX_FILES);
    renderFiles();
  });
  function renderFiles() {
    fileList.replaceChildren(...files.map((f, i) => h('li', {}, h('span.fname', {}, f.name), h('small', {}, fmtSize(f.size)),
      h('button.icon-btn.small', { type: 'button', 'aria-label': `Remover ${f.name}`, onclick: () => { files.splice(i, 1); renderFiles(); fileLabel.focus?.(); } }, '×'))));
    fileLabel.classList.toggle('disabled', files.length >= MAX_FILES);
  }
  const formErr = h('p.form-err', { role: 'alert', id: 'reqErr' });
  const SEND_LABEL = () => (isMany() ? 'Enviar para os especialistas' : 'Enviar para a equipe');
  const sendBtn = h('button.btn.block', { type: 'submit', id: 'reqSend' }, 'Enviar para a equipe');
  const agentInfo = h('p.hint', { id: 'reqAgentInfo' });

  // --- tarefa: prazo, prioridade, responsável (§12.1)
  const dueIn = h('input', { type: 'date', id: 'reqDue', name: 'dueDate', min: todayISO() });
  const prioSel = h('select', { id: 'reqPrio', name: 'priority' }, ...PRIORITIES.slice().reverse().map((p) => h('option', { value: p.id, selected: p.id === 'media' }, p.name)));
  const assSel = h('select', { id: 'reqAssignee', name: 'assignee' });
  const fillAssignees = () => fillUserSelect(assSel, { value: assSel.value || session.email });
  fillAssignees();
  unsubs.push(users.onLoad(fillAssignees));

  // --- modelo vindo da Biblioteca (§12.4)
  let template = null;     // { id, title }
  const tplBox = h('div.tpl', { id: 'reqTemplate', hidden: true });
  function renderTemplate() {
    tplBox.hidden = !template;
    if (!template) { tplBox.replaceChildren(); return; }
    tplBox.replaceChildren(
      h('span.tpl-ic', { 'aria-hidden': 'true' }, '❐'),
      h('span.tpl-txt', {}, h('small', {}, 'Modelo'), h('b', { id: 'reqTemplateTitle' }, template.title || '(sem título)')),
      h('button.icon-btn.small', { type: 'button', id: 'reqTemplateClear', 'aria-label': 'Remover modelo', title: 'Remover modelo',
        onclick: () => { template = null; renderTemplate(); desc.focus(); } }, '✕'));
  }

  // --- um / vários especialistas (§12.3)
  const modeOne = h('input', { type: 'radio', name: 'reqMode', value: 'one', id: 'modeOne', checked: true });
  const modeMany = h('input', { type: 'radio', name: 'reqMode', value: 'many', id: 'modeMany' });
  const isMany = () => modeMany.checked;
  const MANY_MIN = 2, MANY_MAX = 5;
  const manyChecks = [];
  let order = [];          // ordem em que a pessoa marcou (o 1º define o setor da reunião)
  const manyCount = h('p.hint.many-count', { id: 'manyCount', 'aria-live': 'polite' });
  const manyBox = h('fieldset.field.many', { id: 'reqMany', hidden: true },
    h('legend', {}, `Especialistas (${MANY_MIN} a ${MANY_MAX})`),
    ...FLOORS.flatMap((f) => SECTORS.filter((s) => s.floor === f.id).map((s) => {
      const list = AGENTS.filter((a) => a.sector === s.id && a.id !== 'diretor');
      if (!list.length) return null;
      return h('div.many-group', { style: `--c:${s.color}` }, h('span.many-sec', {}, s.name),
        h('div.many-opts', {}, ...list.map((a) => {
          const cb = h('input', { type: 'checkbox', id: 'ms-' + a.id, value: a.id });
          cb.addEventListener('change', () => { order = order.filter((x) => x !== a.id); if (cb.checked) order.push(a.id); renderMany(); });
          manyChecks.push(cb);
          return h('label.many-opt', { for: 'ms-' + a.id }, cb, h('span', {}, a.short || a.name));
        })));
    })),
    manyCount);
  const projTitle = h('input', { type: 'text', id: 'reqTitle', maxlength: 120, placeholder: 'Ex.: Contratação do transporte de bobinas 2027', autocomplete: 'off' });
  const titleField = h('div.field', { hidden: true, id: 'reqTitleField' }, h('label', { for: 'reqTitle' }, 'Título do projeto'), projTitle,
    h('p.hint', {}, 'Cada especialista contribui com a visão do seu papel; ao final, um documento único é consolidado.'));
  function picked() {
    const on = manyChecks.filter((c) => c.checked).map((c) => c.value);
    return [...order.filter((x) => on.includes(x)), ...on.filter((x) => !order.includes(x))];
  }
  function renderMany() {
    const n = picked().length;
    manyChecks.forEach((c) => { c.disabled = !c.checked && n >= MANY_MAX; });
    manyCount.textContent = n >= MANY_MAX ? `${n} selecionados — máximo atingido.` : `${n} selecionado${n === 1 ? '' : 's'} — escolha de ${MANY_MIN} a ${MANY_MAX}.`;
    manyBox.removeAttribute('aria-invalid');
  }

  agentSel.addEventListener('change', () => {
    const a = agentById[agentSel.value];
    agentSel.removeAttribute('aria-invalid');
    if (!a) { agentInfo.textContent = ''; return; }
    const sec = SECTORS.find((s) => s.id === a.sector);
    agentInfo.textContent = `${FLOORS[a.floor].name} · ${sec?.name || ''}${a.floor === 1 ? ' — passa pela validação do Coordenador Jurídico.' : ''}`;
    if (a.floor === 1 && docSel.value === 'nova') docSel.value = 'parecer';
    if (a.floor !== 1 && docSel.value === 'parecer') docSel.value = 'nova';
    scene.setFloor(a.floor);
  });

  const field = (label, id, control, extra) => h('div.field', {}, h('label', { for: id }, label), control, extra);
  const agentField = field('Especialista', 'reqAgent', agentSel, agentInfo);
  const kindField = h('fieldset.field.kind', {}, h('legend', {}, 'Tipo de trabalho'),
    h('div.segs.radio-segs', {},
      h('label.seg', { for: 'kindDoc' }, kindDoc, h('span', {}, 'Documento')),
      h('label.seg', { for: 'kindWeb' }, kindWeb, h('span', {}, 'Pesquisa na web'))));
  function renderMode() {
    const many = isMany();
    agentField.hidden = many;
    manyBox.hidden = !many;
    titleField.hidden = !many;
    kindField.hidden = many;
    sendBtn.textContent = SEND_LABEL();
    formErr.textContent = '';
    renderMany();
  }
  modeOne.addEventListener('change', renderMode);
  modeMany.addEventListener('change', renderMode);

  const form = h('form.req', { id: 'reqForm', novalidate: true },
    h('fieldset.field.kind.mode', {}, h('legend.sr-only', {}, 'Quem vai trabalhar'),
      h('div.segs.radio-segs', {},
        h('label.seg', { for: 'modeOne' }, modeOne, h('span', {}, 'Um especialista')),
        h('label.seg', { for: 'modeMany' }, modeMany, h('span', {}, 'Vários especialistas')))),
    tplBox,
    agentField, manyBox, titleField,
    field('Tipo de documento', 'reqDoc', docSel),
    kindField,
    field('Formato de saída', 'reqOut', outSel),
    field('Descrição', 'reqDesc', desc, descCount),
    h('div.field-row', {},
      field('Prazo', 'reqDue', dueIn),
      field('Prioridade', 'reqPrio', prioSel)),
    field('Responsável', 'reqAssignee', assSel),
    h('div.field', {}, h('span.flabel', {}, 'Anexos'), h('div.file-row', {}, fileInput, fileLabel, h('small.hint', {}, `Até ${MAX_FILES} · PDF, TXT, CSV, MD ou XLSX · 4 MB cada`)), fileList),
    formErr, sendBtn);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    formErr.textContent = '';
    const many = isMany();
    const a = agentById[agentSel.value];
    const agents = picked();
    if (many && (agents.length < MANY_MIN || agents.length > MANY_MAX)) {
      formErr.textContent = `Escolha de ${MANY_MIN} a ${MANY_MAX} especialistas.`;
      manyBox.setAttribute('aria-invalid', 'true');
      (manyChecks.find((c) => !c.disabled) || manyChecks[0]).focus();
      return;
    }
    if (!many && !a) { formErr.textContent = 'Escolha o especialista.'; agentSel.setAttribute('aria-invalid', 'true'); agentSel.focus(); return; }
    if (!desc.value.trim()) { formErr.textContent = 'Descreva a solicitação.'; desc.setAttribute('aria-invalid', 'true'); desc.focus(); return; }
    sendBtn.disabled = true; sendBtn.textContent = 'Enviando…';
    try {
      let attachments;
      if (files.length) attachments = await toAttachments(files);
      const task = { priority: prioSel.value, dueDate: dueIn.value || null, assignee: assSel.value || null };
      if (template) task.templateId = template.id;
      if (many) {
        const text = desc.value.trim();
        const body = { title: projTitle.value.trim() || text.split('\n')[0].slice(0, 80), desc: text, agents, docType: docSel.value, output: outSel.value, ...task };
        if (attachments?.length) body.attachments = attachments;
        await projects.create(body);
        toast(`Projeto enviado — ${agents.length} especialistas reunidos. O documento consolidado sai quando todas as partes ficarem prontas.`, 'ok', 6000);
        afterSend();
        return;
      }
      const body = { agent: a.id, docType: docSel.value, kind: kindWeb.checked ? 'pesquisa' : 'documento', output: outSel.value, desc: desc.value.trim(), ...task };
      if (attachments?.length) body.attachments = attachments;
      const { doc } = await api.json('POST', '/api/requests', body);
      const { templateId, ...shown } = task;
      docs.put({ output: body.output, ...shown, ...doc });
      startRun(doc.id);
      toast(`Pedido enviado — ${a.name} está trabalhando nele.`, 'ok');
      afterSend();
    } catch (err) {
      formErr.textContent = err.code === 'search_off'
        ? (err.message || 'A pesquisa na web não está ativada no servidor.')
        : 'Não foi possível enviar: ' + err.message;
    } finally {
      sendBtn.disabled = false; sendBtn.textContent = SEND_LABEL();
    }
  });
  function afterSend() {
    desc.value = ''; descCount.textContent = '0/4000'; files = []; renderFiles();
    projTitle.value = ''; dueIn.value = ''; prioSel.value = 'media';
    manyChecks.forEach((c) => { c.checked = false; }); order = []; renderMany();
    template = null; renderTemplate();
    selectTab('pedidos');
    onSent?.();
  }

  /** Abre Solicitar com um documento aprovado como modelo (Biblioteca). */
  function useTemplate(t) {
    template = { id: t.id, title: t.title };
    renderTemplate();
    if (t.docType && DOCTYPES.some((d) => d.id === t.docType)) docSel.value = t.docType;
    if (!isMany() && !agentSel.value && t.agent && agentById[t.agent] && t.agent !== 'diretor') {
      agentSel.value = t.agent; agentSel.dispatchEvent(new Event('change'));
    }
    selectTab('solicitar');
    setOpen(true);
    requestAnimationFrame(() => (agentSel.value || isMany() ? desc : agentSel).focus());
  }
  /** "+ Nova tarefa" do quadro. */
  function newTask() {
    selectTab('solicitar');
    setOpen(true);
    requestAnimationFrame(() => (isMany() ? desc : agentSel).focus());
  }

  panels.solicitar = h('section.panel', { role: 'tabpanel', id: 'panel-solicitar', 'aria-labelledby': 'tab-solicitar' }, form);

  // ------------------------------------------------------------ Pesquisar
  const q = h('input', { type: 'search', id: 'searchQ', placeholder: 'Título, especialista ou autor…', autocomplete: 'off' });
  const stSel = h('select', { id: 'searchSt' }, h('option', { value: '' }, 'Todos os status'),
    ...Object.entries(STATUS).map(([k, v]) => h('option', { value: k }, v)));
  const searchInfo = h('p.hint', { 'aria-live': 'polite', id: 'searchInfo' });
  const searchList = h('ul.doc-list', { id: 'searchList' });
  q.addEventListener('input', renderSearch);
  stSel.addEventListener('change', renderSearch);
  function renderSearch() {
    const terms = norm(q.value).split(/\s+/).filter(Boolean);
    const st = stSel.value;
    const res = docs.list.filter((d) => (!st || d.status === st) &&
      terms.every((t) => norm(`${d.title} ${agentName(d.agent)} ${d.agent} ${d.createdBy}`).includes(t)));
    searchInfo.textContent = !docs.loaded ? 'Carregando…'
      : `${res.length} ${res.length === 1 ? 'documento encontrado' : 'documentos encontrados'} entre os ${docs.list.length} carregados.`;
    searchList.replaceChildren(...res.map(item));
    if (!res.length && docs.loaded) searchList.append(h('li.empty', {}, 'Nada encontrado. Ajuste a busca ou o status.'));
  }
  panels.pesquisar = h('section.panel', { role: 'tabpanel', id: 'panel-pesquisar', 'aria-labelledby': 'tab-pesquisar' },
    h('div.field', {}, h('label', { for: 'searchQ' }, 'Buscar'), q),
    h('div.field', {}, h('label', { for: 'searchSt' }, 'Status'), stSel),
    searchInfo, searchList);

  // ------------------------------------------------------------ Pedidos
  const list = h('ul.doc-list', { id: 'reqList' });
  const moreBtn = h('button.btn.sec.block', { type: 'button', id: 'loadMore', hidden: true }, 'Carregar mais');
  moreBtn.addEventListener('click', async () => {
    moreBtn.disabled = true; moreBtn.textContent = 'Carregando…';
    try { await docs.loadMore(); } catch (e) { toast('Não foi possível carregar mais: ' + e.message, 'crit'); }
    finally { moreBtn.disabled = false; moreBtn.textContent = 'Carregar mais'; }
  });
  const refreshBtn = h('button.btn.ghost.small', { type: 'button', id: 'reqRefresh', onclick: async () => {
    try { await docs.refresh(); toast('Lista atualizada.', 'info', 2000); } catch (e) { toast(e.message, 'crit'); }
  } }, '↻ Atualizar');
  function renderList() {
    const all = docs.list;
    list.replaceChildren(...all.map(item));
    if (!all.length) list.append(h('li.empty', {}, docs.loaded ? 'Nenhum pedido ainda. Use a aba Solicitar.' : 'Carregando…'));
    moreBtn.hidden = !docs.cursor;
    const gen = all.filter((d) => d.status === 'gerando').length;
    genBadge.hidden = !gen; genBadge.textContent = gen;
    genBadge.setAttribute('aria-label', `${gen} em geração`);
  }
  panels.pedidos = h('section.panel', { role: 'tabpanel', id: 'panel-pedidos', 'aria-labelledby': 'tab-pedidos' },
    h('div.panel-head', {}, h('h3', {}, 'Pedidos e documentos'), refreshBtn), list, moreBtn);

  // ------------------------------------------------------------ Equipe (andar visível)
  const TEAM_CHIP = { 'Trabalhando': 'tm-work', 'No café': 'tm-coffee', 'Em conversa': 'tm-meet', 'Andando': 'tm-walk' };
  const teamTitle = h('h3', { id: 'teamTitle' }, 'Equipe');
  const teamSub = h('p.hint.team-sub', { id: 'teamSub' });
  const teamList = h('ul.team-list', { id: 'teamList' });
  const teamNote = h('p.hint', { id: 'teamNote' });
  let teamSel = null, teamKey = '', prevLive = null;
  const rowsById = new Map();
  function teamRows(f) {
    const live = scene.getTeam(f);
    if (live) return live.filter((t) => agentById[t.id]);
    return AGENTS.filter((a) => a.floor === f).map((a) => ({ id: a.id, name: a.name, sector: a.sector }));
  }
  function askTo(id) {
    selectTab('solicitar');
    agentSel.value = id;
    agentSel.dispatchEvent(new Event('change'));
    desc.focus();
  }
  function memberRow(t) {
    const a = agentById[t.id];
    const sec = SECTORS.find((x) => x.id === (t.sector || a?.sector));
    let face = null;
    if (scene.hasPortrait) {
      face = h('canvas.member-face', { 'aria-hidden': 'true' });
      if (!scene.portrait(a?.look, face)) face = null;
    }
    const name = h('b', {}, t.name || a?.name || t.id);
    const task = h('small.member-task', {});
    const chip = h('span.chip.tm-chip', { hidden: true });
    const btn = h('button.member', { type: 'button', dataset: { id: t.id }, 'aria-pressed': 'false',
      onclick: () => { teamSel = teamSel === t.id ? null : t.id; scene.select(teamSel); renderTeam(true); } },
    face, h('span.member-txt', {}, name, task), chip);
    const ask = a && a.id !== 'diretor'
      ? h('button.btn.small.member-ask', { type: 'button', dataset: { id: t.id }, onclick: () => askTo(t.id) }, 'Solicitar trabalho')
      : h('span.hint', {}, 'Dá o aval final dos documentos.');
    const more = h('div.member-more', { hidden: true }, h('span.hint', {}, sec?.name || ''), ask);
    const li = h('li.member-row', { dataset: { id: t.id } }, btn, more);
    return { li, btn, task, chip, more, sec };
  }
  function renderTeam(force = false) {
    if (panels.equipe.hidden && !force) return;
    const f = scene.floor, fl = FLOORS[f];
    teamTitle.textContent = `Equipe · ${fl.name}`;
    teamSub.textContent = fl.sub;
    const rows = teamRows(f);
    const key = f + ':' + rows.map((r) => r.id).join(',');
    if (key !== teamKey) {
      teamKey = key; rowsById.clear();
      if (teamSel && !rows.some((r) => r.id === teamSel)) teamSel = null;
      teamList.replaceChildren(...rows.map((t) => { const r = memberRow(t); rowsById.set(t.id, r); return r.li; }));
      if (!rows.length) teamList.append(h('li.empty', {}, 'Ninguém neste andar.'));
    }
    const liveSel = rows.find((r) => r.selected)?.id || null;     // seleção feita no prédio (clique no personagem)
    if (liveSel !== prevLive) { prevLive = liveSel; if (liveSel) teamSel = liveSel; }
    for (const t of rows) {
      const r = rowsById.get(t.id); if (!r) continue;
      const on = teamSel === t.id;
      r.btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      r.btn.setAttribute('aria-label', `${t.name}${t.status ? ', ' + t.status : ''}${t.task ? ' — ' + t.task : ''}`);
      r.task.textContent = t.task ? t.task : (r.sec?.name || '');
      r.chip.hidden = !t.status;
      if (t.status) { r.chip.textContent = t.status; r.chip.className = 'chip tm-chip ' + (TEAM_CHIP[t.status] || 'tm-walk'); }
      r.more.hidden = !on;
    }
    teamNote.textContent = scene.hasTeam ? 'Toque num nome para ver a pessoa no prédio.' : 'Status ao vivo disponível na visualização em pixel art.';
  }
  panels.equipe = h('section.panel', { role: 'tabpanel', id: 'panel-equipe', 'aria-labelledby': 'tab-equipe' },
    h('div.panel-head.team-head', {}, h('div', {}, teamTitle, teamSub)), teamList, teamNote);
  unsubs.push(scene.onFloor(() => renderTeam()), scene.onTeam(() => renderTeam()));

  // ------------------------------------------------------------ item de lista
  function item(d) {
    const a = agentById[d.agent];
    const open = h('button.doc-open', { type: 'button', dataset: { id: d.id }, onclick: () => openDoc(d.id) },
      h('span.doc-title', {}, d.title || '(sem título)'),
      h('span.doc-meta', {}, statusChip(d.status), h('span', {}, `${a?.name || d.agent} · ${d.createdBy || '—'} · ${fmtDate(d.createdAt)}`)));
    const li = h('li.doc-item.s-' + d.status, { dataset: { id: d.id } }, open);
    if (d.status === 'erro') {
      li.append(h('div.doc-err', {}, h('span', {}, d.error || 'A geração falhou.'),
        h('button.btn.sec.small', { type: 'button', onclick: (e) => retry(d.id, e.currentTarget) }, 'Tentar de novo')));
    }
    return li;
  }

  unsubs.push(docs.onChange(() => { renderList(); renderSearch(); renderFloors(); }));

  // ------------------------------------------------------------ casca
  const toggleBtn = h('button.icon-btn.guide-close', { type: 'button', id: 'guideClose', 'aria-label': 'Recolher guia', 'aria-controls': 'guide' }, h('span', { 'aria-hidden': 'true' }, '‹'));
  const aside = h('aside.guide', { id: 'guide', 'aria-label': 'Guia do prédio' },
    h('div.guide-head', {}, h('h2', {}, 'Guia'), toggleBtn),
    h('div.guide-scroll', {},
      h('div.guide-floors', {}, h('h3.eyebrow', {}, 'Andares'), floorNav, extBtn),
      tablist,
      panels.solicitar, panels.pesquisar, panels.pedidos, panels.equipe));
  const openBtn = h('button.btn.guide-open', { type: 'button', id: 'guideOpen', 'aria-controls': 'guide', 'aria-expanded': 'false' },
    h('span', { 'aria-hidden': 'true' }, '☰'), ' Guia', h('span.count.c-info', { hidden: true, id: 'guideBadge' }));

  function setOpen(open, focus = false) {
    document.body.classList.toggle('guide-collapsed', !open);
    aside.hidden = false;
    aside.setAttribute('aria-hidden', open ? 'false' : 'true');
    aside.inert = !open;
    openBtn.setAttribute('aria-expanded', open);
    if (!mobileMQ.matches) lsSet(K_OPEN, open ? '1' : '0');
    if (focus) (open ? toggleBtn : openBtn).focus();
    setTimeout(() => dispatchEvent(new Event('resize')), 260);  // a cena muda de largura no desktop
  }
  toggleBtn.addEventListener('click', () => setOpen(false, true));
  openBtn.addEventListener('click', () => setOpen(true, true));
  aside.addEventListener('keydown', (e) => { if (e.key === 'Escape' && mobileMQ.matches && !document.body.classList.contains('has-dialog')) setOpen(false, true); });
  const initial = () => setOpen(mobileMQ.matches ? false : lsGet(K_OPEN) !== '0');
  mobileMQ.addEventListener?.('change', initial);
  unsubs.push(() => mobileMQ.removeEventListener?.('change', initial));
  unsubs.push(docs.onChange(() => {
    const n = docs.list.filter((d) => d.status === 'gerando').length;
    const b = $('#guideBadge', openBtn); b.hidden = !n; b.textContent = n;
  }));

  document.body.append(aside, openBtn);
  selectTab(['solicitar', 'pesquisar', 'pedidos', 'equipe'].includes(lsGet(K_TAB)) ? lsGet(K_TAB) : 'solicitar');
  initial();
  renderFloors(); renderList(); renderSearch(); renderFiles();

  async function retry(id, btn) {
    if (btn) btn.disabled = true;
    try {
      const { doc } = await api.json('POST', `/api/docs/${encodeURIComponent(id)}/retry`);
      docs.put(doc);
      startRun(doc.id);
      toast('Nova tentativa iniciada.', 'info');
    } catch (e) { toast('Não foi possível tentar de novo: ' + e.message, 'crit'); if (btn) btn.disabled = false; }
  }

  return {
    selectTab, setOpen, retry, useTemplate, newTask,
    get isMobile() { return mobileMQ.matches; },
    destroy() { unsubs.forEach((u) => u()); aside.remove(); openBtn.remove(); document.body.classList.remove('guide-collapsed'); },
    els: { aside, openBtn },
  };
}

export { $$ };
