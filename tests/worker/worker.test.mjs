// Testes do worker.js — rodar com: node tests/worker/worker.test.mjs  (Node 22, sem dependências)
// Nunca chama APIs reais: globalThis.fetch é substituído por um simulador.
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import assert from "node:assert/strict";

const here = dirname(fileURLToPath(import.meta.url));
const src = await readFile(join(here, "../../worker.js"), "utf8");
const worker = (await import("data:text/javascript;base64," + Buffer.from(src).toString("base64"))).default;

// ------------------------------------------------------------------ KV simulado
class MockKV {
  constructor() { this.m = new Map(); }
  async get(key, opt) {
    const e = this.m.get(key);
    if (!e) return null;
    const type = typeof opt === "string" ? opt : opt && opt.type;
    if (type === "arrayBuffer") return e.value instanceof ArrayBuffer ? e.value : new TextEncoder().encode(String(e.value)).buffer;
    if (type === "json") return JSON.parse(e.value);
    if (e.value instanceof ArrayBuffer) return new TextDecoder().decode(e.value);
    return e.value;
  }
  async put(key, value, opts = {}) {
    let v = value;
    if (ArrayBuffer.isView(value)) v = value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength);
    else if (!(value instanceof ArrayBuffer)) v = String(value);
    if (opts.metadata !== undefined) assert.ok(JSON.stringify(opts.metadata).length <= 1024, "metadata > 1024 bytes");
    this.m.set(key, { value: v, metadata: opts.metadata, opts });
  }
  async delete(key) { this.m.delete(key); }
  async list({ prefix = "", limit = 1000, cursor } = {}) {
    const names = [...this.m.keys()].filter((k) => k.startsWith(prefix)).sort();
    const start = cursor ? parseInt(cursor, 10) : 0;
    const slice = names.slice(start, start + limit);
    const end = start + slice.length;
    const complete = end >= names.length;
    return {
      keys: slice.map((name) => ({ name, metadata: this.m.get(name).metadata })),
      list_complete: complete,
      cursor: complete ? undefined : String(end),
    };
  }
}

// ------------------------------------------------------------------ fetch simulado
const calls = [];
let anthropicQueue = [];   // respostas (ou funções) na ordem
let ttsHandler = null;
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = typeof input === "string" ? input : input.url;
  const body = init.body ? JSON.parse(init.body) : null;
  calls.push({ url, init, body });
  if (url.startsWith("https://api.anthropic.com/")) {
    const next = anthropicQueue.shift();
    if (!next) throw new Error("chamada inesperada à API da Anthropic");
    const r = typeof next === "function" ? await next(body) : next;
    return new Response(JSON.stringify(r.body), { status: r.status || 200, headers: { "content-type": "application/json" } });
  }
  if (url.startsWith("https://texttospeech.googleapis.com/")) {
    const r = ttsHandler(body, url);
    return new Response(JSON.stringify(r.body), { status: r.status || 200, headers: { "content-type": "application/json" } });
  }
  throw new Error("rede bloqueada nos testes: " + url);
};
void realFetch;

const aiText = (text, extra = {}) => ({ body: { model: "m", stop_reason: "end_turn", content: [{ type: "text", text }], ...extra } });

// ------------------------------------------------------------------ ambiente
async function makeUser(email, name, pass) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 10000 }, key, 256);
  const b64 = (u) => Buffer.from(u).toString("base64");
  return { e: email, n: name, s: b64(salt), i: 10000, h: b64(new Uint8Array(bits)) };
}
const USERS = [
  await makeUser("Ana@Empresa.com.br", "Ana", "senha-da-ana-123"),
  await makeUser("bruno@empresa.com.br", "Bruno", "senha-do-bruno-123"),
];

function makeEnv(extra = {}) {
  return { ANTHROPIC_API_KEY: "test-key", SESSION_SECRET: "segredo-de-teste-bem-longo", USERS: JSON.stringify(USERS), DB: new MockKV(), ...extra };
}
function makeCtx() {
  const promises = [];
  return { promises, waitUntil(p) { promises.push(p); }, async flush() { while (promises.length) await promises.shift(); } };
}

async function call(env, method, path, { body, token, ip, ctx } = {}) {
  const headers = { "content-type": "application/json" };
  if (token) headers.authorization = "Bearer " + token;
  if (ip) headers["CF-Connecting-IP"] = ip;
  const req = new Request("https://worker.test" + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const c = ctx || makeCtx();
  const res = await worker.fetch(req, env, c);
  const ct = res.headers.get("content-type") || "";
  const data = ct.includes("json") ? await res.json() : new Uint8Array(await res.arrayBuffer());
  return { status: res.status, data, headers: res.headers, ctx: c };
}
async function login(env, email = "ana@empresa.com.br", pass = "senha-da-ana-123", remember = false) {
  const r = await call(env, "POST", "/api/login", { body: { email, pass, remember } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data.token;
}
async function generateDoc(env, token, body, aiResponses = [aiText("Status: RASCUNHO — pendente de validação e aval do Diretor\n\n# Doc\n\n## Avaliação crítica\nok")]) {
  anthropicQueue.push(...aiResponses);
  const ctx = makeCtx();
  const r = await call(env, "POST", "/api/requests", { token, ctx, body: { agent: "suprimentos", docType: "etc", kind: "documento", output: "word", desc: "Comprar válvulas", ...body } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.doc.status, "gerando");
  await call(env, "POST", "/api/docs/" + r.data.doc.id + "/run", { token });
  const g = await call(env, "GET", "/api/docs/" + r.data.doc.id, { token });
  return g.data.doc;
}

// ------------------------------------------------------------------ mini executor
const tests = [];
const test = (name, fn) => tests.push({ name, fn });

// ================================================================== testes
test("login por e-mail (sem diferenciar maiúsculas), remember e expiresAt", async () => {
  const env = makeEnv();
  const r = await call(env, "POST", "/api/login", { body: { email: "  ANA@empresa.COM.br ", pass: "senha-da-ana-123" } });
  assert.equal(r.status, 200);
  assert.equal(r.data.email, "ana@empresa.com.br");
  assert.equal(r.data.name, "Ana");
  assert.equal(r.data.avatar, null);
  const h12 = Date.parse(r.data.expiresAt) - Date.now();
  assert.ok(h12 > 11.9 * 3600e3 && h12 <= 12 * 3600e3, "12 h");
  const r2 = await call(env, "POST", "/api/login", { body: { email: "ana@empresa.com.br", pass: "senha-da-ana-123", remember: true } });
  const d30 = Date.parse(r2.data.expiresAt) - Date.now();
  assert.ok(d30 > 29.9 * 86400e3 && d30 <= 30 * 86400e3, "30 dias");
  const bad = await call(env, "POST", "/api/login", { body: { email: "ana@empresa.com.br", pass: "errada" } });
  assert.equal(bad.status, 401);
  const unknown = await call(env, "POST", "/api/login", { body: { email: "ninguem@x.com", pass: "senha-da-ana-123" } });
  assert.equal(unknown.status, 401);
});

test("token adulterado ou ausente → 401; /api/me com token válido", async () => {
  const env = makeEnv();
  const token = await login(env);
  const me = await call(env, "GET", "/api/me", { token });
  assert.deepEqual(me.data, { email: "ana@empresa.com.br", name: "Ana", avatar: null });
  const [body, sig] = token.split(".");
  const payload = JSON.parse(Buffer.from(body, "base64url").toString());
  payload.e = "bruno@empresa.com.br";
  const forged = Buffer.from(JSON.stringify(payload)).toString("base64url") + "." + sig;
  assert.equal((await call(env, "GET", "/api/me", { token: forged })).status, 401);
  assert.equal((await call(env, "GET", "/api/me", { token: token.slice(0, -2) + "xx" })).status, 401);
  assert.equal((await call(env, "GET", "/api/me", {})).status, 401);
  // token expirado (assinado corretamente, mas exp no passado) — usa outro segredo para provar que a assinatura importa
  const env2 = makeEnv({ SESSION_SECRET: "outro-segredo" });
  assert.equal((await call(env2, "GET", "/api/me", { token })).status, 401);
});

test("avatar: válido é salvo e volta no login; inválido é descartado", async () => {
  const env = makeEnv();
  const token = await login(env);
  const av = { skin: "#aabbcc", hairColor: "#112233", hairLength: "long", hairType: "curly", top: "dress", topColor: "#84BD00", bottom: "skirt", bottomColor: "#000000", beard: false, glasses: true, headset: true };
  const r = await call(env, "PUT", "/api/me/avatar", { token, body: { avatar: av } });
  assert.equal(r.status, 200);
  assert.equal(r.data.avatar.skin, "#AABBCC");
  assert.equal(r.data.avatar.top, "dress");
  assert.equal(r.data.avatar.glasses, true);
  const me = await call(env, "GET", "/api/me", { token });
  assert.deepEqual(me.data.avatar, r.data.avatar);
  const l = await call(env, "POST", "/api/login", { body: { email: "ana@empresa.com.br", pass: "senha-da-ana-123" } });
  assert.deepEqual(l.data.avatar, r.data.avatar);
  // valores inválidos → padrões; campos desconhecidos descartados
  const bad = await call(env, "PUT", "/api/me/avatar", { token, body: { avatar: { skin: "red", hairLength: "moicano", top: "<script>", beard: "sim", glasses: true, extra: 1 } } });
  assert.equal(bad.status, 200);
  assert.match(bad.data.avatar.skin, /^#[0-9A-F]{6}$/);
  assert.notEqual(bad.data.avatar.skin, "red");
  assert.ok(["buzz", "short", "medium", "long"].includes(bad.data.avatar.hairLength));
  assert.notEqual(bad.data.avatar.top, "<script>");
  assert.equal(bad.data.avatar.beard, false);
  assert.equal(bad.data.avatar.glasses, true);
  assert.equal(bad.data.avatar.extra, undefined);
  assert.equal((await call(env, "PUT", "/api/me/avatar", { token, body: { avatar: "x" } })).status, 400);
});

test("pedido assíncrono: responde 'gerando' na hora e termina em pendente_diretor", async () => {
  const env = makeEnv();
  const token = await login(env);
  let open;
  const gate = new Promise((res) => (open = res));
  anthropicQueue.push(async () => { await gate; return aiText("Status: RASCUNHO — pendente de validação e aval do Diretor\n\n# ETC\n[a preencher]"); });
  const ctx = makeCtx();
  const r = await call(env, "POST", "/api/requests", { token, ctx, body: { agent: "suprimentos", docType: "etc", kind: "documento", output: "word", desc: "Válvulas" } });
  assert.equal(r.data.doc.status, "gerando");
  assert.equal(r.data.doc.createdBy, "ana@empresa.com.br");
  assert.equal(r.data.doc.createdByName, "Ana");
  assert.equal(ctx.promises.length, 0, "a geração não depende de ctx.waitUntil");
  const running = call(env, "POST", "/api/docs/" + r.data.doc.id + "/run", { token });
  await new Promise((res) => setTimeout(res, 20));
  const before = await call(env, "GET", "/api/docs/" + r.data.doc.id, { token });
  assert.equal(before.data.doc.status, "gerando");
  const dup = await call(env, "POST", "/api/docs/" + r.data.doc.id + "/run", { token });
  assert.equal(dup.status, 202, "segunda chamada de /run não gera de novo");
  open();
  assert.equal((await running).status, 200);
  const after = await call(env, "GET", "/api/docs/" + r.data.doc.id, { token });
  assert.equal(after.data.doc.status, "pendente_diretor");
  assert.match(after.data.doc.md, /RASCUNHO/);
  // padrão da chamada à API
  const c = calls.filter((x) => x.url.startsWith("https://api.anthropic.com/")).at(-1);
  assert.equal(c.init.headers["anthropic-version"], "2026-10-21");
  assert.equal(c.init.headers["anthropic-beta"], "server-side-fallback-2026-07-01");
  assert.equal(c.body.model, "claude-opus-5-5");
  assert.deepEqual(c.body.output_config, { effort: "medium" });
  assert.equal(c.body.fallbacks, "default");
  assert.equal(c.body.thinking, undefined);
  assert.equal(c.body.temperature, undefined);
  assert.equal(c.body.tools, undefined);
  assert.equal(c.body.messages.length, 1);
  assert.equal(c.body.messages[0].role, "user");
  assert.match(c.body.system, /Avaliação crítica/);
  assert.match(c.body.system, /\[a preencher\]/);
  // Resumo da lista com createdBy e createdByName
  const list = await call(env, "GET", "/api/docs", { token });
  const s = list.data.docs[0];
  for (const k of ["id", "title", "agent", "docType", "kind", "output", "status", "createdBy", "createdByName", "createdAt", "updatedAt"]) assert.ok(k in s, k);
  assert.equal(s.createdByName, "Ana");
});

test("validações do pedido: agente, descrição, anexos", async () => {
  const env = makeEnv();
  const token = await login(env);
  assert.equal((await call(env, "POST", "/api/requests", { token, body: { agent: "x", desc: "a" } })).status, 400);
  assert.equal((await call(env, "POST", "/api/requests", { token, body: { agent: "comprador", desc: "  " } })).status, 400);
  const img = await call(env, "POST", "/api/requests", { token, body: { agent: "comprador", desc: "a", attachments: [{ name: "f.png", mediaType: "image/png", data: "AAAA" }] } });
  assert.equal(img.status, 400);
  const four = Array.from({ length: 4 }, (_, i) => ({ name: i + ".txt", mediaType: "text/plain", data: "QQ==" }));
  assert.equal((await call(env, "POST", "/api/requests", { token, body: { agent: "comprador", desc: "a", attachments: four } })).status, 400);
  const big = Buffer.alloc(4 * 1024 * 1024 + 3).toString("base64");
  assert.equal((await call(env, "POST", "/api/requests", { token, body: { agent: "comprador", desc: "a", attachments: [{ name: "g.txt", mediaType: "text/plain", data: big }] } })).status, 400);
  assert.equal(anthropicQueue.length, 0);
});

test("erro da IA → status erro → retry → pendente", async () => {
  const env = makeEnv();
  const token = await login(env);
  const doc = await generateDoc(env, token, {}, [{ status: 529, body: { error: { message: "Overloaded" } } }]);
  assert.equal(doc.status, "erro");
  assert.match(doc.error, /Overloaded/);
  // retry só de 'erro'
  anthropicQueue.push(aiText("Status: RASCUNHO\n# ok"));
  const ctx = makeCtx();
  const r = await call(env, "POST", "/api/docs/" + doc.id + "/retry", { token, ctx });
  assert.equal(r.status, 200);
  assert.equal(r.data.doc.status, "gerando");
  assert.equal(r.data.doc.error, undefined);
  await call(env, "POST", "/api/docs/" + doc.id + "/run", { token });
  const g = await call(env, "GET", "/api/docs/" + doc.id, { token });
  assert.equal(g.data.doc.status, "pendente_diretor");
  assert.equal((await call(env, "POST", "/api/docs/" + doc.id + "/retry", { token })).status, 409);
});

test("recusa da IA vira erro; 'gerando' parado vira erro e aceita retry", async () => {
  const env = makeEnv();
  const token = await login(env);
  const doc = await generateDoc(env, token, {}, [{ body: { stop_reason: "refusal", content: [] } }]);
  assert.equal(doc.status, "erro");
  assert.match(doc.error, /recusou/);
  // documento preso em 'gerando' há muito tempo
  const raw = JSON.parse(await env.DB.get("doc:" + doc.id));
  raw.status = "gerando"; raw.updatedAt = new Date(Date.now() - 30 * 60e3).toISOString();
  await env.DB.put("doc:" + doc.id, JSON.stringify(raw), { metadata: {} });
  const g = await call(env, "GET", "/api/docs/" + doc.id, { token });
  assert.equal(g.data.doc.status, "erro");
});

test("jurídico: advogado → pendente_juridico; coordenador → pendente_diretor", async () => {
  const env = makeEnv();
  const token = await login(env);
  const adv = await generateDoc(env, token, { agent: "adv_contratual", docType: "parecer" });
  assert.equal(adv.status, "pendente_juridico");
  const c = calls.filter((x) => x.url.startsWith("https://api.anthropic.com/")).at(-1);
  assert.match(c.body.system, /Setor Jurídico/);
  const coord = await generateDoc(env, token, { agent: "coord_juridico", docType: "parecer" });
  assert.equal(coord.status, "pendente_diretor");
  const sup = await generateDoc(env, token, { agent: "planejamento" });
  assert.equal(sup.status, "pendente_diretor");
  const ag = await call(env, "GET", "/api/agents", { token });
  const floor = Object.fromEntries(ag.data.agents.map((a) => [a.id, a.floor]));
  assert.equal(floor.diretor, 3); assert.equal(floor.coord_juridico, 1); assert.equal(floor.planejamento, 2); assert.equal(floor.logistica, 0);
});

test("autoaprovação: 409 sem confirmSelf; com confirmação marca self:true; outra pessoa não", async () => {
  const env = makeEnv();
  const ana = await login(env);
  const bruno = await login(env, "bruno@empresa.com.br", "senha-do-bruno-123");
  const doc = await generateDoc(env, ana, { agent: "adv_tributario", docType: "parecer" });
  const v1 = await call(env, "POST", "/api/docs/" + doc.id + "/validate", { token: ana, body: {} });
  assert.equal(v1.status, 409);
  assert.equal(v1.data.code, "self_approval");
  const v2 = await call(env, "POST", "/api/docs/" + doc.id + "/validate", { token: ana, body: { confirmSelf: true, note: "conferido" } });
  assert.equal(v2.status, 200);
  assert.equal(v2.data.doc.status, "pendente_diretor");
  const h = v2.data.doc.history.at(-1);
  assert.equal(h.action, "validate"); assert.equal(h.self, true); assert.equal(h.by, "Ana"); assert.equal(h.note, "conferido");
  const a = await call(env, "POST", "/api/docs/" + doc.id + "/approve", { token: bruno, body: {} });
  assert.equal(a.status, 200);
  assert.equal(a.data.doc.status, "aprovado");
  assert.equal(a.data.doc.approvedBy, "Bruno");
  assert.equal(a.data.doc.history.at(-1).self, undefined);
  // aprovar de novo → 409 de status
  assert.equal((await call(env, "POST", "/api/docs/" + doc.id + "/approve", { token: bruno, body: {} })).data.code, "bad_status");
});

test("aval pelo próprio autor exige confirmSelf", async () => {
  const env = makeEnv();
  const ana = await login(env);
  const doc = await generateDoc(env, ana, {});
  const r = await call(env, "POST", "/api/docs/" + doc.id + "/approve", { token: ana, body: { confirmSelf: false } });
  assert.equal(r.data.code, "self_approval");
  const ok = await call(env, "POST", "/api/docs/" + doc.id + "/approve", { token: ana, body: { confirmSelf: true } });
  assert.equal(ok.data.doc.status, "aprovado");
  assert.equal(ok.data.doc.history.at(-1).self, true);
});

test("return exige nota", async () => {
  const env = makeEnv();
  const ana = await login(env);
  const doc = await generateDoc(env, ana, {});
  const r = await call(env, "POST", "/api/docs/" + doc.id + "/return", { token: ana, body: { note: "   " } });
  assert.equal(r.status, 400);
  assert.equal(r.data.code, "note_required");
  const ok = await call(env, "POST", "/api/docs/" + doc.id + "/return", { token: ana, body: { note: "Faltou escopo" } });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.doc.status, "devolvido");
  assert.equal(ok.data.doc.history.at(-1).note, "Faltou escopo");
});

test("paginação: 50 por página, mais novo primeiro, filtro por status", async () => {
  const env = makeEnv();
  const token = await login(env);
  // 120 documentos sintéticos direto no KV (ids com tempo invertido)
  const base = Date.now();
  for (let i = 0; i < 120; i++) {
    const t = base + i * 1000;
    const id = (9999999999999 - t).toString(36).padStart(9, "0") + String(i).padStart(5, "0");
    const status = i % 3 === 0 ? "aprovado" : "pendente_diretor";
    const meta = { id, title: "Doc " + i, agent: "suprimentos", docType: "rel", kind: "documento", output: "word", status, createdBy: "ana@empresa.com.br", createdByName: "Ana", createdAt: new Date(t).toISOString(), updatedAt: new Date(t).toISOString() };
    await env.DB.put("doc:" + id, JSON.stringify({ ...meta, md: "", history: [] }), { metadata: meta });
  }
  const p1 = await call(env, "GET", "/api/docs", { token });
  assert.equal(p1.data.docs.length, 50);
  assert.equal(p1.data.docs[0].title, "Doc 119");
  assert.ok(p1.data.cursor);
  const p2 = await call(env, "GET", "/api/docs?cursor=" + encodeURIComponent(p1.data.cursor), { token });
  assert.equal(p2.data.docs.length, 50);
  const p3 = await call(env, "GET", "/api/docs?cursor=" + encodeURIComponent(p2.data.cursor), { token });
  assert.equal(p3.data.docs.length, 20);
  assert.equal(p3.data.cursor, null);
  const ids = new Set([...p1.data.docs, ...p2.data.docs, ...p3.data.docs].map((d) => d.id));
  assert.equal(ids.size, 120);
  // filtro: 40 aprovados
  const f1 = await call(env, "GET", "/api/docs?status=aprovado", { token });
  assert.ok(f1.data.docs.every((d) => d.status === "aprovado"));
  let total = f1.data.docs.length, cur = f1.data.cursor;
  assert.ok(total <= 50);
  while (cur) {
    const f = await call(env, "GET", "/api/docs?status=aprovado&cursor=" + encodeURIComponent(cur), { token });
    assert.ok(f.data.docs.every((d) => d.status === "aprovado"));
    total += f.data.docs.length; cur = f.data.cursor;
  }
  assert.equal(total, 40);
  const pend = await call(env, "GET", "/api/docs?status=pendente_diretor", { token });
  assert.equal(pend.data.docs.length, 50);
  assert.ok(pend.data.cursor);
});

test("pesquisa desligada → 400 search_off", async () => {
  const env = makeEnv();
  const token = await login(env);
  const r = await call(env, "POST", "/api/requests", { token, body: { agent: "suprimentos", docType: "rel", kind: "pesquisa", desc: "mercado de aço" } });
  assert.equal(r.status, 400);
  assert.equal(r.data.code, "search_off");
});

test("pesquisa ligada: ferramenta web_search, pause_turn reenviado e sources extraídas", async () => {
  const env = makeEnv({ ENABLE_WEB_SEARCH: "1" });
  const token = await login(env);
  const first = {
    body: {
      stop_reason: "pause_turn",
      content: [
        { type: "server_tool_use", id: "s1", name: "web_search", input: { query: "aço" } },
        { type: "web_search_tool_result", tool_use_id: "s1", content: [
          { type: "web_search_result", url: "https://a.example/1", title: "Fonte A" },
          { type: "web_search_result", url: "https://b.example/2", title: "Fonte B" },
        ] },
      ],
    },
  };
  const second = (body) => {
    assert.equal(body.messages.length, 2, "conversa reenviada com o turno do assistente");
    assert.equal(body.messages[1].role, "assistant");
    return {
      body: {
        stop_reason: "end_turn",
        content: [
          { type: "web_search_tool_result", tool_use_id: "s2", content: { type: "web_search_tool_result_error", error_code: "max_uses_exceeded" } },
          { type: "web_search_tool_result", tool_use_id: "s3", content: [{ type: "web_search_result", url: "https://a.example/1", title: "Fonte A" }] },
          { type: "text", text: "Status: RASCUNHO\n\nO preço " },
          { type: "text", text: "subiu.", citations: [{ url: "https://a.example/1" }] },
        ],
      },
    };
  };
  const doc = await generateDoc(env, token, { kind: "pesquisa", docType: "rel" }, [first, second]);
  assert.equal(doc.status, "pendente_diretor");
  assert.equal(doc.kind, "pesquisa");
  assert.deepEqual(doc.sources, [{ title: "Fonte A", url: "https://a.example/1" }, { title: "Fonte B", url: "https://b.example/2" }]);
  assert.match(doc.md, /O preço subiu\./);
  const c = calls.filter((x) => x.url.startsWith("https://api.anthropic.com/")).at(-1);
  assert.deepEqual(c.body.tools, [{ type: "web_search_20260209", name: "web_search", max_uses: 5 }]);
});

test("pause_turn além do limite vira erro", async () => {
  const env = makeEnv({ ENABLE_WEB_SEARCH: "1" });
  const token = await login(env);
  const pause = { body: { stop_reason: "pause_turn", content: [{ type: "text", text: "..." }] } };
  const doc = await generateDoc(env, token, { kind: "pesquisa" }, [pause, pause, pause, pause]);
  assert.equal(doc.status, "erro");
  assert.equal(anthropicQueue.length, 0);
});

test("anexos: PDF vira bloco document antes do texto; CSV vira texto com o nome", async () => {
  const env = makeEnv();
  const token = await login(env);
  const pdf = Buffer.from("%PDF-1.4 teste").toString("base64");
  const csv = Buffer.from("item;qtd\nválvula;3").toString("base64");
  const doc = await generateDoc(env, token, { attachments: [{ name: "lista.csv", mediaType: "text/csv", data: csv }, { name: "espec.pdf", mediaType: "application/pdf", data: pdf }] });
  assert.equal(doc.status, "pendente_diretor");
  assert.deepEqual(doc.attachments.map((a) => a.name), ["lista.csv", "espec.pdf"]);
  assert.equal(doc.attachments[0].data, undefined, "doc não guarda o conteúdo do anexo");
  const c = calls.filter((x) => x.url.startsWith("https://api.anthropic.com/")).at(-1);
  const content = c.body.messages[0].content;
  assert.equal(content[0].type, "document");
  assert.deepEqual(content[0].source, { type: "base64", media_type: "application/pdf", data: pdf });
  assert.equal(content[1].type, "text");
  assert.match(content[1].text, /lista\.csv/);
  assert.match(content[1].text, /válvula;3/);
  assert.equal(content.at(-1).type, "text");
  assert.match(content.at(-1).text, /<solicitacao>/);
});

test("output áudio/vídeo/pptx acrescenta a convenção de narração", async () => {
  const env = makeEnv();
  const token = await login(env);
  for (const output of ["audio", "video", "pptx"]) {
    await generateDoc(env, token, { output });
    const c = calls.filter((x) => x.url.startsWith("https://api.anthropic.com/")).at(-1);
    assert.match(c.body.system, /> Narração:/, output);
  }
  await generateDoc(env, token, { output: "word" });
  const c = calls.filter((x) => x.url.startsWith("https://api.anthropic.com/")).at(-1);
  assert.doesNotMatch(c.body.system, /> Narração:/);
});

test("tts: sem chave → 501; só aprovado; narração por slide; cache", async () => {
  const md = "Status: RASCUNHO\n\n# Título\n\n## 1. Contexto\n> Narração: Primeiro slide falado.\n- item\n\n## 2. Riscos\n> Narração: Segundo slide falado.\n| a | b |\n|---|---|\n| 1 | 2 |";
  const off = makeEnv();
  const t0 = await login(off);
  const r0 = await call(off, "POST", "/api/tts", { token: t0, body: { docId: "abcdefabcdef" } });
  assert.equal(r0.status, 501);
  assert.equal(r0.data.code, "tts_off");

  const env = makeEnv({ TTS_API_KEY: "tts-key", TTS_VOICE: "pt-BR-Teste" });
  const token = await login(env);
  const doc = await generateDoc(env, token, { output: "audio" }, [aiText(md)]);
  const notApproved = await call(env, "POST", "/api/tts", { token, body: { docId: doc.id } });
  assert.equal(notApproved.status, 409);
  await call(env, "POST", "/api/docs/" + doc.id + "/approve", { token, body: { confirmSelf: true } });

  const seen = [];
  ttsHandler = (body, url) => {
    assert.ok(url.includes("key=tts-key"));
    assert.equal(body.voice.languageCode, "pt-BR");
    assert.equal(body.voice.name, "pt-BR-Teste");
    assert.equal(body.audioConfig.audioEncoding, "MP3");
    seen.push(body.input.text);
    return { body: { audioContent: Buffer.from("MP3[" + body.input.text.length + "]").toString("base64") } };
  };
  const all = await call(env, "POST", "/api/tts", { token, body: { docId: doc.id } });
  assert.equal(all.status, 200);
  assert.equal(all.headers.get("content-type"), "audio/mpeg");
  assert.equal(seen.length, 1);
  assert.equal(seen[0], "Primeiro slide falado. Segundo slide falado.");
  assert.ok(all.data instanceof Uint8Array && all.data.length > 0);

  const p1 = await call(env, "POST", "/api/tts", { token, body: { docId: doc.id, part: 1 } });
  assert.equal(p1.status, 200);
  assert.equal(seen.at(-1), "Segundo slide falado.");
  assert.equal((await call(env, "POST", "/api/tts", { token, body: { docId: doc.id, part: 5 } })).status, 400);

  // cache: não chama o provedor de novo
  const n = seen.length;
  const again = await call(env, "POST", "/api/tts", { token, body: { docId: doc.id } });
  assert.equal(again.status, 200);
  assert.equal(again.headers.get("x-cache"), "HIT");
  assert.deepEqual(again.data, all.data);
  assert.equal(seen.length, n);
  assert.ok(await env.DB.get("tts:" + doc.id + ":all", { type: "arrayBuffer" }));
  assert.ok(await env.DB.get("tts:" + doc.id + ":1", { type: "arrayBuffer" }));
});

test("tts: sem narração usa texto puro e divide em pedaços ≤ 4.500 bytes, concatenando o MP3", async () => {
  const env = makeEnv({ TTS_API_KEY: "k" });
  const token = await login(env);
  const para = "Esta é uma frase de teste com acentuação, ção e não. ".repeat(250); // ~13 mil caracteres
  const doc = await generateDoc(env, token, {}, [aiText("Status: RASCUNHO — x\n\n# **Título**\n\n" + para + "\n\n- [link](http://x)")]);
  await call(env, "POST", "/api/docs/" + doc.id + "/approve", { token, body: { confirmSelf: true } });
  const seen = [];
  ttsHandler = (body) => { seen.push(body.input.text); return { body: { audioContent: Buffer.from([seen.length]).toString("base64") } }; };
  const r = await call(env, "POST", "/api/tts", { token, body: { docId: doc.id } });
  assert.equal(r.status, 200);
  assert.ok(seen.length >= 3);
  for (const s of seen) assert.ok(Buffer.byteLength(s, "utf8") <= 4500);
  assert.ok(!seen.join(" ").includes("Status"));
  assert.ok(!seen.join(" ").includes("**"));
  assert.ok(seen[0].startsWith("Título."));
  assert.deepEqual([...r.data], seen.map((_, i) => i + 1));
});

test("tts: erro do provedor → 502 sem gravar cache", async () => {
  const env = makeEnv({ TTS_API_KEY: "k" });
  const token = await login(env);
  const doc = await generateDoc(env, token, {});
  await call(env, "POST", "/api/docs/" + doc.id + "/approve", { token, body: { confirmSelf: true } });
  ttsHandler = () => ({ status: 403, body: { error: { message: "API key not valid" } } });
  const r = await call(env, "POST", "/api/tts", { token, body: { docId: doc.id } });
  assert.equal(r.status, 502);
  assert.equal(await env.DB.get("tts:" + doc.id + ":all"), null);
});

test("limite de uso: login por IP (8 falhas → 429) e gerações por usuário", async () => {
  const env = makeEnv();
  for (let i = 0; i < 8; i++) {
    const r = await call(env, "POST", "/api/login", { ip: "1.2.3.4", body: { email: "ana@empresa.com.br", pass: "errada" } });
    assert.equal(r.status, 401);
  }
  const blocked = await call(env, "POST", "/api/login", { ip: "1.2.3.4", body: { email: "ana@empresa.com.br", pass: "senha-da-ana-123" } });
  assert.equal(blocked.status, 429);
  const other = await call(env, "POST", "/api/login", { ip: "5.6.7.8", body: { email: "ana@empresa.com.br", pass: "senha-da-ana-123" } });
  assert.equal(other.status, 200);

  const token = other.data.token;
  for (let i = 0; i < 30; i++) anthropicQueue.push(aiText("Status: RASCUNHO"));
  const ctx = makeCtx();
  for (let i = 0; i < 30; i++) {
    const r = await call(env, "POST", "/api/requests", { token, ctx, body: { agent: "mrp", desc: "pedido " + i } });
    assert.equal(r.status, 200);
  }
  const over = await call(env, "POST", "/api/requests", { token, body: { agent: "mrp", desc: "mais um" } });
  assert.equal(over.status, 429);
  assert.equal(over.data.code, "rate_limited");
});

test("CORS e rota desconhecida", async () => {
  const env = makeEnv({ ALLOW_ORIGIN: "https://site.example" });
  const pre = await worker.fetch(new Request("https://worker.test/api/me/avatar", { method: "OPTIONS" }), env, makeCtx());
  assert.equal(pre.headers.get("access-control-allow-origin"), "https://site.example");
  assert.match(pre.headers.get("access-control-allow-methods"), /PUT/);
  const token = await login(env);
  assert.equal((await call(env, "GET", "/api/nada", { token })).status, 404);
});

// ------------------------------------------------------------------ execução
let pass = 0, fail = 0;
for (const t of tests) {
  anthropicQueue = []; ttsHandler = null;
  try {
    await t.fn();
    pass++; console.log("ok   - " + t.name);
  } catch (e) {
    fail++; console.log("FALHA - " + t.name + "\n       " + (e && e.stack ? e.stack.split("\n").slice(0, 12).join("\n       ") : e));
  }
}
console.log(`\n${pass} passaram, ${fail} falharam (de ${tests.length})`);
if (calls.some((c) => !c.url.startsWith("https://api.anthropic.com/") && !c.url.startsWith("https://texttospeech.googleapis.com/"))) {
  console.log("chamada de rede inesperada"); process.exitCode = 1;
}
if (fail) process.exitCode = 1;
