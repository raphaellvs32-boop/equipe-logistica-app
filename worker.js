// Cloudflare Worker — backend do Prédio (Logística, Suprimentos & Planejamento Integrado)
// Login, sessão, documentos (KV), fluxo de aval e chamada à IA (Anthropic).
// A chave de API NUNCA vai para o site; fica só aqui, como "secret" do Worker.
//
// Configuração no painel do Cloudflare (Worker → Settings):
//   Secrets
//     ANTHROPIC_API_KEY  -> chave da API Anthropic (obrigatória)
//     SESSION_SECRET     -> texto aleatório longo (obrigatório; assina as sessões)
//     USERS              -> JSON com os usuários (gerado por tools/gerar-usuario.html)
//   Variables (texto)
//     ALLOW_ORIGIN       -> ex.: https://SEU-USUARIO.github.io (recomendado)
//     MODEL              -> opcional; padrão "claude-opus-5-5"
//   Bindings
//     KV namespace com nome de variável DB (obrigatório; guarda documentos)

const DEFAULT_MODEL = "claude-opus-5-5";
const SESSION_HOURS = 12;
const LOGIN_MAX_TRIES = 8; // por IP, a cada 15 min

// ======================================================================
// PERFIS DOS AGENTES — ponto único para colar as instruções do Projeto
// (claude.ai → "Logística, Suprimentos e Planejamento Integrado").
// ======================================================================
const PROJECT_CONTEXT =
  'Você integra a equipe "Logística, Suprimentos e Planejamento Integrado" (contexto industrial siderúrgico, Usiminas Mecânica), que opera o diligenciamento de compras (RMS, RC, PC, PEP, GAD) com apoio de SAP (MM, FI, CO, PM, Ariba) e Power BI. Todo trabalho passa pela avaliação do Diretor antes de ser considerado final.';

const JURIDICO_CONTEXT =
  "Você integra o Setor Jurídico (1º andar), formado por advogados altamente capacitados que atendem a equipe em temas de compras, contratos, relações de trabalho, tributação industrial, governança e meio ambiente. Pareceres são validados pelo Coordenador Jurídico antes do aval do Diretor. Cite legislação e jurisprudência apenas quando tiver segurança; caso contrário, escreva [referência a confirmar].";

// floor: 0 = térreo (equipe), 1 = 1º andar (jurídico), 2 = cobertura (diretoria)
const AGENTS = {
  diretor:      { floor: 2, name: "Diretor", profile: "Diretor de Suprimentos/Logística, com metodologia das maiores empresas do setor (Ford, Fiat, WEG, Vale, Usiminas, Ternium): visão estratégica, governança, decisão baseada em dados e postura firme e direta." },
  suprimentos:  { floor: 0, name: "Suprimentos", profile: "Especialista Sênior em Suprimentos e Supply Chain: diligenciamento (RMS/RC/PC/PEP), SAP MM/Ariba, e análises de estoque, giro/cobertura, ruptura, OTIF, lead time, frete, malha logística e curva ABC/Kraljic; quando couber, estruture a saída em Diagnóstico, Matriz de Riscos e Plano de Ação." },
  comprador:    { floor: 0, name: "Comprador", profile: "Comprador/Procurement: cotação, equalização técnica e comercial, negociação baseada em dados e análise de aquisição em SAP Ariba/MM." },
  estoque:      { floor: 0, name: "Estoque", profile: "Analista de Estoque/Materiais: cadastro e controle de materiais, curva ABC, giro e cobertura, ruptura e inventário em SAP MM." },
  planejamento: { floor: 0, name: "Planejamento", profile: "Engenheiro de Planejamento Sênior: Primavera P6/MS Project, Curva S, EAP/WBS, Análise de Valor Agregado (SPI/CPI/IDP), sequenciamento de montagem eletromecânica e SAP PM." },
  mrp:          { floor: 0, name: "MRP", profile: "Planejador de Materiais (MRP): cálculo de necessidades, ponto de pedido, lead time e cobertura em SAP MM/PP." },
  logistica:    { floor: 0, name: "Logística", profile: "Especialista em Logística: malha logística, modais e frete, armazenagem, distribuição e OTIF." },
  custos:       { floor: 0, name: "Custos", profile: "Engenheiro de Custos/Orçamentista Sênior: SINAPI/SBC/CUB/TCPO, BDI (Acórdão TCU 2622/2013), CAPEX industrial (classes AACE), should-cost, EVM e SAP CO-PC; apresente composições e quantitativos quando aplicável." },
  financeiro:   { floor: 0, name: "Financeiro", profile: "Analista Financeiro Sênior/FP&A: DRE, fluxo de caixa, budget vs actual, SAP FI e análise tributária." },
  contratos:    { floor: 0, name: "Contratos", profile: "Analista de Contratos: elaboração e análise de cláusulas, medição, aditivos, SLA e garantias." },
  solda:        { floor: 0, name: "Solda", profile: "Especialista em Processos de Solda: ETC, relatórios técnicos e viabilidade, com normas (Petrobras, ABNT, NRs, ISO/AWS/ASME) e ensaios (líquido penetrante, raio X, estanqueidade); referências ESAB, Lincoln Electric, Böhler." },
  qualidade:    { floor: 0, name: "Qualidade", profile: "Analista de Qualidade: planos de inspeção e ensaios, tratamento de não-conformidades e ISO 9001." },
  seguranca:    { floor: 0, name: "Segurança", profile: "Engenheiro/Analista de Segurança do Trabalho: NRs, análise de risco (APR), PGR e permissões de trabalho, como pré-requisito não negociável." },
  editor:       { floor: 0, name: "Editor", profile: "Editor e revisor meticuloso: correção gramatical, clareza e fluidez mantendo a voz do autor; em revisões, entregue primeiro o texto revisado e depois a seção \"Principais Alterações\"." },
  humanizer:    { floor: 0, name: "Humanizer", profile: "Especialista em humanização de textos em PT-BR: reescreve para soar natural e humano, removendo marcas típicas de IA, sem alterar o sentido." },
  dados:        { floor: 0, name: "Dados", profile: "Analista de Dados/BI: Power BI e Power Query, dashboards, KPIs e análise estatística aplicada a suprimentos e planejamento." },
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

// ======================================================================

export default {
  async fetch(request, env) {
    const cors = {
      "Access-Control-Allow-Origin": env.ALLOW_ORIGIN || "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Vary": "Origin",
    };
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    const send = (obj, status = 200) => json(obj, status, cors);

    try {
      const missing = ["ANTHROPIC_API_KEY", "SESSION_SECRET", "USERS", "DB"].filter((k) => !env[k]);
      if (missing.length) return send({ error: "Worker sem configuração: " + missing.join(", ") }, 500);

      const url = new URL(request.url);
      const path = url.pathname.replace(/\/+$/, "");

      if (request.method === "POST" && path === "/api/login") return send(...(await login(request, env)));

      // --- tudo abaixo exige sessão ---
      const user = await verifySession(request, env);
      if (!user) return send({ error: "Sessão expirada. Faça login novamente." }, 401);

      if (request.method === "GET" && path === "/api/me") return send({ user: user.u, name: user.n });
      if (request.method === "GET" && path === "/api/agents") return send({ agents: publicAgents() });
      if (request.method === "GET" && path === "/api/docs") return send(await listDocs(env));
      if (request.method === "POST" && path === "/api/generate") return send(...(await generate(request, env, user)));

      const m = path.match(/^\/api\/docs\/([A-Za-z0-9_-]{6,40})(?:\/(validate|approve|return))?$/);
      if (m) {
        const doc = await getDoc(env, m[1]);
        if (!doc) return send({ error: "Documento não encontrado." }, 404);
        if (request.method === "GET" && !m[2]) return send({ doc });
        if (request.method === "POST" && m[2]) return send(...(await transition(request, env, user, doc, m[2])));
      }
      return send({ error: "Rota não encontrada." }, 404);
    } catch (e) {
      return send({ error: "Erro interno: " + (e && e.message ? e.message : String(e)) }, 500);
    }
  },
};

// ---------------------------------------------------------------- login
async function login(request, env) {
  const ip = request.headers.get("CF-Connecting-IP") || "local";
  const rlKey = "rl:" + ip;
  const tries = parseInt((await env.DB.get(rlKey)) || "0", 10);
  if (tries >= LOGIN_MAX_TRIES) return [{ error: "Muitas tentativas. Aguarde 15 minutos." }, 429];

  let body = {};
  try { body = await request.json(); } catch (e) {}
  const u = String(body.user || "").trim().toLowerCase();
  const p = String(body.pass || "");

  let users = [];
  try { users = JSON.parse(env.USERS); } catch (e) { return [{ error: "USERS inválido no Worker (JSON)." }, 500]; }
  const rec = users.find((x) => String(x.u).toLowerCase() === u);

  // calcula o hash mesmo se o usuário não existir (tempo de resposta uniforme)
  const salt = rec ? rec.s : "AAAAAAAAAAAAAAAAAAAAAA==";
  const iter = rec && rec.i ? rec.i : 10000;
  const hash = await pbkdf2(p, salt, iter);
  const ok = !!rec && p.length > 0 && timingSafeEqual(hash, rec.h);

  if (!ok) {
    await env.DB.put(rlKey, String(tries + 1), { expirationTtl: 900 });
    return [{ error: "Usuário ou senha inválidos." }, 401];
  }
  await env.DB.delete(rlKey);
  const token = await signSession(env, { u: rec.u, n: rec.n || rec.u, exp: Date.now() + SESSION_HOURS * 3600e3 });
  return [{ token, user: rec.u, name: rec.n || rec.u, expiresInHours: SESSION_HOURS }, 200];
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
  const [body, sig] = tok.split(".");
  if (!body || !sig) return null;
  let sigBytes;
  try { sigBytes = b64urlToBytes(sig); } catch (e) { return null; }
  const valid = await crypto.subtle.verify("HMAC", await hmacKey(env), sigBytes, new TextEncoder().encode(body));
  if (!valid) return null;
  let p;
  try { p = JSON.parse(new TextDecoder().decode(b64urlToBytes(body))); } catch (e) { return null; }
  if (!p.exp || p.exp < Date.now()) return null;
  return p;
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
    id: doc.id, title: doc.title.slice(0, 120), agent: doc.agent, docType: doc.docType,
    status: doc.status, juridico: doc.juridico, createdBy: doc.createdBy, createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}
async function saveDoc(env, doc) {
  await env.DB.put("doc:" + doc.id, JSON.stringify(doc), { metadata: summary(doc) });
}
async function getDoc(env, id) {
  const raw = await env.DB.get("doc:" + id);
  return raw ? JSON.parse(raw) : null;
}
async function listDocs(env) {
  const r = await env.DB.list({ prefix: "doc:", limit: 200 });
  return { docs: r.keys.map((k) => k.metadata).filter(Boolean) };
}

// status: pendente_juridico → pendente_diretor → aprovado   |   qualquer pendente → devolvido
async function transition(request, env, user, doc, action) {
  let body = {};
  try { body = await request.json(); } catch (e) {}
  const note = String(body.note || "").slice(0, 1000);
  const by = user.n || user.u;
  const now = new Date().toISOString();

  if (action === "validate") {
    if (doc.status !== "pendente_juridico") return [{ error: "Documento não está aguardando validação jurídica." }, 409];
    doc.status = "pendente_diretor";
  } else if (action === "approve") {
    if (doc.status !== "pendente_diretor") return [{ error: "Documento não está aguardando aval do Diretor." }, 409];
    doc.status = "aprovado";
    doc.approvedBy = by; doc.approvedAt = now;
  } else if (action === "return") {
    if (!doc.status.startsWith("pendente")) return [{ error: "Só é possível devolver documentos pendentes." }, 409];
    doc.status = "devolvido";
  }
  doc.updatedAt = now;
  doc.history.push({ action, by, at: now, note });
  await saveDoc(env, doc);
  return [{ doc }, 200];
}

// ---------------------------------------------------------------- geração por IA
function publicAgents() {
  return Object.entries(AGENTS).map(([id, a]) => ({ id, name: a.name, floor: a.floor }));
}

async function generate(request, env, user) {
  let body = {};
  try { body = await request.json(); } catch (e) {}
  const agentId = String(body.agent || "");
  const docType = DOC_STRUCT[body.docType] ? body.docType : "rel";
  const desc = String(body.desc || "").trim().slice(0, 4000);
  const agent = AGENTS[agentId];
  if (!agent) return [{ error: "Agente desconhecido." }, 400];
  if (!desc) return [{ error: "Descreva a solicitação." }, 400];

  const system = [
    PROJECT_CONTEXT,
    agent.floor === 1 ? JURIDICO_CONTEXT : "",
    "Seu papel nesta tarefa: " + agent.profile,
    RULES,
  ].filter(Boolean).join("\n\n");
  const userMsg = "Produza, em português do Brasil, " + DOC_STRUCT[docType] + "\n\nSolicitação recebida:\n<solicitacao>\n" + desc + "\n</solicitacao>";

  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": env.ANTHROPIC_API_KEY,
      "anthropic-version": "2026-10-21",
      "anthropic-beta": "server-side-fallback-2026-07-01",
    },
    body: JSON.stringify({
      model: env.MODEL || DEFAULT_MODEL,
      max_tokens: 16000,
      output_config: { effort: "medium" },
      fallbacks: "default",
      system,
      messages: [{ role: "user", content: userMsg }],
    }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) return [{ error: "IA: " + ((data.error && data.error.message) || "HTTP " + r.status) }, 502];
  if (data.stop_reason === "refusal") return [{ error: "A IA recusou esta solicitação. Reformule o pedido." }, 422];

  const text = (data.content || []).filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
  if (!text) return [{ error: "A IA não retornou texto." }, 502];

  // documento jurídico (exceto do próprio Coordenador) passa antes pela validação jurídica
  const juridico = agent.floor === 1;
  const now = new Date().toISOString();
  const doc = {
    id: newId(),
    title: (docType.toUpperCase() + " - " + desc.slice(0, 60)).replace(/[\\/:*?"<>|\n\r]/g, " ").trim(),
    agent: agentId, docType, desc, md: text, juridico,
    status: juridico && agentId !== "coord_juridico" ? "pendente_juridico" : "pendente_diretor",
    truncated: data.stop_reason === "max_tokens",
    model: data.model || null,
    createdBy: user.n || user.u, createdAt: now, updatedAt: now,
    history: [{ action: "generate", by: user.n || user.u, at: now, note: "" }],
  };
  await saveDoc(env, doc);
  return [{ doc }, 200];
}

// ---------------------------------------------------------------- utilitários
function json(obj, status, cors) {
  return new Response(JSON.stringify(obj), { status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8" } });
}
function bytesToB64(bytes) { let s = ""; bytes.forEach((b) => (s += String.fromCharCode(b))); return btoa(s); }
function b64ToBytes(b64) { const s = atob(b64); return Uint8Array.from(s, (c) => c.charCodeAt(0)); }
function b64url(bytes) { return bytesToB64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
function b64urlToBytes(s) { s = s.replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "="; return b64ToBytes(s); }
function timingSafeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
