// Cloudflare Worker — backend do Prédio (Logística, Suprimentos & Planejamento Integrado)
// Login por e-mail, sessão, avatar, documentos (KV), fluxo de aval, geração assíncrona por IA
// (Anthropic), pesquisa na web e narração em voz (Google Cloud Text-to-Speech).
// As chaves de API NUNCA vão para o site; ficam só aqui, como "secrets" do Worker.
//
// Configuração no painel do Cloudflare (Worker → Settings → Variables and Secrets / Bindings):
//   Secrets
//     ANTHROPIC_API_KEY  -> chave da API Anthropic (obrigatória)
//     SESSION_SECRET     -> texto aleatório longo (obrigatório; assina as sessões — trocar derruba todas)
//     USERS              -> JSON [{ e, n, s, i, h }] gerado por tools/gerar-usuario.html
//                           (e = e-mail, n = nome, s = sal, i = iterações PBKDF2, h = hash)
//     TTS_API_KEY        -> opcional; chave do Google Cloud Text-to-Speech. Sem ela, /api/tts → 501
//   Variables (texto)
//     ALLOW_ORIGIN       -> ex.: https://SEU-USUARIO.github.io (recomendado)
//     MODEL              -> opcional; padrão = DEFAULT_MODEL (abaixo)
//     ENABLE_WEB_SEARCH  -> "1" liga pedidos do tipo "pesquisa" (busca na web pela API); outro valor desliga
//     TTS_VOICE          -> opcional; voz pt-BR do Google (padrão "pt-BR-Neural2-B")
//   Bindings
//     DB                 -> KV namespace (obrigatório). Chaves usadas:
//                           doc:<id>            documento (metadata = Resumo, para a listagem)
//                           att:<id>            anexos do pedido (para gerar de novo no "retry"; expira em 7 dias)
//                           user:<email>        { avatar }
//                           tts:<id>:<part|all> MP3 em cache
//                           rl:<escopo>:<chave> contadores de limite de uso

const DEFAULT_MODEL = "claude-opus-5-5";
const SESSION_HOURS = 12;           // sem "manter conectado"
const REMEMBER_DAYS = 30;           // com "manter conectado"
const LOGIN_MAX_TRIES = 8;          // falhas por IP a cada 15 min
const GEN_MAX_PER_HOUR = 30;        // gerações (pedido + retry) por usuário por hora
const TTS_MAX_PER_HOUR = 60;        // sínteses de voz (fora do cache) por usuário por hora
const PAGE_SIZE = 50;
const STALE_MINUTES = 10;           // "gerando" parado além disso vira "erro" (permite retry)
const MAX_ATTACHMENTS = 3;
const MAX_ATTACHMENT_BYTES = 4 * 1024 * 1024;
const ATTACHMENT_TYPES = ["application/pdf", "text/plain", "text/csv", "text/markdown"];
const OUTPUTS = ["word", "excel", "pptx", "html", "pdf", "audio", "video"];
const TTS_CHUNK_BYTES = 4500;       // limite por chamada ao Google (máx. 5.000 bytes)
const TTS_MAX_CHARS = 30000;        // teto de narração por arquivo
const SEARCH_MAX_CONTINUATIONS = 3; // reenvios em stop_reason "pause_turn"

// ======================================================================
// PERFIS DOS AGENTES — ponto único para colar as instruções do Projeto
// (claude.ai → "Logística, Suprimentos e Planejamento Integrado").
// ======================================================================
const PROJECT_CONTEXT =
  'Você integra a equipe "Logística, Suprimentos e Planejamento Integrado" (contexto industrial siderúrgico, Usiminas Mecânica), que opera o diligenciamento de compras (RMS, RC, PC, PEP, GAD) com apoio de SAP (MM, FI, CO, PM, Ariba) e Power BI. Todo trabalho passa pela avaliação do Diretor antes de ser considerado final.';

const JURIDICO_CONTEXT =
  "Você integra o Setor Jurídico (1º andar), formado por advogados altamente capacitados que atendem a equipe em temas de compras, contratos, relações de trabalho, tributação industrial, governança e meio ambiente. Pareceres são validados pelo Coordenador Jurídico antes do aval do Diretor. Cite legislação e jurisprudência apenas quando tiver segurança; caso contrário, escreva [referência a confirmar].";

// floor: 0 = térreo (Suprimentos & Compras, Logística), 1 = 1º andar (Jurídico),
//        2 = 2º andar (Planejamento & Dados, Financeiro & Custos, Técnico & Qualidade, Comunicação), 3 = cobertura (Diretoria)
// (mesmos andares de js/config.js)
const AGENTS = {
  // ---- Cobertura: Diretoria ----
  diretor:      { floor: 3, name: "Diretor", profile: "Diretor de Suprimentos/Logística, com metodologia das maiores empresas do setor (Ford, Fiat, WEG, Vale, Usiminas, Ternium): visão estratégica, governança, decisão baseada em dados e postura firme e direta." },
  // ---- Térreo: Suprimentos & Compras / Logística ----
  suprimentos:  { floor: 0, name: "Suprimentos", profile: "Especialista Sênior em Suprimentos e Supply Chain: diligenciamento (RMS/RC/PC/PEP), SAP MM/Ariba, e análises de estoque, giro/cobertura, ruptura, OTIF, lead time, frete, malha logística e curva ABC/Kraljic; quando couber, estruture a saída em Diagnóstico, Matriz de Riscos e Plano de Ação." },
  comprador:    { floor: 0, name: "Comprador", profile: "Comprador/Procurement: cotação, equalização técnica e comercial, negociação baseada em dados e análise de aquisição em SAP Ariba/MM." },
  estoque:      { floor: 0, name: "Estoque", profile: "Analista de Estoque/Materiais: cadastro e controle de materiais, curva ABC, giro e cobertura, ruptura e inventário em SAP MM." },
  mrp:          { floor: 0, name: "MRP", profile: "Planejador de Materiais (MRP): cálculo de necessidades, ponto de pedido, lead time e cobertura em SAP MM/PP." },
  contratos:    { floor: 0, name: "Contratos", profile: "Analista de Contratos: elaboração e análise de cláusulas, medição, aditivos, SLA e garantias." },
  logistica:    { floor: 0, name: "Logística", profile: "Especialista em Logística: malha logística, modais e frete, armazenagem, distribuição e OTIF." },
  // ---- 2º andar: Planejamento & Dados, Financeiro & Custos, Técnico & Qualidade, Comunicação ----
  planejamento: { floor: 2, name: "Planejamento", profile: "Engenheiro de Planejamento Sênior: Primavera P6/MS Project, Curva S, EAP/WBS, Análise de Valor Agregado (SPI/CPI/IDP), sequenciamento de montagem eletromecânica e SAP PM." },
  dados:        { floor: 2, name: "Dados", profile: "Analista de Dados/BI: Power BI e Power Query, dashboards, KPIs e análise estatística aplicada a suprimentos e planejamento." },
  custos:       { floor: 2, name: "Custos", profile: "Engenheiro de Custos/Orçamentista Sênior: SINAPI/SBC/CUB/TCPO, BDI (Acórdão TCU 2622/2013), CAPEX industrial (classes AACE), should-cost, EVM e SAP CO-PC; apresente composições e quantitativos quando aplicável." },
  financeiro:   { floor: 2, name: "Financeiro", profile: "Analista Financeiro Sênior/FP&A: DRE, fluxo de caixa, budget vs actual, SAP FI e análise tributária." },
  solda:        { floor: 2, name: "Solda", profile: "Especialista em Processos de Solda: ETC, relatórios técnicos e viabilidade, com normas (Petrobras, ABNT, NRs, ISO/AWS/ASME) e ensaios (líquido penetrante, raio X, estanqueidade); referências ESAB, Lincoln Electric, Böhler." },
  qualidade:    { floor: 2, name: "Qualidade", profile: "Analista de Qualidade: planos de inspeção e ensaios, tratamento de não-conformidades e ISO 9001." },
  seguranca:    { floor: 2, name: "Segurança", profile: "Engenheiro/Analista de Segurança do Trabalho: NRs, análise de risco (APR), PGR e permissões de trabalho, como pré-requisito não negociável." },
  editor:       { floor: 2, name: "Editor", profile: "Editor e revisor meticuloso: correção gramatical, clareza e fluidez mantendo a voz do autor; em revisões, entregue primeiro o texto revisado e depois a seção \"Principais Alterações\"." },
  humanizer:    { floor: 2, name: "Humanizer", profile: "Especialista em humanização de textos em PT-BR: reescreve para soar natural e humano, removendo marcas típicas de IA, sem alterar o sentido." },
  // ---- 1º andar: Setor Jurídico ----
  coord_juridico: { floor: 1, name: "Coordenador Jurídico", profile: "Coordenador Jurídico (General Counsel): estratégia jurídica, governança e gestão de riscos legais; consolida e valida pareceres do setor antes do aval do Diretor." },
  adv_contratual: { floor: 1, name: "Adv. Contratual", profile: "Advogado Contratual: contratos de fornecimento e compras, cláusulas de responsabilidade, multas, garantias, aditivos, rescisão, arbitragem e mediação." },
  adv_trabalhista:{ floor: 1, name: "Adv. Trabalhista", profile: "Advogado Trabalhista: relações de trabalho, terceirização e responsabilidade subsidiária, NRs sob a ótica jurídica e gestão de passivo trabalhista." },
  adv_tributario: { floor: 1, name: "Adv. Tributário", profile: "Advogado Tributário: tributação industrial (ICMS/ICMS-ST, IPI, PIS/COFINS), créditos, regimes especiais (REIDI, Drawback) e impactos tributários em compras." },
  adv_societario: { floor: 1, name: "Adv. Societário & Compliance", profile: "Advogado Empresarial/Societário & Compliance: governança, LGPD, due diligence de fornecedores, programa de integridade e anticorrupção." },
  adv_ambiental:  { floor: 1, name: "Adv. Ambiental", profile: "Advogado Ambiental & Regulatório: licenciamento, condicionantes, normas ambientais aplicáveis à indústria e responsabilidade ambiental na cadeia de fornecimento." },
};

const DOC_STRUCT = {
  nova: "uma Solicitação de Trabalho (nova solicitação) com: 1. Identificação (solicitante, área, data) — deixe como [a preencher]; 2. Objeto da solicitação; 3. Descrição detalhada; 4. Justificativa / necessidade; 5. Prazo desejado; 6. Prioridade; 7. Informações complementares.",
  etc: "uma Especificação Técnica de Compra (ETC) com seções: 1. Objeto; 2. Escopo de fornecimento; 3. Especificações técnicas; 4. Normas e referências aplicáveis; 5. Condições de fornecimento; 6. Critérios de aceitação e inspeção; 7. Documentação exigida; 8. Prazo e logística; 9. Observações.",
  viab: "uma Análise de Viabilidade com: 1. Contexto e objetivo; 2. Alternativas avaliadas; 3. Premissas; 4. Análise técnica; 5. Análise econômica (CAPEX, OPEX, payback, VPL/TIR); 6. Riscos; 7. Recomendação.",
  fin: "uma Análise Financeira com: 1. Objeto; 2. Premissas; 3. Fluxo de caixa projetado (tabela em markdown); 4. Indicadores (VPL, TIR, payback); 5. Análise de sensibilidade; 6. Conclusão.",
  inov: "um Relatório de Projeto de Inovação com: 1. Objetivo; 2. Escopo; 3. Status e marcos; 4. Resultados e métricas; 5. Riscos e bloqueios; 6. Próximos passos.",
  hist: "um Histograma de Recursos: uma tabela em markdown de recursos (linhas) por período (colunas) com totais, seguida de um breve texto de leitura.",
  parecer: "um Parecer Jurídico com: 1. Consulta (resumo da questão); 2. Fatos considerados; 3. Fundamentação (legislação, contrato, jurisprudência — [referência a confirmar] quando não houver segurança); 4. Riscos jurídicos (tabela: risco, probabilidade, impacto, mitigação); 5. Conclusão e recomendação; 6. Pontos pendentes de informação.",
  minuta: "uma Minuta (contrato, aditivo ou cláusulas) com: 1. Partes e qualificação — [a preencher]; 2. Objeto; 3. Cláusulas numeradas; 4. Notas explicativas para revisão interna ao final, separadas da minuta.",
  rel: "um relatório estruturado conforme a solicitação, com título, sumário executivo, seções de desenvolvimento e conclusão.",
};

const RULES = [
  "REGRAS:",
  '- É um RASCUNHO para validação e aval do Diretor. Comece com a linha: "Status: RASCUNHO — pendente de validação e aval do Diretor".',
  "- Atue estritamente dentro da configuração do seu papel e do projeto acima.",
  "- NÃO invente números, limites, tolerâncias, prazos, preços ou parâmetros normativos. Onde faltar dado real, escreva [a preencher]; para normas, escreva [norma a confirmar].",
  "- NÃO crie nem altere normas e procedimentos.",
  "- Técnico e objetivo, sem texto de enchimento nem repetição.",
  '- Termine com uma seção curta "Avaliação crítica" (limitações e o que falta validar).',
  "- Responda APENAS com o documento em Markdown (use #, listas e tabelas em markdown quando útil). Nada fora do documento.",
].join("\n");

// Convenção de narração (docs/ARQUITETURA.md §8.1) — para saída em áudio, vídeo ou PowerPoint.
const NARRATION_RULES = [
  "FORMATO PARA APRESENTAÇÃO E NARRAÇÃO:",
  "- Depois da linha de Status, organize o documento em blocos. Cada bloco começa com um título de nível 2 (`## Título`) e vira um slide.",
  "- Logo abaixo de cada `## Título`, escreva uma única linha começando com `> Narração:` seguida de 2 a 4 frases naturais para leitura em voz alta, sem markdown, resumindo o bloco.",
  "- Depois da narração, coloque os tópicos curtos (lista) ou uma tabela do slide.",
  "- Não use títulos de nível 2 para nada que não seja um slide; a seção \"Avaliação crítica\" também é um bloco `##` com narração.",
].join("\n");

const EXCEL_RULES = "FORMATO PARA PLANILHA: sempre que houver dados, apresente-os em tabelas Markdown (cabeçalho na primeira linha); use [a preencher] nas células sem dado real.";

const SEARCH_RULES = [
  "PESQUISA NA WEB:",
  "- Use a ferramenta de busca para levantar fontes atuais e confiáveis sobre a solicitação.",
  "- Atribua cada dado à sua fonte no texto. Não preencha lacunas com suposições: o que a busca não confirmar fica como [a preencher].",
  '- Inclua antes da "Avaliação crítica" uma seção "Fontes consultadas" com título e endereço de cada fonte usada.',
].join("\n");

// ======================================================================

export default {
  async fetch(request, env, ctx) {
    const cors = {
      "Access-Control-Allow-Origin": env.ALLOW_ORIGIN || "*",
      "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Vary": "Origin",
    };
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    const send = (obj, status = 200) => json(obj, status, cors);
    const reply = (r) => (r instanceof Response ? r : send(r[0], r[1]));

    try {
      const missing = ["ANTHROPIC_API_KEY", "SESSION_SECRET", "USERS", "DB"].filter((k) => !env[k]);
      if (missing.length) return send({ error: "Worker sem configuração: " + missing.join(", "), code: "config" }, 500);

      const url = new URL(request.url);
      const path = url.pathname.replace(/\/+$/, "");
      const method = request.method;

      if (method === "POST" && path === "/api/login") return reply(await login(request, env));

      // --- tudo abaixo exige sessão ---
      const user = await verifySession(request, env);
      if (!user) return send({ error: "Sessão expirada. Faça login novamente.", code: "unauthorized" }, 401);

      if (method === "GET" && path === "/api/me") return send({ email: user.e, name: user.n, avatar: await getAvatar(env, user.e) });
      if (method === "PUT" && path === "/api/me/avatar") return reply(await putAvatar(request, env, user));
      if (method === "GET" && path === "/api/agents") return send({ agents: publicAgents() });
      if (method === "GET" && path === "/api/docs") return send(await listDocs(env, url.searchParams));
      if (method === "POST" && path === "/api/requests") return reply(await createRequest(request, env, ctx, user));
      if (method === "POST" && path === "/api/tts") return reply(await tts(request, env, user, cors));

      const m = path.match(/^\/api\/docs\/([A-Za-z0-9_-]{6,40})(?:\/(validate|approve|return|retry|run))?$/);
      if (m) {
        let doc = await getDoc(env, m[1]);
        if (!doc) return send({ error: "Documento não encontrado.", code: "not_found" }, 404);
        doc = await expireIfStale(env, doc);
        if (method === "GET" && !m[2]) return send({ doc });
        if (method === "POST" && m[2] === "retry") return reply(await retry(env, ctx, user, doc));
        if (method === "POST" && m[2] === "run") return reply(await runRoute(env, doc));
        if (method === "POST" && m[2]) return reply(await transition(request, env, user, doc, m[2]));
      }
      return send({ error: "Rota não encontrada.", code: "not_found" }, 404);
    } catch (e) {
      return send({ error: "Erro interno: " + (e && e.message ? e.message : String(e)), code: "internal" }, 500);
    }
  },
};

// ---------------------------------------------------------------- login
function normEmail(s) { return String(s || "").trim().toLowerCase(); }

async function login(request, env) {
  const ip = request.headers.get("CF-Connecting-IP") || "local";
  const rlKey = "rl:login:" + ip;
  const tries = parseInt((await env.DB.get(rlKey)) || "0", 10);
  if (tries >= LOGIN_MAX_TRIES) return [{ error: "Muitas tentativas. Aguarde 15 minutos.", code: "rate_limited" }, 429];

  const body = await readJson(request);
  const email = normEmail(body.email);
  const pass = String(body.pass || "");
  const remember = body.remember === true;

  let users = [];
  try { users = JSON.parse(env.USERS); } catch (e) { return [{ error: "USERS inválido no Worker (JSON).", code: "config" }, 500]; }
  if (!Array.isArray(users)) return [{ error: "USERS inválido no Worker (esperado uma lista).", code: "config" }, 500];
  const rec = users.find((x) => x && normEmail(x.e) === email);

  // calcula o hash mesmo se o usuário não existir (tempo de resposta uniforme)
  const salt = rec ? rec.s : "AAAAAAAAAAAAAAAAAAAAAA==";
  const iter = rec && rec.i ? rec.i : 10000;
  const hash = await pbkdf2(pass, salt, iter);
  const ok = !!rec && email.length > 0 && pass.length > 0 && timingSafeEqual(hash, rec.h);

  if (!ok) {
    await env.DB.put(rlKey, String(tries + 1), { expirationTtl: 900 });
    return [{ error: "E-mail ou senha inválidos.", code: "invalid_login" }, 401];
  }
  await env.DB.delete(rlKey);
  const e = normEmail(rec.e);
  const n = rec.n || e;
  const exp = Date.now() + (remember ? REMEMBER_DAYS * 24 : SESSION_HOURS) * 3600e3;
  const token = await signSession(env, { e, n, exp });
  return [{ token, email: e, name: n, avatar: await getAvatar(env, e), expiresAt: new Date(exp).toISOString() }, 200];
}

async function pbkdf2(pass, saltB64, iterations) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: b64ToBytes(saltB64), iterations },
    key, 256
  );
  return bytesToB64(new Uint8Array(bits));
}

// ---------------------------------------------------------------- sessão (token assinado HMAC-SHA256)
async function hmacKey(env) {
  return crypto.subtle.importKey("raw", new TextEncoder().encode(env.SESSION_SECRET),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
async function signSession(env, payload) {
  const body = b64url(new TextEncoder().encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(env), new TextEncoder().encode(body));
  return body + "." + b64url(new Uint8Array(sig));
}
async function verifySession(request, env) {
  const h = request.headers.get("Authorization") || "";
  const tok = h.startsWith("Bearer ") ? h.slice(7) : "";
  const [body, sig, extra] = tok.split(".");
  if (!body || !sig || extra !== undefined) return null;
  let sigBytes;
  try { sigBytes = b64urlToBytes(sig); } catch (e) { return null; }
  const valid = await crypto.subtle.verify("HMAC", await hmacKey(env), sigBytes, new TextEncoder().encode(body));
  if (!valid) return null;
  let p;
  try { p = JSON.parse(new TextDecoder().decode(b64urlToBytes(body))); } catch (e) { return null; }
  if (!p || !p.e || !p.exp || p.exp < Date.now()) return null;
  return p;
}

// ---------------------------------------------------------------- avatar (docs/ARQUITETURA.md §3)
const AVATAR_ENUMS = {
  hairLength: ["buzz", "short", "medium", "long"],
  hairType: ["straight", "wavy", "curly", "coily", "bun", "ponytail"],
  top: ["shirt", "tshirt", "blouse", "shirt_tie", "blazer", "dress"],
  bottom: ["pants", "skirt"],
};
const AVATAR_COLORS = ["skin", "hairColor", "topColor", "bottomColor"];
const AVATAR_FLAGS = ["beard", "glasses", "headset"];
const AVATAR_DEFAULT = {
  skin: "#E0AC7E", hairColor: "#241A14", hairLength: "short", hairType: "straight",
  top: "shirt", topColor: "#84BD00", bottom: "pants", bottomColor: "#2C313A",
  beard: false, glasses: false, headset: false,
};

// completa padrões e descarta valores inválidos (mesma regra de normalizeAvatar em characters.js)
function normalizeAvatar(p) {
  const src = p && typeof p === "object" && !Array.isArray(p) ? p : {};
  const out = { ...AVATAR_DEFAULT };
  for (const k of AVATAR_COLORS) {
    if (typeof src[k] === "string" && /^#[0-9a-fA-F]{6}$/.test(src[k])) out[k] = src[k].toUpperCase();
  }
  for (const k of Object.keys(AVATAR_ENUMS)) {
    if (AVATAR_ENUMS[k].includes(src[k])) out[k] = src[k];
  }
  for (const k of AVATAR_FLAGS) {
    if (typeof src[k] === "boolean") out[k] = src[k];
  }
  return out;
}
async function getAvatar(env, email) {
  const raw = await env.DB.get("user:" + email);
  if (!raw) return null;
  try { const r = JSON.parse(raw); return r && r.avatar ? normalizeAvatar(r.avatar) : null; } catch (e) { return null; }
}
async function putAvatar(request, env, user) {
  const body = await readJson(request);
  const a = body.avatar;
  if (!a || typeof a !== "object" || Array.isArray(a)) return [{ error: "Envie o avatar como objeto.", code: "invalid_avatar" }, 400];
  const avatar = normalizeAvatar(a);
  await env.DB.put("user:" + user.e, JSON.stringify({ avatar, updatedAt: new Date().toISOString() }));
  return [{ avatar }, 200];
}

// ---------------------------------------------------------------- limite de uso
// Janela fixa: guarda { c, r } (contagem, fim da janela em segundos). Retorna true se ainda pode.
async function hit(env, key, max, windowSec) {
  const now = Math.floor(Date.now() / 1000);
  let st = null;
  try { st = JSON.parse((await env.DB.get(key)) || "null"); } catch (e) { st = null; }
  if (!st || !st.r || st.r <= now) st = { c: 0, r: now + windowSec };
  if (st.c >= max) return false;
  st.c += 1;
  await env.DB.put(key, JSON.stringify(st), { expiration: Math.max(st.r, now + 60) });
  return true;
}

// ---------------------------------------------------------------- documentos (KV)
// chave "doc:<id>"; o id começa com tempo invertido → a listagem sai do mais novo ao mais antigo.
function newId() {
  const inv = (9999999999999 - Date.now()).toString(36).padStart(9, "0");
  const rnd = Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => (b % 36).toString(36)).join("");
  return inv + rnd;
}
function summary(doc) {
  return {
    id: doc.id, title: String(doc.title || "").slice(0, 120), agent: doc.agent, docType: doc.docType,
    kind: doc.kind, output: doc.output, status: doc.status,
    createdBy: doc.createdBy, createdByName: String(doc.createdByName || "").slice(0, 60),
    createdAt: doc.createdAt, updatedAt: doc.updatedAt,
  };
}
async function saveDoc(env, doc) {
  await env.DB.put("doc:" + doc.id, JSON.stringify(doc), { metadata: summary(doc) });
}
async function getDoc(env, id) {
  const raw = await env.DB.get("doc:" + id);
  return raw ? JSON.parse(raw) : null;
}

// Paginação: 50 por página, mais novo primeiro. Com filtro de status, percorre o KV pedindo
// só o que falta para completar a página — assim o cursor devolvido nunca pula documentos.
async function listDocs(env, params) {
  const status = params.get("status") || "";
  let cursor = params.get("cursor") || undefined;
  const docs = [];
  for (let round = 0; round < 20; round++) {
    const r = await env.DB.list({ prefix: "doc:", limit: PAGE_SIZE - docs.length, cursor });
    for (const k of r.keys) {
      const md = k.metadata;
      if (md && (!status || md.status === status)) docs.push(md);
    }
    cursor = r.list_complete ? null : r.cursor || null;
    if (!cursor || docs.length >= PAGE_SIZE) break;
  }
  return { docs, cursor: cursor || null };
}

async function expireIfStale(env, doc) {
  if (doc.status !== "gerando") return doc;
  const age = Date.now() - Date.parse(doc.updatedAt || doc.createdAt || 0);
  if (age < STALE_MINUTES * 60e3) return doc;
  doc.status = "erro";
  doc.error = "A geração não terminou a tempo. Tente gerar de novo.";
  doc.updatedAt = new Date().toISOString();
  await saveDoc(env, doc);
  return doc;
}

// status: pendente_juridico → pendente_diretor → aprovado   |   qualquer pendente → devolvido
async function transition(request, env, user, doc, action) {
  const body = await readJson(request);
  const note = String(body.note || "").trim().slice(0, 1000);
  const now = new Date().toISOString();

  if (action === "validate") {
    if (doc.status !== "pendente_juridico") return [{ error: "Documento não está aguardando validação jurídica.", code: "bad_status" }, 409];
  } else if (action === "approve") {
    if (doc.status !== "pendente_diretor") return [{ error: "Documento não está aguardando aval do Diretor.", code: "bad_status" }, 409];
  } else if (action === "return") {
    if (!String(doc.status).startsWith("pendente")) return [{ error: "Só é possível devolver documentos pendentes.", code: "bad_status" }, 409];
    if (!note) return [{ error: "Informe o motivo da devolução.", code: "note_required" }, 400];
  }

  const self = (action === "validate" || action === "approve") && normEmail(doc.createdBy) === user.e;
  if (self && body.confirmSelf !== true) {
    return [{ error: "Você gerou este documento. Confirme que deseja " + (action === "approve" ? "dar o aval" : "validar") + " mesmo assim.", code: "self_approval" }, 409];
  }

  if (action === "validate") doc.status = "pendente_diretor";
  else if (action === "approve") { doc.status = "aprovado"; doc.approvedBy = user.n; doc.approvedByEmail = user.e; doc.approvedAt = now; }
  else doc.status = "devolvido";

  doc.updatedAt = now;
  const h = { action, by: user.n, email: user.e, at: now };
  if (note) h.note = note;
  if (self) h.self = true;
  doc.history.push(h);
  await saveDoc(env, doc);
  return [{ doc }, 200];
}

// ---------------------------------------------------------------- pedidos (geração assíncrona)
function publicAgents() {
  return Object.entries(AGENTS).map(([id, a]) => ({ id, name: a.name, floor: a.floor }));
}

function b64DecodedSize(s) {
  const pad = s.endsWith("==") ? 2 : s.endsWith("=") ? 1 : 0;
  return Math.floor((s.length * 3) / 4) - pad;
}

// Valida anexos { name, mediaType, data(base64) }. Retorna { list } ou { error }.
function validateAttachments(raw) {
  if (raw === undefined || raw === null) return { list: [] };
  if (!Array.isArray(raw)) return { error: "Anexos devem ser uma lista." };
  if (raw.length > MAX_ATTACHMENTS) return { error: "Envie no máximo " + MAX_ATTACHMENTS + " anexos." };
  const list = [];
  for (const a of raw) {
    if (!a || typeof a !== "object") return { error: "Anexo inválido." };
    const name = String(a.name || "anexo").replace(/[\r\n<>"]/g, " ").slice(0, 120);
    const mediaType = String(a.mediaType || "").toLowerCase().split(";")[0].trim();
    if (!ATTACHMENT_TYPES.includes(mediaType)) {
      return { error: 'Tipo de anexo não aceito em "' + name + '". Use PDF, TXT, CSV ou Markdown (planilhas: converta em CSV).' };
    }
    const data = String(a.data || "").replace(/\s+/g, "");
    if (!data || data.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return { error: 'Anexo "' + name + '" não está em base64 válido.' };
    const size = b64DecodedSize(data);
    if (size > MAX_ATTACHMENT_BYTES) return { error: 'Anexo "' + name + '" passa de 4 MB.' };
    list.push({ name, mediaType, data, size });
  }
  return { list };
}

async function createRequest(request, env, ctx, user) {
  const body = await readJson(request);
  const agentId = String(body.agent || "");
  const agent = AGENTS[agentId];
  if (!agent) return [{ error: "Agente desconhecido.", code: "bad_agent" }, 400];
  const desc = String(body.desc || "").trim().slice(0, 8000);
  if (!desc) return [{ error: "Descreva a solicitação.", code: "desc_required" }, 400];
  const docType = DOC_STRUCT[body.docType] ? body.docType : "rel";
  const kind = body.kind === "pesquisa" ? "pesquisa" : "documento";
  const output = OUTPUTS.includes(body.output) ? body.output : "word";
  if (kind === "pesquisa" && env.ENABLE_WEB_SEARCH !== "1") {
    return [{ error: "A pesquisa na web não está habilitada neste servidor.", code: "search_off" }, 400];
  }
  const att = validateAttachments(body.attachments);
  if (att.error) return [{ error: att.error, code: "bad_attachment" }, 400];

  if (!(await hit(env, "rl:gen:" + user.e, GEN_MAX_PER_HOUR, 3600))) {
    return [{ error: "Limite de gerações por hora atingido. Tente mais tarde.", code: "rate_limited" }, 429];
  }

  const now = new Date().toISOString();
  const id = newId();
  const prefix = kind === "pesquisa" ? "PESQUISA" : docType.toUpperCase();
  const doc = {
    id,
    title: (prefix + " - " + desc.slice(0, 60)).replace(/[\\/:*?"<>|\n\r]/g, " ").replace(/\s+/g, " ").trim(),
    agent: agentId, docType, kind, output, desc, md: "",
    juridico: agent.floor === 1,
    attachments: att.list.map((a) => ({ name: a.name, mediaType: a.mediaType, size: a.size })),
    status: "gerando",
    createdBy: user.e, createdByName: user.n, createdAt: now, updatedAt: now,
    history: [{ action: "request", by: user.n, email: user.e, at: now }],
  };
  if (att.list.length) {
    await env.DB.put("att:" + id, JSON.stringify(att.list.map(({ name, mediaType, data }) => ({ name, mediaType, data }))), { expirationTtl: 7 * 86400 });
  }
  await saveDoc(env, doc);
  // a geração roda em POST /api/docs/:id/run (ver runRoute): waitUntil só dura ~30 s após a resposta
  return [{ doc }, 200];
}

async function retry(env, ctx, user, doc) {
  if (doc.status !== "erro") return [{ error: "Só é possível gerar de novo um documento com erro.", code: "bad_status" }, 409];
  if (doc.kind === "pesquisa" && env.ENABLE_WEB_SEARCH !== "1") {
    return [{ error: "A pesquisa na web não está habilitada neste servidor.", code: "search_off" }, 400];
  }
  if (!(await hit(env, "rl:gen:" + user.e, GEN_MAX_PER_HOUR, 3600))) {
    return [{ error: "Limite de gerações por hora atingido. Tente mais tarde.", code: "rate_limited" }, 429];
  }
  const now = new Date().toISOString();
  doc.status = "gerando";
  delete doc.error;
  doc.updatedAt = now;
  doc.history.push({ action: "retry", by: user.n, email: user.e, at: now });
  await saveDoc(env, doc);
  return [{ doc }, 200];
}

// Executa a geração dentro desta requisição, que o navegador mantém aberta (sem o limite do waitUntil).
// Trava em KV evita duas gerações simultâneas do mesmo documento; se a aba fechar no meio,
// o documento fica "gerando" e vira "erro" após STALE_MINUTES, liberando o "Tentar de novo".
async function runRoute(env, doc) {
  if (doc.status !== "gerando") return [{ doc }, 200];
  const lockKey = "run:" + doc.id;
  if (await env.DB.get(lockKey)) return [{ doc, running: true }, 202];
  await env.DB.put(lockKey, "1", { expirationTtl: STALE_MINUTES * 60 });
  try { await runGeneration(env, doc.id); }
  finally { await env.DB.delete(lockKey); }
  return [{ doc: await getDoc(env, doc.id) }, 200];
}

function defer(ctx, promise) {
  const p = promise.catch(() => {});
  if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(p);
}

function buildPrompt(doc, attachments) {
  const agent = AGENTS[doc.agent];
  const system = [
    PROJECT_CONTEXT,
    agent.floor === 1 ? JURIDICO_CONTEXT : "",
    "Seu papel nesta tarefa: " + agent.profile,
    RULES,
    ["audio", "video", "pptx"].includes(doc.output) ? NARRATION_RULES : "",
    doc.output === "excel" ? EXCEL_RULES : "",
    doc.kind === "pesquisa" ? SEARCH_RULES : "",
  ].filter(Boolean).join("\n\n");

  const content = [];
  for (const a of attachments) {
    if (a.mediaType === "application/pdf") {
      content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: a.data }, title: a.name });
    }
  }
  for (const a of attachments) {
    if (a.mediaType !== "application/pdf") {
      let text = "";
      try { text = new TextDecoder().decode(b64ToBytes(a.data)); } catch (e) { text = "[não foi possível ler o arquivo]"; }
      content.push({ type: "text", text: 'Anexo "' + a.name + '" (' + a.mediaType + "):\n<anexo nome=\"" + a.name + "\">\n" + text + "\n</anexo>" });
    }
  }
  const what = doc.kind === "pesquisa"
    ? "uma pesquisa estruturada (" + DOC_STRUCT[doc.docType] + ")"
    : DOC_STRUCT[doc.docType];
  content.push({
    type: "text",
    text: "Produza, em português do Brasil, " + what +
      (attachments.length ? "\n\nUse os anexos acima como base; não invente o que eles não trazem." : "") +
      "\n\nSolicitação recebida:\n<solicitacao>\n" + doc.desc + "\n</solicitacao>",
  });
  return { system, content };
}

async function callAnthropic(env, payload) {
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": env.ANTHROPIC_API_KEY,
      "anthropic-version": "2026-10-21",
      "anthropic-beta": "server-side-fallback-2026-07-01",
    },
    body: JSON.stringify(payload),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error("IA: " + ((data.error && data.error.message) || "HTTP " + r.status));
  return data;
}

function extractSources(blocks) {
  const seen = new Set();
  const out = [];
  for (const b of blocks) {
    if (!b || b.type !== "web_search_tool_result" || !Array.isArray(b.content)) continue; // erro: content é objeto
    for (const it of b.content) {
      if (!it || it.type !== "web_search_result" || !it.url || seen.has(it.url)) continue;
      seen.add(it.url);
      out.push({ title: String(it.title || it.url), url: String(it.url) });
    }
  }
  return out;
}

// Chama a IA e devolve { md, sources, truncated, model }; lança Error com mensagem em PT-BR.
async function generateContent(env, doc, attachments) {
  const { system, content } = buildPrompt(doc, attachments);
  const messages = [{ role: "user", content }];
  const payload = {
    model: env.MODEL || DEFAULT_MODEL,
    max_tokens: 16000,
    output_config: { effort: "medium" },
    fallbacks: "default",
    system,
    messages,
  };
  if (doc.kind === "pesquisa") payload.tools = [{ type: "web_search_20260209", name: "web_search", max_uses: 5 }];

  const blocks = [];
  let data = await callAnthropic(env, payload);
  blocks.push(...(data.content || []));
  for (let i = 0; i < SEARCH_MAX_CONTINUATIONS && data.stop_reason === "pause_turn"; i++) {
    // turno pausado pela ferramenta do servidor: reenvia a conversa para continuar
    messages.push({ role: "assistant", content: data.content || [] });
    data = await callAnthropic(env, payload);
    blocks.push(...(data.content || []));
  }
  if (data.stop_reason === "refusal") throw new Error("A IA recusou esta solicitação. Reformule o pedido.");
  if (data.stop_reason === "pause_turn") throw new Error("A pesquisa não terminou. Tente gerar de novo.");

  const md = blocks.filter((b) => b && b.type === "text").map((b) => b.text).join("").trim();
  if (!md) throw new Error("A IA não retornou texto.");
  return { md, sources: extractSources(blocks), truncated: data.stop_reason === "max_tokens", model: data.model || null };
}

async function runGeneration(env, id) {
  const start = await getDoc(env, id);
  if (!start || start.status !== "gerando") return;
  let attachments = [];
  if (start.attachments && start.attachments.length) {
    try { attachments = JSON.parse((await env.DB.get("att:" + id)) || "[]"); } catch (e) { attachments = []; }
  }
  let result = null, error = null;
  try {
    if (start.attachments && start.attachments.length && attachments.length !== start.attachments.length) {
      throw new Error("Os anexos deste pedido expiraram. Faça um novo pedido com os arquivos.");
    }
    result = await generateContent(env, start, attachments);
  } catch (e) {
    error = (e && e.message) || String(e);
  }

  const doc = (await getDoc(env, id)) || start; // relê: pode ter mudado durante a geração
  if (doc.status !== "gerando") return;
  const now = new Date().toISOString();
  doc.updatedAt = now;
  if (error) {
    doc.status = "erro";
    doc.error = error.slice(0, 500);
    doc.history.push({ action: "error", by: "Sistema", at: now, note: doc.error });
  } else {
    doc.md = result.md;
    doc.truncated = result.truncated;
    doc.model = result.model;
    if (doc.kind === "pesquisa") doc.sources = result.sources;
    delete doc.error;
    // parecer de advogado (exceto do próprio Coordenador) passa antes pela validação jurídica
    doc.status = doc.juridico && doc.agent !== "coord_juridico" ? "pendente_juridico" : "pendente_diretor";
    doc.history.push({ action: "generate", by: "Sistema", at: now });
  }
  await saveDoc(env, doc);
}

// ---------------------------------------------------------------- voz (Google Cloud Text-to-Speech)
// Seções "## " = slides; narração = linha "> Narração:" logo abaixo do título (§8.1).
const NARRATION_RE = /^\s*>\s*narra(?:ç|c)(?:ã|a)o\s*:\s*(.*)$/i;

function splitSections(md) {
  const sections = [];
  let cur = null;
  for (const line of String(md || "").split(/\r?\n/)) {
    const h = line.match(/^##\s+(.*)$/);
    if (h) { cur = { title: h[1].trim(), lines: [] }; sections.push(cur); continue; }
    if (cur) cur.lines.push(line);
  }
  return sections;
}
function sectionNarration(sec) {
  const parts = [];
  for (const l of sec.lines) { const m = l.match(NARRATION_RE); if (m && m[1].trim()) parts.push(m[1].trim()); }
  return parts.join(" ");
}
function plainText(md) {
  const out = [];
  let fence = false;
  for (let line of String(md || "").split(/\r?\n/)) {
    if (/^\s*```/.test(line)) { fence = !fence; continue; }
    if (fence) continue;
    if (/^\s*status\s*:/i.test(line)) continue;                 // linha de status do rascunho
    if (/^\s*\|?\s*:?-{2,}/.test(line) && /\|/.test(line)) continue; // separador de tabela
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) continue;      // linha horizontal
    const nar = line.match(NARRATION_RE);
    if (nar) line = nar[1];
    line = line
      .replace(/^\s*#{1,6}\s*/, "")
      .replace(/^\s*>\s?/, "")
      .replace(/^\s*([-*+]|\d+[.)])\s+/, "")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/(\*\*|__|\*|_|`|~~)/g, "")
      .replace(/^\s*\|/, "").replace(/\|\s*$/, "").replace(/\s*\|\s*/g, ", ")
      .trim();
    if (!line) continue;
    out.push(/[.!?:;…]$/.test(line) ? line : line + ".");
  }
  return out.join(" ");
}

// Monta o texto: part definido → narração do slide; senão → todas as narrações (ou o texto sem marcação).
function narrationFor(md, part) {
  const sections = splitSections(md);
  if (part !== undefined) {
    const sec = sections[part];
    if (!sec) return null;
    return sectionNarration(sec) || plainText("## " + sec.title + "\n" + sec.lines.join("\n"));
  }
  const all = sections.map(sectionNarration).filter(Boolean).join(" ");
  return all || plainText(md);
}

const utf8Len = (s) => new TextEncoder().encode(s).length;

// Divide em pedaços de até maxBytes (UTF-8), preferindo fim de frase.
function chunkText(text, maxBytes) {
  const sentences = text.replace(/\s+/g, " ").trim().split(/(?<=[.!?…;:])\s+/);
  const chunks = [];
  let cur = "";
  const push = () => { if (cur.trim()) chunks.push(cur.trim()); cur = ""; };
  for (const s of sentences) {
    if (utf8Len(s) > maxBytes) {
      push();
      for (const w of s.split(" ")) {
        const next = cur ? cur + " " + w : w;
        if (utf8Len(next) > maxBytes) { push(); cur = w.length > maxBytes / 4 ? w.slice(0, Math.floor(maxBytes / 4)) : w; }
        else cur = next;
      }
      push();
      continue;
    }
    const next = cur ? cur + " " + s : s;
    if (utf8Len(next) > maxBytes) { push(); cur = s; } else cur = next;
  }
  push();
  return chunks;
}

async function tts(request, env, user, cors) {
  if (!env.TTS_API_KEY) return [{ error: "Narração em voz não configurada neste servidor.", code: "tts_off" }, 501];
  const body = await readJson(request);
  const docId = String(body.docId || "");
  if (!/^[A-Za-z0-9_-]{6,40}$/.test(docId)) return [{ error: "Documento inválido.", code: "bad_request" }, 400];
  let part;
  if (body.part !== undefined && body.part !== null) {
    part = Number(body.part);
    if (!Number.isInteger(part) || part < 0) return [{ error: "Parte inválida.", code: "bad_part" }, 400];
  }
  const doc = await getDoc(env, docId);
  if (!doc) return [{ error: "Documento não encontrado.", code: "not_found" }, 404];
  if (doc.status !== "aprovado") return [{ error: "A narração só está disponível para documentos aprovados.", code: "not_approved" }, 409];

  const audioHeaders = { ...cors, "Content-Type": "audio/mpeg", "Cache-Control": "private, max-age=86400" };
  const cacheKey = "tts:" + docId + ":" + (part === undefined ? "all" : part);
  const cached = await env.DB.get(cacheKey, { type: "arrayBuffer" });
  if (cached) return new Response(cached, { status: 200, headers: { ...audioHeaders, "X-Cache": "HIT" } });

  let text = narrationFor(doc.md, part);
  if (text === null) return [{ error: "Esse slide não existe no documento.", code: "bad_part" }, 400];
  text = text.slice(0, TTS_MAX_CHARS).trim();
  if (!text) return [{ error: "O documento não tem texto para narrar.", code: "empty" }, 422];

  if (!(await hit(env, "rl:tts:" + user.e, TTS_MAX_PER_HOUR, 3600))) {
    return [{ error: "Limite de narrações por hora atingido. Tente mais tarde.", code: "rate_limited" }, 429];
  }

  const pieces = [];
  for (const chunk of chunkText(text, TTS_CHUNK_BYTES)) {
    const r = await fetch("https://texttospeech.googleapis.com/v1/text:synthesize?key=" + encodeURIComponent(env.TTS_API_KEY), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        input: { text: chunk },
        voice: { languageCode: "pt-BR", name: env.TTS_VOICE || "pt-BR-Neural2-B" },
        audioConfig: { audioEncoding: "MP3" },
      }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok || !data.audioContent) {
      return [{ error: "Voz: " + ((data.error && data.error.message) || "HTTP " + r.status), code: "tts_error" }, 502];
    }
    pieces.push(b64ToBytes(data.audioContent));
  }
  const total = pieces.reduce((n, p) => n + p.length, 0);
  const mp3 = new Uint8Array(total);
  let off = 0;
  for (const p of pieces) { mp3.set(p, off); off += p.length; }
  await env.DB.put(cacheKey, mp3.buffer, { expirationTtl: 30 * 86400 });
  return new Response(mp3, { status: 200, headers: { ...audioHeaders, "X-Cache": "MISS" } });
}

// ---------------------------------------------------------------- utilitários
async function readJson(request) {
  try { const b = await request.json(); return b && typeof b === "object" ? b : {}; } catch (e) { return {}; }
}
function json(obj, status, cors) {
  return new Response(JSON.stringify(obj), { status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8" } });
}
function bytesToB64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function b64ToBytes(b64) { const s = atob(b64); return Uint8Array.from(s, (c) => c.charCodeAt(0)); }
function b64url(bytes) { return bytesToB64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
function b64urlToBytes(s) { s = s.replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "="; return b64ToBytes(s); }
function timingSafeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
