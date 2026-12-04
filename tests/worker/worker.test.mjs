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
let meteoFail = false;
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
  if (url.startsWith("https://api.open-meteo.com/")) {
    if (meteoFail) return new Response("erro", { status: 500 });
    return new Response(JSON.stringify({ current: { temperature_2m: 24.6, weather_code: 95, is_day: 1 } }), { status: 200, headers: { "content-type": "application/json" } });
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

test("clima de Ipatinga: mapeia o código WMO, arredonda a temperatura e cacheia", async () => {
  const env = makeEnv();
  const token = await login(env);
  meteoFail = false;
  const r = await call(env, "GET", "/api/weather", { token });
  assert.equal(r.status, 200);
  assert.equal(r.data.ok, true);
  assert.equal(r.data.tempC, 25);
  assert.equal(r.data.cond, "tempestade");
  assert.equal(r.data.isDay, true);
  // segunda chamada vem do cache: não bate na rede de novo
  const before = calls.filter((c) => c.url.startsWith("https://api.open-meteo.com/")).length;
  await call(env, "GET", "/api/weather", { token });
  const after = calls.filter((c) => c.url.startsWith("https://api.open-meteo.com/")).length;
  assert.equal(after, before, "usou o cache do KV");
  // falha de rede: ok:false, sem quebrar
  const env2 = makeEnv();
  const t2 = await login(env2);
  meteoFail = true;
  const rf = await call(env2, "GET", "/api/weather", { token: t2 });
  assert.equal(rf.status, 200);
  assert.equal(rf.data.ok, false);
  meteoFail = false;
});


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

test("USERS tolerante a cópia: prefixo USERS=, aspas curvas e espaços", async () => {
  const smart = JSON.stringify(USERS).replace(/"/g, "\u201C").replace(/\u201C([^\u201C]*)\u201C(:|,|\]|\})/g, "\u201C$1\u201D$2");
  for (const v of ["  " + JSON.stringify(USERS) + "\n", "USERS=" + JSON.stringify(USERS), "\uFEFF" + JSON.stringify(USERS)]) {
    const env = makeEnv({ USERS: v });
    const r = await call(env, "POST", "/api/login", { body: { email: "ana@empresa.com.br", pass: "senha-da-ana-123" } });
    assert.equal(r.status, 200, "login ok com USERS=" + JSON.stringify(v.slice(0, 12)));
  }
  const bad = makeEnv({ USERS: "nao é json" });
  const rb = await call(bad, "POST", "/api/login", { body: { email: "ana@empresa.com.br", pass: "x" } });
  assert.equal(rb.status, 500);
  assert.equal(rb.data.code, "users_invalid");
  const empty = makeEnv({ USERS: "   " });
  assert.equal((await call(empty, "POST", "/api/login", { body: { email: "a@b.com", pass: "x" } })).data.code, "users_invalid");
});

test("dono por ADMIN_EMAIL/ADMIN_PASSWORD (sem USERS) e gestão de usuários no portal", async () => {
  const env = { ANTHROPIC_API_KEY: "k", SESSION_SECRET: "segredo-bem-longo-de-teste", DB: new MockKV(),
    ADMIN_EMAIL: "Dono@Empresa.com", ADMIN_PASSWORD: "senha-do-dono-123", ADMIN_NAME: "Raphael" };
  // login do dono
  const bad = await call(env, "POST", "/api/login", { body: { email: "dono@empresa.com", pass: "errada" } });
  assert.equal(bad.status, 401);
  const r = await call(env, "POST", "/api/login", { body: { email: "DONO@empresa.com", pass: "senha-do-dono-123" } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.admin, true);
  const token = r.data.token;
  assert.equal((await call(env, "GET", "/api/me", { token })).data.admin, true);

  // cadastra um usuário comum (senha já em sal+hash, como o navegador manda)
  const u = await makeUser("maria@empresa.com", "Maria", "senha-da-maria-1");
  const add = await call(env, "POST", "/api/admin/users", { token, body: { email: u.e, name: u.n, s: u.s, i: u.i, h: u.h } });
  assert.equal(add.status, 200, JSON.stringify(add.data));
  assert.equal(add.data.user.removable, true);
  // aparece na lista
  const list = await call(env, "GET", "/api/users", { token });
  assert.ok(list.data.users.some((x) => x.email === "maria@empresa.com" && x.role === "user" && x.removable));
  // Maria consegue entrar e NÃO é admin
  const rm = await call(env, "POST", "/api/login", { body: { email: "maria@empresa.com", pass: "senha-da-maria-1" } });
  assert.equal(rm.status, 200);
  assert.equal(rm.data.admin, false);
  // Maria não pode cadastrar nem remover
  const u2 = await makeUser("joao@empresa.com", "João", "senha-do-joao-1");
  assert.equal((await call(env, "POST", "/api/admin/users", { token: rm.data.token, body: { email: u2.e, name: u2.n, s: u2.s, i: u2.i, h: u2.h } })).status, 403);
  // não pode sobrescrever o dono
  const ud = await makeUser("dono@empresa.com", "X", "outra");
  assert.equal((await call(env, "POST", "/api/admin/users", { token, body: { email: ud.e, name: ud.n, s: ud.s, i: ud.i, h: ud.h } })).status, 409);
  // dono não remove a si mesmo
  assert.equal((await call(env, "DELETE", "/api/admin/users/dono@empresa.com", { token })).status, 409);
  // dono remove a Maria
  assert.equal((await call(env, "DELETE", "/api/admin/users/maria@empresa.com", { token })).status, 200);
  assert.equal((await call(env, "POST", "/api/login", { body: { email: "maria@empresa.com", pass: "senha-da-maria-1" } })).status, 401);
});

test("token adulterado ou ausente → 401; /api/me com token válido", async () => {
  const env = makeEnv();
  const token = await login(env);
  const me = await call(env, "GET", "/api/me", { token });
  assert.deepEqual(me.data, { email: "ana@empresa.com.br", name: "Ana", admin: true, avatar: null });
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

// ================================================================== v3 (§12)
const MD1 = "Status: RASCUNHO — pendente de validação e aval do Diretor\n\n# ETC de válvulas\n\nPrazo [a preencher].\n\n## Avaliação crítica\nok";
const lastAi = () => calls.filter((x) => x.url.startsWith("https://api.anthropic.com/")).at(-1);
const aiCount = () => calls.filter((x) => x.url.startsWith("https://api.anthropic.com/")).length;
async function putDocRaw(env, fields) {
  const now = new Date().toISOString();
  const doc = { id: fields.id, title: "Doc", agent: "suprimentos", docType: "rel", kind: "documento", output: "word", desc: "d", md: "x",
    juridico: false, attachments: [], status: "pendente_diretor", version: 1, versions: [], thread: [],
    createdBy: "ana@empresa.com.br", createdByName: "Ana", createdAt: now, updatedAt: now, history: [], ...fields };
  await env.DB.put("doc:" + doc.id, JSON.stringify(doc), { metadata: { id: doc.id, status: doc.status } });
  return doc;
}

test("§12.1 campos de tarefa: padrões, validação, Resumo e GET /api/users", async () => {
  const env = makeEnv();
  const token = await login(env);
  const def = await call(env, "POST", "/api/requests", { token, body: { agent: "mrp", desc: "Plano de materiais" } });
  assert.equal(def.status, 200);
  assert.equal(def.data.doc.priority, "media");
  assert.equal(def.data.doc.dueDate, null);
  assert.equal(def.data.doc.assignee, "ana@empresa.com.br");
  assert.equal(def.data.doc.assigneeName, "Ana");
  assert.equal(def.data.doc.version, 1);
  const r = await call(env, "POST", "/api/requests", { token, body: { agent: "mrp", desc: "x", dueDate: "2026-12-20", priority: "urgente", assignee: "BRUNO@empresa.com.br" } });
  assert.equal(r.status, 200);
  assert.equal(r.data.doc.assignee, "bruno@empresa.com.br");
  assert.equal(r.data.doc.assigneeName, "Bruno");
  for (const bad of [{ dueDate: "2026-02-30" }, { dueDate: "20/12/2026" }, { priority: "maxima" }, { assignee: "ninguem@x.com" }]) {
    const b = await call(env, "POST", "/api/requests", { token, body: { agent: "mrp", desc: "x", ...bad } });
    assert.equal(b.status, 400, JSON.stringify(bad));
  }
  const list = await call(env, "GET", "/api/docs", { token });
  const s = list.data.docs.find((d) => d.id === r.data.doc.id);
  for (const k of ["dueDate", "priority", "assignee", "assigneeName", "version", "projectId", "part"]) assert.ok(k in s, k);
  assert.equal(s.dueDate, "2026-12-20"); assert.equal(s.priority, "urgente"); assert.equal(s.assigneeName, "Bruno");
  assert.equal(s.version, 1); assert.equal(s.projectId, null); assert.equal(s.part, false);
  assert.equal(s.desc, undefined, "Resumo não carrega a descrição");

  const users = await call(env, "GET", "/api/users", { token });
  assert.deepEqual(users.data.users, [{ email: "ana@empresa.com.br", name: "Ana", role: "admin", removable: false }, { email: "bruno@empresa.com.br", name: "Bruno", role: "admin", removable: false }]);
  assert.equal((await call(env, "GET", "/api/users", {})).status, 401);
});

test("§12.1 PATCH /api/docs/:id: altera campos, histórico 'edit', valida e respeita 1024 bytes", async () => {
  const env = makeEnv();
  const token = await login(env);
  const doc = await generateDoc(env, token, {});
  const p = await call(env, "PATCH", "/api/docs/" + doc.id, { token, body: { dueDate: "2027-01-15", priority: "alta", assignee: "bruno@empresa.com.br", title: "Válvulas  da\nlinha 2" } });
  assert.equal(p.status, 200, JSON.stringify(p.data));
  assert.equal(p.data.doc.dueDate, "2027-01-15");
  assert.equal(p.data.doc.priority, "alta");
  assert.equal(p.data.doc.assignee, "bruno@empresa.com.br");
  assert.equal(p.data.doc.title, "Válvulas da linha 2");
  const h = p.data.doc.history.at(-1);
  assert.equal(h.action, "edit"); assert.equal(h.by, "Ana"); assert.match(h.note, /prazo/);
  assert.equal(p.data.doc.status, "pendente_diretor", "PATCH não mexe no status");
  const clear = await call(env, "PATCH", "/api/docs/" + doc.id, { token, body: { dueDate: null, assignee: null } });
  assert.equal(clear.data.doc.dueDate, null);
  assert.equal(clear.data.doc.assignee, null);
  assert.equal(clear.data.doc.priority, "alta", "campo não enviado fica como está");
  for (const bad of [{ priority: null }, { dueDate: "amanhã" }, { assignee: "x@y.z" }, { title: "   " }, {}]) {
    assert.equal((await call(env, "PATCH", "/api/docs/" + doc.id, { token, body: bad })).status, 400, JSON.stringify(bad));
  }
  // título longo com acentos: a metadata do KV continua ≤ 1024 bytes (MockKV verifica) e o Resumo sai cortado
  const long = await call(env, "PATCH", "/api/docs/" + doc.id, { token, body: { title: "ção".repeat(200) } });
  assert.equal(long.status, 200);
  const meta = env.DB.m.get("doc:" + doc.id).metadata;
  assert.ok(new TextEncoder().encode(JSON.stringify(meta)).length <= 1024);
  assert.equal((await call(env, "PATCH", "/api/docs/naoexiste123", { token, body: { priority: "baixa" } })).status, 404);
  const pre = await worker.fetch(new Request("https://worker.test/api/docs/x", { method: "OPTIONS" }), env, makeCtx());
  assert.match(pre.headers.get("access-control-allow-methods"), /PATCH/);
});

test("§12.2 revisão completa: thread, resumo separado, versões e volta ao início do fluxo", async () => {
  const env = makeEnv();
  const ana = await login(env);
  const bruno = await login(env, "bruno@empresa.com.br", "senha-do-bruno-123");
  const doc = await generateDoc(env, ana, { agent: "adv_contratual", docType: "parecer" }, [aiText(MD1)]);
  assert.equal(doc.status, "pendente_juridico");
  assert.equal(doc.version, 1);
  assert.deepEqual(doc.versions.map((v) => v.v), [1]);
  assert.equal(await env.DB.get("ver:" + doc.id + ":1"), MD1);
  const firstSystem = lastAi().body.system;
  // valida no Jurídico; a revisão deve voltar ao início (pendente_juridico)
  await call(env, "POST", "/api/docs/" + doc.id + "/validate", { token: bruno, body: {} });

  assert.equal((await call(env, "POST", "/api/docs/" + doc.id + "/messages", { token: ana, body: { text: "  " } })).status, 400);
  assert.equal((await call(env, "POST", "/api/docs/" + doc.id + "/messages", { token: ana, body: { text: "x".repeat(4001) } })).status, 400);
  const msg = await call(env, "POST", "/api/docs/" + doc.id + "/messages", { token: ana, body: { text: "Inclua a cláusula de multa por atraso." } });
  assert.equal(msg.status, 200);
  assert.equal(msg.data.doc.status, "revisando");
  assert.equal(msg.data.doc.pendingRevision, true);
  assert.deepEqual(msg.data.doc.thread.map((t) => [t.role, t.by, t.byName]), [["user", "ana@empresa.com.br", "Ana"]]);
  // não aceita segunda mensagem enquanto revisa
  assert.equal((await call(env, "POST", "/api/docs/" + doc.id + "/messages", { token: ana, body: { text: "mais" } })).status, 409);
  const list = await call(env, "GET", "/api/docs?status=revisando", { token: ana });
  assert.equal(list.data.docs.length, 1);

  const MD2 = "Status: RASCUNHO — pendente de validação e aval do Diretor\n\n# Parecer\n\nCláusula de multa [a preencher].\n\n## Avaliação crítica\nok";
  anthropicQueue.push(aiText(MD2 + "\n\n===RESUMO===\n- Incluí a cláusula de multa por atraso.\n- Ajustei a conclusão."));
  const run = await call(env, "POST", "/api/docs/" + doc.id + "/run", { token: ana });
  assert.equal(run.status, 200);
  const c = lastAi().body;
  assert.equal(c.system, firstSystem, "mesmo system do especialista");
  assert.deepEqual(c.messages.map((m) => m.role), ["user", "assistant", "user"]);
  assert.match(c.messages[0].content.at(-1).text, /<solicitacao>/);
  assert.equal(c.messages[1].content, MD1);
  assert.match(c.messages[2].content, /cláusula de multa por atraso/);
  assert.match(c.messages[2].content, /===RESUMO===/);
  assert.match(c.messages[2].content, /COMPLETO/);
  assert.equal(c.thinking, undefined); assert.equal(c.temperature, undefined);

  const d = run.data.doc;
  assert.equal(d.status, "pendente_juridico", "volta ao início do fluxo");
  assert.equal(d.pendingRevision, false);
  assert.equal(d.md, MD2);
  assert.doesNotMatch(d.md, /RESUMO/);
  assert.equal(d.version, 2);
  assert.deepEqual(d.versions.map((v) => v.v), [1, 2]);
  assert.equal(d.versions[1].by, "Ana");
  const agentMsg = d.thread.at(-1);
  assert.equal(agentMsg.role, "agent"); assert.equal(agentMsg.version, 2);
  assert.match(agentMsg.text, /Incluí a cláusula/); assert.match(agentMsg.text, /Ajustei a conclusão/);
  assert.equal(d.history.at(-1).action, "revise");

  const v1 = await call(env, "GET", "/api/docs/" + doc.id + "/versions/1", { token: ana });
  assert.deepEqual(v1.data, { v: 1, md: MD1 });
  const v2 = await call(env, "GET", "/api/docs/" + doc.id + "/versions/2", { token: ana });
  assert.deepEqual(v2.data, { v: 2, md: MD2 });
  assert.equal((await call(env, "GET", "/api/docs/" + doc.id + "/versions/3", { token: ana })).status, 404);
  assert.equal((await call(env, "GET", "/api/docs/" + doc.id + "/versions/0", { token: ana })).status, 404);
  const s = (await call(env, "GET", "/api/docs", { token: ana })).data.docs.find((x) => x.id === doc.id);
  assert.equal(s.version, 2);

  // resposta sem a linha ===RESUMO===: documento inteiro vira a versão e o resumo é genérico
  await call(env, "POST", "/api/docs/" + doc.id + "/messages", { token: ana, body: { text: "Encurte." } });
  anthropicQueue.push(aiText("Status: RASCUNHO\n# Curto"));
  const r3 = await call(env, "POST", "/api/docs/" + doc.id + "/run", { token: ana });
  assert.equal(r3.data.doc.version, 3);
  assert.equal(r3.data.doc.md, "Status: RASCUNHO\n# Curto");
  assert.ok(r3.data.doc.thread.at(-1).text.length > 0);
});

test("§12.2 mensagens: status permitidos e documento coordenador volta a pendente_diretor", async () => {
  const env = makeEnv();
  const token = await login(env);
  const r = await call(env, "POST", "/api/requests", { token, body: { agent: "mrp", desc: "x" } });
  assert.equal((await call(env, "POST", "/api/docs/" + r.data.doc.id + "/messages", { token, body: { text: "oi" } })).data.code, "bad_status");
  const doc = await generateDoc(env, token, {});
  await call(env, "POST", "/api/docs/" + doc.id + "/return", { token, body: { note: "Faltou escopo" } });
  const m = await call(env, "POST", "/api/docs/" + doc.id + "/messages", { token, body: { text: "Inclua o escopo." } });
  assert.equal(m.status, 200);
  anthropicQueue.push(aiText("Status: RASCUNHO\n# Com escopo\n===RESUMO===\n- Escopo incluído"));
  const run = await call(env, "POST", "/api/docs/" + doc.id + "/run", { token });
  assert.equal(run.data.doc.status, "pendente_diretor", "devolvido revisado volta ao fluxo");
});

test("§12.2 revisar um aprovado reabre o fluxo, tira da biblioteca e reindexa no novo aval", async () => {
  const env = makeEnv({ TTS_API_KEY: "k" });
  const ana = await login(env);
  const bruno = await login(env, "bruno@empresa.com.br", "senha-do-bruno-123");
  const doc = await generateDoc(env, ana, {}, [aiText(MD1)]);
  await call(env, "POST", "/api/docs/" + doc.id + "/approve", { token: bruno, body: {} });
  assert.ok(await env.DB.get("lib:" + doc.id));
  await env.DB.put("tts:" + doc.id + ":all", "mp3");
  const m = await call(env, "POST", "/api/docs/" + doc.id + "/messages", { token: bruno, body: { text: "Troque válvulas por registros." } });
  assert.equal(m.status, 200);
  assert.equal(m.data.doc.status, "revisando");
  assert.equal(m.data.doc.approvedBy, undefined);
  assert.ok(m.data.doc.history.some((h) => h.action === "reopen"));
  assert.equal(await env.DB.get("lib:" + doc.id), null);
  assert.equal((await call(env, "GET", "/api/library", { token: ana })).data.items.length, 0);
  anthropicQueue.push(aiText("Status: RASCUNHO\n# Registros de gaveta\n===RESUMO===\n- Troquei válvulas por registros."));
  const run = await call(env, "POST", "/api/docs/" + doc.id + "/run", { token: ana });
  assert.equal(run.data.doc.status, "pendente_diretor");
  assert.equal(run.data.doc.versions.at(-1).by, "Bruno");
  assert.equal(await env.DB.get("tts:" + doc.id + ":all"), null, "cache de voz da versão antiga é descartado");
  await call(env, "POST", "/api/docs/" + doc.id + "/approve", { token: bruno, body: {} });
  const lib = await call(env, "GET", "/api/library?q=gaveta", { token: ana });
  assert.equal(lib.data.items.length, 1);
  assert.match(lib.data.items[0].snippet, /gaveta/);
});

test("§12.2 erro na revisão preserva o md, avisa no thread e o retry refaz a revisão", async () => {
  const env = makeEnv();
  const token = await login(env);
  const doc = await generateDoc(env, token, {}, [aiText(MD1)]);
  await call(env, "POST", "/api/docs/" + doc.id + "/messages", { token, body: { text: "Detalhe o prazo." } });
  anthropicQueue.push({ status: 529, body: { error: { message: "Overloaded" } } });
  const run = await call(env, "POST", "/api/docs/" + doc.id + "/run", { token });
  const d = run.data.doc;
  assert.equal(d.status, "erro");
  assert.match(d.error, /Overloaded/);
  assert.equal(d.md, MD1, "md anterior preservado");
  assert.equal(d.version, 1);
  assert.equal(d.thread.at(-1).role, "agent");
  assert.match(d.thread.at(-1).text, /Overloaded/);
  const rt = await call(env, "POST", "/api/docs/" + doc.id + "/retry", { token });
  assert.equal(rt.status, 200);
  assert.equal(rt.data.doc.status, "revisando");
  anthropicQueue.push(aiText("Status: RASCUNHO\n# Prazo detalhado\n===RESUMO===\n- Prazo detalhado"));
  const ok = await call(env, "POST", "/api/docs/" + doc.id + "/run", { token });
  assert.equal(ok.data.doc.status, "pendente_diretor");
  assert.equal(ok.data.doc.version, 2);
  assert.equal(lastAi().body.messages[2].content.includes("Detalhe o prazo."), true);
  // revisão parada além do limite vira erro sem perder o md
  await call(env, "POST", "/api/docs/" + doc.id + "/messages", { token, body: { text: "Outra coisa." } });
  const raw = JSON.parse(await env.DB.get("doc:" + doc.id));
  raw.updatedAt = new Date(Date.now() - 30 * 60e3).toISOString();
  await env.DB.put("doc:" + doc.id, JSON.stringify(raw), { metadata: {} });
  const g = await call(env, "GET", "/api/docs/" + doc.id, { token });
  assert.equal(g.data.doc.status, "erro");
  assert.match(g.data.doc.md, /Prazo detalhado/);
  assert.equal(g.data.doc.pendingRevision, true);
});

test("§12.2 travas do run: revisão em andamento → 202; run fora de gerando/revisando não chama a IA", async () => {
  const env = makeEnv();
  const token = await login(env);
  const doc = await generateDoc(env, token, {}, [aiText(MD1)]);
  const n = aiCount();
  const idle = await call(env, "POST", "/api/docs/" + doc.id + "/run", { token });
  assert.equal(idle.status, 200);
  assert.equal(idle.data.doc.status, "pendente_diretor");
  assert.equal(aiCount(), n, "documento pendente não gera de novo");
  await call(env, "POST", "/api/docs/" + doc.id + "/messages", { token, body: { text: "Ajuste." } });
  let open;
  const gate = new Promise((res) => (open = res));
  anthropicQueue.push(async () => { await gate; return aiText("Status: RASCUNHO\n# v2\n===RESUMO===\n- ok"); });
  const running = call(env, "POST", "/api/docs/" + doc.id + "/run", { token });
  await new Promise((res) => setTimeout(res, 20));
  const dup = await call(env, "POST", "/api/docs/" + doc.id + "/run", { token });
  assert.equal(dup.status, 202);
  assert.equal(dup.data.running, true);
  open();
  const done = await running;
  assert.equal(done.data.doc.version, 2);
  assert.equal(await env.DB.get("run:" + doc.id), null, "trava liberada");
  assert.equal(anthropicQueue.length, 0);
});

test("§12.2 limite de uso: revisões contam junto com as gerações", async () => {
  const env = makeEnv();
  const token = await login(env);
  const doc = await generateDoc(env, token, {});
  await env.DB.put("rl:gen:ana@empresa.com.br", JSON.stringify({ c: 30, r: Math.floor(Date.now() / 1000) + 3600 }));
  const m = await call(env, "POST", "/api/docs/" + doc.id + "/messages", { token, body: { text: "Ajuste." } });
  assert.equal(m.status, 429);
  assert.equal(m.data.code, "rate_limited");
  const g = await call(env, "GET", "/api/docs/" + doc.id, { token });
  assert.equal(g.data.doc.status, "pendente_diretor");
});

test("§12.3 projeto com 3 partes → concluido → consolidate idempotente → consolidado em pendente", async () => {
  const env = makeEnv();
  const ana = await login(env);
  const base = { title: "Fornecimento de válvulas", desc: "Contratar fornecimento de válvulas", docType: "rel", output: "word" };
  for (const agents of [["suprimentos"], ["suprimentos", "diretor"], ["suprimentos", "suprimentos"], ["mrp", "dados", "custos", "solda", "editor", "estoque"], ["suprimentos", "xyz"]]) {
    const b = await call(env, "POST", "/api/projects", { token: ana, body: { ...base, agents } });
    assert.equal(b.status, 400, JSON.stringify(agents));
    assert.equal(b.data.code, "bad_agents");
  }
  assert.equal((await call(env, "POST", "/api/projects", { token: ana, body: { ...base, desc: " ", agents: ["mrp", "dados"] } })).status, 400);
  const csv = Buffer.from("item;qtd\nválvula esfera;12").toString("base64");
  const r = await call(env, "POST", "/api/projects", { token: ana, body: { ...base, agents: ["suprimentos", "adv_contratual", "custos"], priority: "alta", dueDate: "2027-02-01", assignee: "bruno@empresa.com.br", attachments: [{ name: "lista.csv", mediaType: "text/csv", data: csv }] } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const { project, parts } = r.data;
  assert.equal(project.consolidator, "coord_juridico", "há advogado → Coordenador Jurídico consolida");
  assert.equal(project.consolidatedId, null);
  assert.equal(parts.length, 3);
  assert.deepEqual(parts.map((p) => p.agent), ["suprimentos", "adv_contratual", "custos"]);
  for (const p of parts) {
    assert.equal(p.part, true); assert.equal(p.projectId, project.id); assert.equal(p.status, "gerando");
    assert.equal(p.priority, "alta"); assert.equal(p.assignee, "bruno@empresa.com.br");
  }
  assert.deepEqual(project.partIds, parts.map((p) => p.id));
  const notYet = await call(env, "POST", "/api/projects/" + project.id + "/consolidate", { token: ana });
  assert.equal(notYet.status, 409);
  assert.equal(notYet.data.code, "parts_pending");

  const partMd = { suprimentos: "Status: RASCUNHO\n# Parte Suprimentos\nLead time [a preencher].", adv_contratual: "Status: RASCUNHO\n# Parte Jurídica\nMulta contratual.", custos: "Status: RASCUNHO\n# Parte Custos\nBDI [a preencher]." };
  for (const p of parts) {
    anthropicQueue.push(aiText(partMd[p.agent]));
    const run = await call(env, "POST", "/api/docs/" + p.id + "/run", { token: ana });
    assert.equal(run.data.doc.status, "concluido", "parte não passa por aval");
    const c = lastAi().body;
    const last = c.messages[0].content.at(-1).text;
    assert.match(last, /outra etapa vai consolidar/);
    assert.ok(c.messages[0].content.some((b) => b.type === "text" && /válvula esfera;12/.test(b.text)), "anexo do projeto repassado à parte");
  }
  // parte não entra no fluxo de aval nem recebe ajustes
  assert.equal((await call(env, "POST", "/api/docs/" + parts[0].id + "/approve", { token: ana, body: { confirmSelf: true } })).status, 409);
  assert.equal((await call(env, "POST", "/api/docs/" + parts[0].id + "/messages", { token: ana, body: { text: "x" } })).status, 409);

  const view = await call(env, "GET", "/api/projects/" + project.id, { token: ana });
  assert.equal(view.status, 200);
  assert.deepEqual(view.data.parts.map((p) => p.status), ["concluido", "concluido", "concluido"]);
  assert.equal(view.data.parts[0].part, true);
  assert.equal(view.data.consolidated, null);

  const c1 = await call(env, "POST", "/api/projects/" + project.id + "/consolidate", { token: ana });
  assert.equal(c1.status, 200);
  const cons = c1.data.doc;
  assert.equal(cons.agent, "coord_juridico");
  assert.equal(cons.status, "gerando");
  assert.equal(cons.projectId, project.id);
  assert.equal(cons.part, undefined);
  assert.equal(c1.data.project.consolidatedId, cons.id);
  const c2 = await call(env, "POST", "/api/projects/" + project.id + "/consolidate", { token: ana });
  assert.equal(c2.status, 200);
  assert.equal(c2.data.doc.id, cons.id, "idempotente");

  anthropicQueue.push(aiText("Status: RASCUNHO — pendente de validação e aval do Diretor\n# Consolidado\nContribuição: Suprimentos"));
  const run = await call(env, "POST", "/api/docs/" + cons.id + "/run", { token: ana });
  assert.equal(run.data.doc.status, "pendente_diretor", "consolidado do Coordenador vai ao Diretor");
  const content = lastAi().body.messages[0].content;
  const all = content.map((b) => b.text || "").join("\n");
  for (const md of Object.values(partMd)) assert.ok(all.includes(md), "todas as partes no prompt");
  for (const name of ["Suprimentos", "Adv. Contratual", "Custos"]) assert.ok(all.includes('especialista="' + name + '"'), name);
  assert.match(all, /CONSOLIDAÇÃO/);
  assert.match(all, /sem contradições/);
  assert.match(lastAi().body.system, /Coordenador Jurídico/);

  const view2 = await call(env, "GET", "/api/projects/" + project.id, { token: ana });
  assert.equal(view2.data.consolidated.id, cons.id);
  assert.equal(view2.data.consolidated.status, "pendente_diretor");
  const plist = await call(env, "GET", "/api/projects", { token: ana });
  assert.equal(plist.data.projects.length, 1);
  assert.equal(plist.data.projects[0].id, project.id);
  assert.equal(plist.data.cursor, null);
  // consolidado segue o fluxo normal
  const bruno = await login(env, "bruno@empresa.com.br", "senha-do-bruno-123");
  assert.equal((await call(env, "POST", "/api/docs/" + cons.id + "/approve", { token: bruno, body: {} })).data.doc.status, "aprovado");
  // partes aprovadas? não: a biblioteca só traz o consolidado
  const lib = await call(env, "GET", "/api/library", { token: ana });
  assert.deepEqual(lib.data.items.map((i) => i.id), [cons.id]);
  assert.equal((await call(env, "GET", "/api/projects/naoexiste123", { token: ana })).status, 404);
});

test("§12.3 consolidador sem Jurídico = primeiro especialista; limite de uso conta cada parte", async () => {
  const env = makeEnv();
  const token = await login(env);
  const r = await call(env, "POST", "/api/projects", { token, body: { title: "Plano", desc: "Plano de paradas", agents: ["planejamento", "mrp"] } });
  assert.equal(r.data.project.consolidator, "planejamento");
  assert.equal(r.data.project.priority, "media");
  assert.equal(r.data.project.assignee, "ana@empresa.com.br");
  await env.DB.put("rl:gen:ana@empresa.com.br", JSON.stringify({ c: 27, r: Math.floor(Date.now() / 1000) + 3600 }));
  const over = await call(env, "POST", "/api/projects", { token, body: { desc: "x", agents: ["planejamento", "mrp", "dados", "custos"] } });
  assert.equal(over.status, 429);
  const st = JSON.parse(await env.DB.get("rl:gen:ana@empresa.com.br"));
  assert.equal(st.c, 27, "tudo ou nada");
  const fits = await call(env, "POST", "/api/projects", { token, body: { desc: "x", agents: ["planejamento", "mrp", "dados"] } });
  assert.equal(fits.status, 200);
});

test("§12.4 biblioteca: busca sem acento/maiúscula, filtros, snippet e só aprovados", async () => {
  const env = makeEnv();
  const ana = await login(env);
  const bruno = await login(env, "bruno@empresa.com.br", "senha-do-bruno-123");
  const filler = "Texto de contexto sem relação. ".repeat(20);
  const d1 = await generateDoc(env, ana, { agent: "suprimentos", docType: "etc", desc: "Especificação de VÁLVULAS" }, [aiText("Status: RASCUNHO\n# ETC\n" + filler + "A Manutenção preventiva da válvula gaveta é anual. " + filler)]);
  const d2 = await generateDoc(env, ana, { agent: "adv_contratual", docType: "parecer", desc: "Parecer sobre multa" }, [aiText("Status: RASCUNHO\n# Parecer\nMulta por atraso na manutenção.")]);
  const d3 = await generateDoc(env, ana, { agent: "custos", docType: "fin", desc: "Custo de manutenção" }, [aiText("Status: RASCUNHO\n# Custos\nOrçamento.")]);
  await call(env, "POST", "/api/docs/" + d1.id + "/approve", { token: bruno, body: {} });
  await call(env, "POST", "/api/docs/" + d2.id + "/validate", { token: bruno, body: {} });
  await call(env, "POST", "/api/docs/" + d2.id + "/approve", { token: bruno, body: {} });
  // d3 fica pendente: não aparece

  const all = await call(env, "GET", "/api/library", { token: ana });
  assert.equal(all.status, 200);
  assert.deepEqual(all.data.items.map((i) => i.id).sort(), [d1.id, d2.id].sort());
  const it = all.data.items.find((i) => i.id === d1.id);
  for (const k of ["id", "title", "agent", "sector", "docType", "approvedAt", "approvedByName", "snippet"]) assert.ok(k in it, k);
  assert.equal(it.sector, "suprimentos");
  assert.equal(it.approvedByName, "Bruno");

  const q1 = await call(env, "GET", "/api/library?q=" + encodeURIComponent("MANUTENCAO preventiva"), { token: ana });
  assert.deepEqual(q1.data.items.map((i) => i.id), [d1.id]);
  const sn = q1.data.items[0].snippet;
  assert.match(sn, /Manutenção preventiva/, "trecho com o texto original (acentos)");
  assert.ok(sn.length <= 202, "snippet ~200 caracteres: " + sn.length);
  assert.ok(sn.startsWith("…") && sn.endsWith("…"), "trecho do meio do texto");

  const q2 = await call(env, "GET", "/api/library?q=" + encodeURIComponent("manutenção"), { token: ana });
  assert.deepEqual(q2.data.items.map((i) => i.id).sort(), [d1.id, d2.id].sort());
  const q3 = await call(env, "GET", "/api/library?q=valvulas", { token: ana }); // título/descrição em maiúsculas com acento
  assert.deepEqual(q3.data.items.map((i) => i.id), [d1.id]);
  assert.equal((await call(env, "GET", "/api/library?q=orcamento", { token: ana })).data.items.length, 0, "pendente não entra");
  assert.equal((await call(env, "GET", "/api/library?q=inexistente", { token: ana })).data.items.length, 0);

  const fs = await call(env, "GET", "/api/library?sector=juridico", { token: ana });
  assert.deepEqual(fs.data.items.map((i) => i.id), [d2.id]);
  const ft = await call(env, "GET", "/api/library?docType=etc", { token: ana });
  assert.deepEqual(ft.data.items.map((i) => i.id), [d1.id]);
  assert.equal((await call(env, "GET", "/api/library?docType=etc&sector=juridico", { token: ana })).data.items.length, 0);
  const idx = JSON.parse(await env.DB.get("lib:" + d1.id));
  assert.equal(idx.n, idx.n.toLowerCase());
  assert.doesNotMatch(idx.n, /[áéíóúãõç]/, "índice normalizado sem acentos");
});

test("§12.4 biblioteca: paginação sem repetir nem pular", async () => {
  const env = makeEnv();
  const bruno = await login(env, "bruno@empresa.com.br", "senha-do-bruno-123");
  const base = Date.now();
  for (let i = 0; i < 45; i++) {
    const id = (9999999999999 - (base + i * 1000)).toString(36).padStart(9, "0") + String(i).padStart(5, "0");
    await putDocRaw(env, { id, title: "Relatório " + i, desc: i % 2 ? "pedido ímpar" : "pedido par", md: "Conteúdo " + i });
    const r = await call(env, "POST", "/api/docs/" + id + "/approve", { token: bruno, body: {} });
    assert.equal(r.status, 200);
  }
  const seen = [];
  let cur = null, pages = 0;
  do {
    const p = await call(env, "GET", "/api/library" + (cur ? "?cursor=" + encodeURIComponent(cur) : ""), { token: bruno });
    assert.ok(p.data.items.length <= 20);
    seen.push(...p.data.items.map((x) => x.id));
    cur = p.data.cursor; pages++;
  } while (cur);
  assert.equal(pages, 3);
  assert.equal(seen.length, 45);
  assert.equal(new Set(seen).size, 45);
  // com busca: só os ímpares, paginados
  const odd = [];
  cur = null;
  do {
    const p = await call(env, "GET", "/api/library?q=IMPAR" + (cur ? "&cursor=" + encodeURIComponent(cur) : ""), { token: bruno });
    odd.push(...p.data.items.map((x) => x.title));
    cur = p.data.cursor;
  } while (cur);
  assert.equal(odd.length, 22);
  assert.ok(odd.every((t) => Number(t.split(" ")[1]) % 2 === 1));
  assert.equal(odd[0], "Relatório 43", "mais novo primeiro");
});

test("§12.4 templateId: modelo aprovado entra no prompt; inexistente ou não aprovado → 400", async () => {
  const env = makeEnv();
  const ana = await login(env);
  const bruno = await login(env, "bruno@empresa.com.br", "senha-do-bruno-123");
  const TPL = "Status: RASCUNHO\n# ETC modelo\n## 1. Objeto\nBombas centrífugas.";
  const tpl = await generateDoc(env, ana, {}, [aiText(TPL)]);
  const pend = await call(env, "POST", "/api/requests", { token: ana, body: { agent: "suprimentos", desc: "x", templateId: tpl.id } });
  assert.equal(pend.status, 400, "modelo ainda não aprovado");
  assert.equal(pend.data.code, "bad_template");
  for (const bad of ["naoexiste123", "../x", 123]) {
    const r = await call(env, "POST", "/api/requests", { token: ana, body: { agent: "suprimentos", desc: "x", templateId: bad } });
    assert.equal(r.status, 400, String(bad));
    assert.equal(r.data.code, "bad_template");
  }
  await call(env, "POST", "/api/docs/" + tpl.id + "/approve", { token: bruno, body: {} });
  const doc = await generateDoc(env, ana, { desc: "ETC de motores", templateId: tpl.id });
  assert.equal(doc.status, "pendente_diretor");
  assert.equal(doc.templateId, tpl.id);
  assert.equal(doc.templateTitle, tpl.title);
  const all = lastAi().body.messages[0].content.map((b) => b.text || "").join("\n");
  assert.ok(all.includes("<modelo>\n" + TPL + "\n</modelo>"));
  assert.match(all, /use a estrutura e o nível de detalhe deste documento aprovado como referência; não copie dados que não se apliquem ao novo pedido/i);
  assert.match(lastAi().body.messages[0].content.at(-1).text, /ETC de motores/);
  // sem templateId o prompt não traz modelo
  await generateDoc(env, ana, { desc: "sem modelo" });
  assert.ok(!lastAi().body.messages[0].content.some((b) => /<modelo>/.test(b.text || "")));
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
if (calls.some((c) => !c.url.startsWith("https://api.anthropic.com/") && !c.url.startsWith("https://texttospeech.googleapis.com/") && !c.url.startsWith("https://api.open-meteo.com/"))) {
  console.log("chamada de rede inesperada"); process.exitCode = 1;
}
if (fail) process.exitCode = 1;
