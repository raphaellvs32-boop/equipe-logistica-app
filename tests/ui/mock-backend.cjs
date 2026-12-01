// Backend SIMULADO (docs/ARQUITETURA.md §8) para os testes de interface, via page.route.
// Estado em memória por instância; geração assíncrona: "gerando" → pendente após GEN_MS.

const AGENT_FLOOR = {
  coord_juridico: 1, adv_contratual: 1, adv_trabalhista: 1, adv_tributario: 1, adv_societario: 1, adv_ambiental: 1,
  diretor: 3,
};
const AGENTS = ['suprimentos', 'comprador', 'estoque', 'mrp', 'contratos', 'logistica', 'planejamento', 'dados', 'custos', 'financeiro', 'solda', 'qualidade', 'seguranca', 'editor', 'humanizer', 'adv_contratual', 'adv_trabalhista'];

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

class MockBackend {
  constructor({ genMs = 3000, seed = 62 } = {}) {
    this.genMs = genMs;
    this.users = {
      'ana@equipe.com': { pass: 'senha-ana', name: 'Ana Souza', avatar: null },
      'bruno@equipe.com': { pass: 'senha-bruno', name: 'Bruno Lima', avatar: { ...AVATAR_OK } },
      'carla@equipe.com': { pass: 'senha-carla', name: 'Carla Dias', avatar: { ...AVATAR_OK, top: 'dress', topColor: '#D1A93F' } },
    };
    this.tokens = new Map();
    this.docs = [];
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
      this.docs.push(this._mk({
        id: 'seed-' + String(i).padStart(3, '0'), title: `Documento ${i} — ${agent}`, agent, docType: 'rel', kind: 'documento', output: 'word',
        status, createdBy: by, createdAt: at, desc: 'semente',
        history: [{ action: 'generate', by, at }],
        ...(status === 'aprovado' ? { approvedBy: 'Bruno Lima', approvedAt: at } : {}),
      }));
    }
    // um documento da Ana aguardando o Diretor (para autoaprovação) e um em erro
    this.docs.push(this._mk({ id: 'ana-dir', title: 'Plano de compras Q1 — Ana', agent: 'comprador', docType: 'nova', kind: 'pesquisa', output: 'pptx', status: 'pendente_diretor', createdBy: 'ana@equipe.com', createdAt: '2026-11-29T10:00:00Z', history: [{ action: 'generate', by: 'ana@equipe.com', at: '2026-11-29T10:00:00Z' }], sources: [{ title: 'Portal de Compras', url: 'https://example.com/compras' }, { title: 'Link perigoso', url: 'javascript:alert(1)' }], truncated: true }));
  }

  _mk(d) { return { md: MD(d.title), sources: undefined, ...d, updatedAt: d.createdAt }; }
  summary(d) { const { id, title, agent, docType, kind, output, status, createdBy, createdAt, updatedAt } = d; return { id, title, agent, docType, kind, output, status, createdBy, createdAt, updatedAt }; }
  full(d) {
    this._advance(d);
    const { _genAt, _fail, ...rest } = d;
    return rest;
  }
  _advance(d) {
    if (d.status === 'gerando' && Date.now() - d._genAt >= this.genMs) {
      if (d._fail) { d.status = 'erro'; d.error = 'A IA não respondeu a tempo (simulado).'; d._fail = false; }
      else {
        d.status = AGENT_FLOOR[d.agent] === 1 ? 'pendente_juridico' : 'pendente_diretor';
        d.md = MD(d.title);
        if (d.kind === 'pesquisa') d.sources = [{ title: 'Fonte A', url: 'https://example.com/a' }];
        d.history.push({ action: 'done', by: d.agent, at: new Date().toISOString() });
      }
      d.updatedAt = new Date().toISOString();
    }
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

    if (method === 'POST' && path === '/api/login') {
      const u = this.users[String(body.email || '').toLowerCase()];
      if (!u || u.pass !== body.pass) return send(401, { error: 'E-mail ou senha incorretos.', code: 'bad_login' });
      const token = 'tok-' + (++this.n) + '-' + body.email;
      this.tokens.set(token, body.email);
      return send(200, { token, email: body.email, name: u.name, avatar: u.avatar, expiresAt: new Date(Date.now() + 3600e3).toISOString() });
    }
    const auth = req.headers().authorization || '';
    const email = this.tokens.get(auth.replace(/^Bearer /, ''));
    if (!email) return send(401, { error: 'Sessão expirada.', code: 'unauthorized' });
    const me = this.users[email];

    if (method === 'GET' && path === '/api/me') return send(200, { email, name: me.name, avatar: me.avatar });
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
    if (method === 'POST' && path === '/api/requests') {
      if (!body.agent || !body.desc) return send(400, { error: 'Pedido incompleto.' });
      if (body.kind === 'pesquisa' && /SEMBUSCA/.test(body.desc)) return send(400, { error: 'A pesquisa na web não está ativada neste servidor.', code: 'search_off' });
      const now = new Date().toISOString();
      const d = {
        id: 'req-' + (++this.n), title: body.desc.slice(0, 60), agent: body.agent, docType: body.docType, kind: body.kind, output: body.output,
        status: 'gerando', createdBy: email, createdAt: now, updatedAt: now, desc: body.desc, md: '',
        history: [{ action: 'generate', by: email, at: now }], _genAt: Date.now(), _fail: /FALHA/.test(body.desc),
        attachments: (body.attachments || []).map((a) => a.name),
      };
      this.docs.push(d);
      return send(200, { doc: this.full(d) });
    }
    const m = path.match(/^\/api\/docs\/([^/]+)(?:\/(validate|approve|return|retry|run))?$/);
    if (m) {
      const d = this.docs.find((x) => x.id === decodeURIComponent(m[1]));
      if (!d) return send(404, { error: 'Documento não encontrado.' });
      const act = m[2];
      if (!act && method === 'GET') return send(200, { doc: this.full(d) });
      if (act === 'run') return send(200, { doc: this.full(d) }); // a geração simulada avança pelo relógio
      const now = new Date().toISOString();
      if (act === 'retry') {
        if (d.status !== 'erro') return send(409, { error: 'Só é possível tentar de novo um pedido com erro.' });
        d.status = 'gerando'; d._genAt = Date.now(); d.error = undefined; d.history.push({ action: 'retry', by: email, at: now });
        return send(200, { doc: this.full(d) });
      }
      if (act === 'return') {
        if (!String(body.note || '').trim()) return send(400, { error: 'A observação é obrigatória.' });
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
