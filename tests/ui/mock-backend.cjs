// Backend SIMULADO (docs/ARQUITETURA.md §8 e §12) para os testes de interface, via page.route.
// Estado em memória por instância; geração assíncrona: "gerando" → pendente após genMs;
// revisão (§12.2): "revisando" → nova versão após revMs; projetos (§12.3): partes → "concluido" → consolidado.

const AGENT_FLOOR = {
  coord_juridico: 1, adv_contratual: 1, adv_trabalhista: 1, adv_tributario: 1, adv_societario: 1, adv_ambiental: 1,
  diretor: 3,
};
const AGENT_SECTOR = {
  suprimentos: 'suprimentos', comprador: 'suprimentos', estoque: 'suprimentos', mrp: 'suprimentos', contratos: 'suprimentos',
  logistica: 'logistica', coord_juridico: 'juridico', adv_contratual: 'juridico', adv_trabalhista: 'juridico', adv_tributario: 'juridico',
  adv_societario: 'juridico', adv_ambiental: 'juridico', planejamento: 'planejamento', dados: 'planejamento', custos: 'custos',
  financeiro: 'custos', solda: 'tecnico', qualidade: 'tecnico', seguranca: 'tecnico', editor: 'comunicacao', humanizer: 'comunicacao', diretor: 'diretoria',
};
const AGENTS = ['suprimentos', 'comprador', 'estoque', 'mrp', 'contratos', 'logistica', 'planejamento', 'dados', 'custos', 'financeiro', 'solda', 'qualidade', 'seguranca', 'editor', 'humanizer', 'adv_contratual', 'adv_trabalhista'];
const PRIOS = ['media', 'alta', 'baixa', 'urgente', 'media', 'alta', 'media'];
const EMAILS = ['bruno@equipe.com', 'carla@equipe.com', 'ana@equipe.com'];

const MD = (title) => `# ${title}

Status: RASCUNHO — pendente de validação e aval do Diretor

## 1. Objetivo
Documento de teste com **negrito** e item [a preencher].

| Item | Qtde | Valor |
|---|---|---|
| Parafuso M12 | 1.200 | R$ 3,50 |
| Arruela | 800 | R$ 0,40 |

## Avaliação crítica
- Dados de entrada incompletos.
`;

const AVATAR_OK = {
  skin: '#C68A5E', hairColor: '#241A14', hairLength: 'short', hairType: 'curly', top: 'blazer', topColor: '#27314A',
  bottom: 'pants', bottomColor: '#2C313A', beard: true, glasses: false, headset: false,
};

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const dayOffset = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const nextStatus = (agent) => (AGENT_FLOOR[agent] === 1 && agent !== 'coord_juridico' ? 'pendente_juridico' : (agent === 'coord_juridico' ? 'pendente_juridico' : 'pendente_diretor'));

class MockBackend {
  constructor({ genMs = 3000, revMs = 3000, seed = 62, libPage = 20 } = {}) {
    this.genMs = genMs;
    this.revMs = revMs;
    this.libPage = libPage;
    this.users = {
      'ana@equipe.com': { pass: 'senha-ana', name: 'Ana Souza', avatar: null, role: 'admin', removable: false },
      'bruno@equipe.com': { pass: 'senha-bruno', name: 'Bruno Lima', avatar: { ...AVATAR_OK }, role: 'user', removable: true },
      'carla@equipe.com': { pass: 'senha-carla', name: 'Carla Dias', avatar: { ...AVATAR_OK, top: 'dress', topColor: '#D1A93F' }, role: 'user', removable: true },
    };
    this.tokens = new Map();
    this.docs = [];
    this.projects = [];
    this.log = [];
    this.n = 0;
    const statuses = ['pendente_diretor', 'pendente_juridico', 'aprovado', 'devolvido', 'aprovado', 'pendente_diretor'];
    const base = Date.parse('2026-11-01T12:00:00Z');
    for (let i = 0; i < seed; i++) {
      const agent = AGENTS[i % AGENTS.length];
      let status = statuses[i % statuses.length];
      if (AGENT_FLOOR[agent] !== 1 && status === 'pendente_juridico') status = 'pendente_diretor';
      const by = i % 3 === 0 ? 'bruno@equipe.com' : 'carla@equipe.com';
      const at = new Date(base + i * 3600e3).toISOString();
      const open = status !== 'aprovado';
      this.docs.push(this._mk({
        id: 'seed-' + String(i).padStart(3, '0'), title: `Documento ${i} — ${agent}`, agent, docType: i % 5 === 0 ? 'etc' : 'rel', kind: 'documento', output: 'word',
        status, createdBy: by, createdAt: at, desc: 'semente',
        priority: PRIOS[i % PRIOS.length],
        dueDate: i % 4 === 0 ? dayOffset(open ? -2 - (i % 3) : -10) : i % 4 === 1 ? dayOffset(3 + (i % 5)) : null,
        assignee: EMAILS[i % 3],
        history: [{ action: 'generate', by, at }],
        ...(status === 'aprovado' ? { approvedBy: 'Bruno Lima', approvedAt: at } : {}),
      }));
    }
    // documentos aprovados com conteúdo próprio para a Biblioteca (sem mudar a contagem da semente)
    const lib = (id, title, md) => { const d = this.docs.find((x) => x.id === id); d.title = title; d.md = md; d._vers = { 1: md }; };
    lib('seed-002', 'Contrato de transporte rodoviário de bobinas', `# Contrato de transporte rodoviário de bobinas\n\nStatus: RASCUNHO — pendente de validação e aval do Diretor\n\n## 1. Objeto\nTransporte de bobinas entre a usina e o porto, com frete por tonelada.\n\n## 2. Reajuste\nA cláusula de reajuste usa o IPCA acumulado em 12 meses, aplicado no aniversário do contrato.\n\n## Avaliação crítica\n- Índice de reajuste a confirmar com o Jurídico.\n`);
    lib('seed-004', 'Especificação técnica de parafusos <b>M12</b>', `# Especificação técnica de parafusos\n\nStatus: RASCUNHO — pendente de validação e aval do Diretor\n\n## 1. Requisitos\nParafuso <b>M12</b> classe 8.8 com rosca métrica; a cláusula de inspeção prevê ensaio por lote.\n\n## Avaliação crítica\n- Norma aplicável [a preencher].\n`);
    // um documento da Ana aguardando o Diretor (para autoaprovação) e um em erro
    this.docs.push(this._mk({ id: 'ana-dir', title: 'Plano de compras Q1 — Ana', agent: 'comprador', docType: 'nova', kind: 'pesquisa', output: 'pptx', status: 'pendente_diretor', createdBy: 'ana@equipe.com', createdAt: '2026-11-29T10:00:00Z', priority: 'alta', dueDate: dayOffset(1), assignee: 'ana@equipe.com', history: [{ action: 'generate', by: 'ana@equipe.com', at: '2026-11-29T10:00:00Z' }], sources: [{ title: 'Portal de Compras', url: 'https://example.com/compras' }, { title: 'Link perigoso', url: 'javascript:alert(1)' }], truncated: true }));
  }

  _mk(d) {
    const md = d.md ?? MD(d.title);
    return { sources: undefined, priority: 'media', dueDate: null, assignee: d.createdBy, version: 1, thread: [], ...d, md,
      versions: [{ v: 1, at: d.createdAt, by: d.agent, note: 'Versão inicial' }], _vers: { 1: md }, updatedAt: d.createdAt };
  }
  name(email) { return this.users[email]?.name || null; }
  summary(d) {
    const { id, title, agent, docType, kind, output, status, createdBy, createdAt, updatedAt, dueDate, priority, assignee, version, projectId, part } = d;
    return { id, title, agent, docType, kind, output, status, createdBy, createdAt, updatedAt, dueDate, priority, assignee, assigneeName: this.name(assignee), version, projectId: projectId || null, part: !!part, messages: d.thread.length };
  }
  full(d) {
    this._advance(d);
    const out = {};
    for (const [k, v] of Object.entries(d)) if (!k.startsWith('_')) out[k] = v;
    out.assigneeName = this.name(d.assignee);
    return out;
  }
  _advance(d) {
    const now = new Date().toISOString();
    if (d.status === 'gerando' && Date.now() - d._genAt >= this.genMs) {
      if (d._fail) { d.status = 'erro'; d.error = 'A IA não respondeu a tempo (simulado).'; d._fail = false; }
      else {
        if (d.part) d.status = 'concluido';
        else d.status = nextStatus(d.agent);
        d.md = d._consolidated ? MD(d.title) + '\n## Contribuições\n' + d._consolidated.map((a) => `- Seção de ${a}`).join('\n') + '\n' : MD(d.title);
        d._vers[1] = d.md;
        if (d.kind === 'pesquisa') d.sources = [{ title: 'Fonte A', url: 'https://example.com/a' }];
        d.history.push({ action: 'done', by: d.agent, at: now });
      }
      d.updatedAt = now;
    }
    if (d.status === 'revisando' && Date.now() - d._revAt >= this.revMs) {
      const v = d.version + 1;
      const ask = d._ask;
      d.md = d.md.replace('Documento de teste com **negrito** e item [a preencher].', 'Documento revisado com **negrito** e prazo de entrega definido.')
        .replace('## Avaliação crítica', `## Ajuste solicitado\n${ask}\n\n## Avaliação crítica`);
      d._vers[v] = d.md;
      d.version = v;
      d.versions.push({ v, at: now, by: d.agent, note: 'Ajuste: ' + ask.slice(0, 60) });
      d.thread.push({ role: 'agent', at: now, text: `Pronto: incluí a seção “Ajuste solicitado” e defini o prazo de entrega.`, version: v });
      d.status = nextStatus(d.agent);
      d.pendingRevision = false;
      d.history.push({ action: 'revise', by: d.agent, at: now });
      d.updatedAt = now;
    }
  }

  _libItems(url) {
    const q = norm(url.searchParams.get('q') || '').split(/\s+/).filter(Boolean);
    const sector = url.searchParams.get('sector');
    const type = url.searchParams.get('docType');
    let list = this.docs.filter((d) => d.status === 'aprovado' && !d.part)
      .sort((a, b) => String(b.approvedAt || b.createdAt).localeCompare(String(a.approvedAt || a.createdAt)));
    if (sector) list = list.filter((d) => AGENT_SECTOR[d.agent] === sector);
    if (type) list = list.filter((d) => d.docType === type);
    if (q.length) list = list.filter((d) => { const t = norm(`${d.title} ${d.desc} ${d.md}`); return q.every((w) => t.includes(w)); });
    return list.map((d) => {
      const text = String(d.md || '').replace(/^\|?\s*-{3}.*$/gm, ' ').replace(/[#|*>]/g, ' ').replace(/\s+/g, ' ').trim();
      let at = 0;
      if (q.length) { const i = norm(text).indexOf(q[0]); if (i > 0) at = Math.max(0, i - 80); }
      const snippet = (at > 0 ? '…' : '') + text.slice(at, at + 200) + (at + 200 < text.length ? '…' : '');
      return { id: d.id, title: d.title, agent: d.agent, sector: AGENT_SECTOR[d.agent], docType: d.docType, approvedAt: d.approvedAt, approvedByName: d.approvedBy, snippet };
    });
  }

  async handle(route) {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace(/^\/mockapi/, '');
    const method = req.method();
    let body = {};
    try { body = req.postDataJSON() || {}; } catch { body = {}; }
    this.log.push({ method, path: path + url.search, body });
    const send = (status, obj) => route.fulfill({ status, contentType: 'application/json; charset=utf-8', body: JSON.stringify(obj) });

    if (method === 'GET' && path === '/api/weather') return send(200, this.weather || { name: 'Ipatinga', ok: true, tempC: 24, code: 95, isDay: true, cond: 'tempestade', label: 'Tempestade' });
    if (method === 'POST' && path === '/api/login') {
      const u = this.users[String(body.email || '').toLowerCase()];
      if (!u || u.pass !== body.pass) return send(401, { error: 'E-mail ou senha incorretos.', code: 'bad_login' });
      const token = 'tok-' + (++this.n) + '-' + body.email;
      this.tokens.set(token, body.email);
      return send(200, { token, email: body.email, name: u.name, admin: u.role === 'admin', avatar: u.avatar, expiresAt: new Date(Date.now() + 3600e3).toISOString() });
    }
    const auth = req.headers().authorization || '';
    const email = this.tokens.get(auth.replace(/^Bearer /, ''));
    if (!email) return send(401, { error: 'Sessão expirada.', code: 'unauthorized' });
    const me = this.users[email];
    const now = new Date().toISOString();

    if (method === 'GET' && path === '/api/me') return send(200, { email, name: me.name, admin: me.role === 'admin', avatar: me.avatar });
    if (method === 'GET' && path === '/api/users') return send(200, { users: Object.entries(this.users).map(([e, u]) => ({ email: e, name: u.name, role: u.role || 'user', removable: u.removable !== false && (u.role || 'user') === 'user' })) });
    if (method === 'POST' && path === '/api/admin/users') {
      if (me.role !== 'admin') return send(403, { error: 'Só o administrador.', code: 'forbidden' });
      const e = String(body.email || '').toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return send(400, { error: 'E-mail inválido.', code: 'bad_email' });
      if (this.users[e] && this.users[e].removable === false) return send(409, { error: 'Reservado.', code: 'reserved' });
      this.users[e] = { pass: '(hash)', name: String(body.name || e), avatar: null, role: 'user', removable: true };
      return send(200, { user: { email: e, name: this.users[e].name, role: 'user', removable: true } });
    }
    const am = path.match(/^\/api\/admin\/users\/(.+)$/);
    if (am && method === 'DELETE') {
      if (me.role !== 'admin') return send(403, { error: 'Só o administrador.', code: 'forbidden' });
      const e = decodeURIComponent(am[1]).toLowerCase();
      if (e === email) return send(409, { error: 'Você não pode remover a si mesmo.', code: 'self' });
      if (!this.users[e]) return send(404, { error: 'Não encontrado.', code: 'not_found' });
      if (this.users[e].removable === false) return send(409, { error: 'Reservado.', code: 'reserved' });
      delete this.users[e];
      return send(200, { removed: e });
    }
    if (method === 'PUT' && path === '/api/me/avatar') {
      if (!body.avatar || typeof body.avatar !== 'object') return send(400, { error: 'Avatar inválido.' });
      me.avatar = body.avatar;
      return send(200, { avatar: me.avatar });
    }
    if (method === 'GET' && path === '/api/docs') {
      this.docs.forEach((d) => this._advance(d));
      let list = [...this.docs].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const st = url.searchParams.get('status');
      if (st) list = list.filter((d) => d.status === st);
      const off = +(url.searchParams.get('cursor') || 0);
      const page = list.slice(off, off + 50);
      return send(200, { docs: page.map((d) => this.summary(d)), cursor: off + 50 < list.length ? String(off + 50) : null });
    }
    const task = (b) => ({
      dueDate: b.dueDate || null, priority: ['baixa', 'media', 'alta', 'urgente'].includes(b.priority) ? b.priority : 'media',
      assignee: b.assignee === undefined ? email : (b.assignee || null),
    });
    if (method === 'POST' && path === '/api/requests') {
      if (!body.agent || !body.desc) return send(400, { error: 'Pedido incompleto.' });
      if (body.kind === 'pesquisa' && /SEMBUSCA/.test(body.desc)) return send(400, { error: 'A pesquisa na web não está ativada neste servidor.', code: 'search_off' });
      if (body.templateId && !this.docs.some((x) => x.id === body.templateId && x.status === 'aprovado')) return send(400, { error: 'Modelo inválido.', code: 'bad_template' });
      const d = this._mk({
        id: 'req-' + (++this.n), title: body.desc.slice(0, 60), agent: body.agent, docType: body.docType, kind: body.kind, output: body.output,
        status: 'gerando', createdBy: email, createdAt: now, desc: body.desc, md: '', ...task(body), templateId: body.templateId || null,
        history: [{ action: 'generate', by: email, at: now }],
        attachments: (body.attachments || []).map((a) => a.name),
      });
      d._genAt = Date.now(); d._fail = /FALHA/.test(body.desc);
      this.docs.push(d);
      return send(200, { doc: this.full(d) });
    }
    // ---- projetos (§12.3)
    if (method === 'POST' && path === '/api/projects') {
      const agents = Array.isArray(body.agents) ? body.agents : [];
      if (agents.length < 2 || agents.length > 5 || agents.includes('diretor')) return send(400, { error: 'Escolha de 2 a 5 especialistas (sem o Diretor).', code: 'bad_agents' });
      if (!body.desc) return send(400, { error: 'Descreva o pedido.' });
      const id = 'proj-' + (++this.n);
      const consolidator = agents.some((a) => AGENT_SECTOR[a] === 'juridico') ? 'coord_juridico' : agents[0];
      const p = { id, title: body.title || body.desc.slice(0, 60), desc: body.desc, agents, docType: body.docType, output: body.output, ...task(body), consolidator, createdBy: email, createdAt: now, consolidatedId: null };
      this.projects.push(p);
      const parts = agents.map((a, i) => {
        const d = this._mk({ id: `${id}-p${i + 1}`, title: `${p.title} — ${a}`, agent: a, docType: body.docType, kind: 'documento', output: body.output, status: 'gerando', createdBy: email, createdAt: now, desc: body.desc, md: '', ...task(body), projectId: id, part: true, history: [{ action: 'generate', by: email, at: now }] });
        d._genAt = Date.now() + i * 400;
        this.docs.push(d);
        return d;
      });
      return send(200, { project: p, parts: parts.map((d) => this.full(d)) });
    }
    if (method === 'GET' && path === '/api/projects') return send(200, { projects: [...this.projects].reverse(), cursor: null });
    const pm = path.match(/^\/api\/projects\/([^/]+)(\/consolidate)?$/);
    if (pm) {
      const p = this.projects.find((x) => x.id === decodeURIComponent(pm[1]));
      if (!p) return send(404, { error: 'Projeto não encontrado.' });
      const parts = this.docs.filter((d) => d.projectId === p.id && d.part);
      parts.forEach((d) => this._advance(d));
      if (!pm[2] && method === 'GET') {
        const c = this.docs.find((d) => d.id === p.consolidatedId);
        return send(200, { project: p, parts: parts.map((d) => this.summary(d)), consolidated: c ? this.summary(c) : null });
      }
      if (pm[2] && method === 'POST') {
        let c = this.docs.find((d) => d.id === p.consolidatedId);
        if (!c) {
          if (!parts.every((d) => d.status === 'concluido')) return send(409, { error: 'Ainda há partes em andamento.', code: 'parts_pending' });
          c = this._mk({ id: p.id + '-final', title: p.title, agent: p.consolidator, docType: p.docType, kind: 'documento', output: p.output, status: 'gerando', createdBy: p.createdBy, createdAt: now, desc: p.desc, md: '', dueDate: p.dueDate, priority: p.priority, assignee: p.assignee, projectId: p.id, part: false, history: [{ action: 'consolidate', by: email, at: now }] });
          c._genAt = Date.now(); c._consolidated = p.agents;
          this.docs.push(c);
          p.consolidatedId = c.id;
        }
        return send(200, { project: p, doc: this.full(c) });
      }
    }
    // ---- biblioteca (§12.4)
    if (method === 'GET' && path === '/api/library') {
      const all = this._libItems(url);
      const off = +(url.searchParams.get('cursor') || 0);
      return send(200, { items: all.slice(off, off + this.libPage), cursor: off + this.libPage < all.length ? String(off + this.libPage) : null });
    }
    const vm = path.match(/^\/api\/docs\/([^/]+)\/versions\/(\d+)$/);
    if (vm && method === 'GET') {
      const d = this.docs.find((x) => x.id === decodeURIComponent(vm[1]));
      if (!d || !d._vers[+vm[2]]) return send(404, { error: 'Versão não encontrada.' });
      return send(200, { v: +vm[2], md: d._vers[+vm[2]] });
    }
    const m = path.match(/^\/api\/docs\/([^/]+)(?:\/(validate|approve|return|retry|run|messages))?$/);
    if (m) {
      const d = this.docs.find((x) => x.id === decodeURIComponent(m[1]));
      if (!d) return send(404, { error: 'Documento não encontrado.' });
      const act = m[2];
      if (!act && method === 'GET') return send(200, { doc: this.full(d) });
      if (!act && method === 'PATCH') {
        const changes = {};
        if ('dueDate' in body) changes.dueDate = body.dueDate || null;
        if ('priority' in body) { if (!['baixa', 'media', 'alta', 'urgente'].includes(body.priority)) return send(400, { error: 'Prioridade inválida.' }); changes.priority = body.priority; }
        if ('assignee' in body) { if (body.assignee && !this.users[body.assignee]) return send(400, { error: 'Responsável inválido.' }); changes.assignee = body.assignee || null; }
        if ('title' in body && String(body.title || '').trim()) changes.title = String(body.title).trim();
        Object.assign(d, changes);
        d.history.push({ action: 'edit', by: email, at: now });
        d.updatedAt = now;
        return send(200, { doc: this.full(d) });
      }
      if (act === 'run') return send(200, { doc: this.full(d) }); // a geração simulada avança pelo relógio
      this._advance(d);
      if (act === 'messages') {
        const text = String(body.text || '').trim();
        if (!text || text.length > 4000) return send(400, { error: 'Mensagem vazia ou longa demais.' });
        if (d.part) return send(409, { error: 'Partes de projeto não recebem ajustes.', code: 'bad_status' });
        if (!['pendente_juridico', 'pendente_diretor', 'devolvido', 'aprovado'].includes(d.status)) return send(409, { error: 'O documento não aceita ajustes agora.', code: 'bad_status' });
        d.thread.push({ role: 'user', by: email, byName: me.name, at: now, text });
        d.status = 'revisando'; d.pendingRevision = true; d._revAt = Date.now(); d._ask = text;
        d.history.push({ action: 'message', by: email, at: now });
        d.updatedAt = now;
        return send(200, { doc: this.full(d) });
      }
      if (act === 'retry') {
        if (d.status !== 'erro') return send(409, { error: 'Só é possível tentar de novo um pedido com erro.' });
        d.status = 'gerando'; d._genAt = Date.now(); d.error = undefined; d.history.push({ action: 'retry', by: email, at: now });
        return send(200, { doc: this.full(d) });
      }
      if (d.part) return send(409, { error: 'Partes de projeto não passam por aval.', code: 'bad_status' });
      if (act === 'return') {
        if (!String(body.note || '').trim()) return send(400, { error: 'A observação é obrigatória.' });
        if (!['pendente_juridico', 'pendente_diretor'].includes(d.status)) return send(409, { error: 'Status não permite esta ação.', code: 'bad_status' });
        d.status = 'devolvido'; d.history.push({ action: 'return', by: email, at: now, note: body.note });
        return send(200, { doc: this.full(d) });
      }
      const need = act === 'validate' ? 'pendente_juridico' : 'pendente_diretor';
      if (d.status !== need) return send(409, { error: 'Status não permite esta ação.', code: 'bad_status' });
      const self = d.createdBy === email;
      if (self && !body.confirmSelf) return send(409, { error: 'Você gerou este documento.', code: 'self_approval' });
      d.history.push({ action: act, by: email, at: now, ...(self ? { self: true } : {}) });
      if (act === 'validate') d.status = 'pendente_diretor';
      else { d.status = 'aprovado'; d.approvedBy = me.name; d.approvedAt = now; }
      d.updatedAt = now;
      return send(200, { doc: this.full(d) });
    }
    if (method === 'POST' && path === '/api/tts') return send(501, { error: 'Voz não configurada.', code: 'tts_off' });
    return send(404, { error: 'Rota inexistente: ' + path });
  }
}

module.exports = { MockBackend, AVATAR_OK };
