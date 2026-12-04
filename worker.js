// Cloudflare Worker — backend do Prédio (Logística, Suprimentos & Planejamento Integrado)
// Login por e-mail, sessão, avatar, documentos (KV), fluxo de aval, geração assíncrona por IA
// (Anthropic), pesquisa na web e narração em voz (Google Cloud Text-to-Speech).
// As chaves de API NUNCA vão para o site; ficam só aqui, como "secrets" do Worker.
//
// Configuração no painel do Cloudflare (Worker → Settings → Variables and Secrets / Bindings):
//   Secrets
//     ANTHROPIC_API_KEY  -> chave da API Anthropic (obrigatória)
//     SESSION_SECRET     -> texto aleatório longo (obrigatório; assina as sessões — trocar derruba todas)
//     ADMIN_EMAIL        -> e-mail do dono (obrigatório, salvo se usar USERS)
//     ADMIN_PASSWORD     -> senha do dono (obrigatório, salvo se usar USERS)
//     ADMIN_NAME         -> nome exibido do dono (opcional)
//     USERS              -> alternativa ao dono: JSON [{ e, n, s, i, h }] de tools/gerar-usuario.html
//        (usuários extras são cadastrados no portal: Configurações -> Equipe; ficam no KV acct:<email>)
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
//                           run:<id>            trava da geração/revisão em andamento
//                           ver:<id>:<v>        markdown de cada versão do documento (§12.2)
//                           proj:<id>           projeto com várias partes (metadata = resumo do projeto, §12.3)
//                           att:<projeto>       anexos de um projeto (repassados a todas as partes)
//                           lib:<id>            índice da biblioteca: texto normalizado (gravado no aval, §12.4)
//                           cons:<projeto>      trava curta da consolidação
//
// Rotas (docs/ARQUITETURA.md §8 e §12):
//   POST  /api/login                       GET /api/me              PUT /api/me/avatar
//   GET   /api/agents                      GET /api/users           (v3: lista de usuários sem hash)
//   GET   /api/docs?cursor=&status=        POST /api/requests       (v3: dueDate, priority, assignee, templateId)
//   GET   /api/docs/:id                    PATCH /api/docs/:id      (v3: dueDate, priority, assignee, title)
//   POST  /api/docs/:id/validate|approve|return|retry|run
//   POST  /api/docs/:id/messages           (v3: pedido de ajuste ao especialista → status "revisando")
//   GET   /api/docs/:id/versions/:v        (v3: markdown de uma versão)
//   POST  /api/projects                    GET /api/projects        GET /api/projects/:id
//   POST  /api/projects/:id/consolidate    (v3: cria o documento consolidado; idempotente)
//   GET   /api/library?q=&sector=&docType=&cursor=   (v3: documentos aprovados, busca sem acento)
//   POST  /api/tts
// Toda geração (pedido, retry, revisão, parte de projeto e consolidação) roda em POST /api/docs/:id/run.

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
const PRIORITIES = ["baixa", "media", "alta", "urgente"];
const MSG_MAX_CHARS = 4000;          // pedido de ajuste ao especialista
const REVIEW_STATUSES = ["pendente_juridico", "pendente_diretor", "devolvido", "aprovado"];
const PROJECT_MIN_AGENTS = 2;
const PROJECT_MAX_AGENTS = 5;
const LIB_PAGE_SIZE = 20;
const SNIPPET_CHARS = 200;
const META_MAX_BYTES = 1000;         // metadata do KV aceita até 1024 bytes
const TEMPLATE_MAX_CHARS = 60000;    // markdown do modelo injetado no prompt
const PART_MAX_CHARS = 60000;        // markdown de cada parte injetado na consolidação
const REVISION_MARK_RE = /^[ \t]*={3}[ \t]*RESUMO[ \t]*={3}[ \t]*$/m;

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
// (mesmos andares e setores de js/config.js)
const AGENTS = {
  // ---- Cobertura: Diretoria ----
  diretor:      { floor: 3, sector: "diretoria", name: "Diretor", profile: "Diretor de Suprimentos/Logística, com metodologia das maiores empresas do setor (Ford, Fiat, WEG, Vale, Usiminas, Ternium): visão estratégica, governança, decisão baseada em dados e postura firme e direta." },
  // ---- Térreo: Suprimentos & Compras / Logística ----
  suprimentos:  { floor: 0, sector: "suprimentos", name: "Suprimentos", profile: "Especialista Sênior em Suprimentos e Supply Chain: diligenciamento (RMS/RC/PC/PEP), SAP MM/Ariba, e análises de estoque, giro/cobertura, ruptura, OTIF, lead time, frete, malha logística e curva ABC/Kraljic; quando couber, estruture a saída em Diagnóstico, Matriz de Riscos e Plano de Ação." },
  comprador:    { floor: 0, sector: "suprimentos", name: "Comprador", profile: "Comprador/Procurement: cotação, equalização técnica e comercial, negociação baseada em dados e análise de aquisição em SAP Ariba/MM." },
  estoque:      { floor: 0, sector: "suprimentos", name: "Estoque", profile: "Analista de Estoque/Materiais: cadastro e controle de materiais, curva ABC, giro e cobertura, ruptura e inventário em SAP MM." },
  mrp:          { floor: 0, sector: "suprimentos", name: "MRP", profile: "Planejador de Materiais (MRP): cálculo de necessidades, ponto de pedido, lead time e cobertura em SAP MM/PP." },
  contratos:    { floor: 0, sector: "suprimentos", name: "Contratos", profile: "Analista de Contratos: elaboração e análise de cláusulas, medição, aditivos, SLA e garantias." },
  logistica:    { floor: 0, sector: "logistica", name: "Logística", profile: "Especialista em Logística: malha logística, modais e frete, armazenagem, distribuição e OTIF." },
  // ---- 2º andar: Planejamento & Dados, Financeiro & Custos, Técnico & Qualidade, Comunicação ----
  planejamento: { floor: 2, sector: "planejamento", name: "Planejamento", profile: "Engenheiro de Planejamento Sênior: Primavera P6/MS Project, Curva S, EAP/WBS, Análise de Valor Agregado (SPI/CPI/IDP), sequenciamento de montagem eletromecânica e SAP PM." },
  dados:        { floor: 2, sector: "planejamento", name: "Dados", profile: "Analista de Dados/BI: Power BI e Power Query, dashboards, KPIs e análise estatística aplicada a suprimentos e planejamento." },
  custos:       { floor: 2, sector: "custos", name: "Custos", profile: "Engenheiro de Custos/Orçamentista Sênior: SINAPI/SBC/CUB/TCPO, BDI (Acórdão TCU 2622/2013), CAPEX industrial (classes AACE), should-cost, EVM e SAP CO-PC; apresente composições e quantitativos quando aplicável." },
  financeiro:   { floor: 2, sector: "custos", name: "Financeiro", profile: "Analista Financeiro Sênior/FP&A: DRE, fluxo de caixa, budget vs actual, SAP FI e análise tributária." },
  solda:        { floor: 2, sector: "tecnico", name: "Solda", profile: "Especialista em Processos de Solda: ETC, relatórios técnicos e viabilidade, com normas (Petrobras, ABNT, NRs, ISO/AWS/ASME) e ensaios (líquido penetrante, raio X, estanqueidade); referências ESAB, Lincoln Electric, Böhler." },
  qualidade:    { floor: 2, sector: "tecnico", name: "Qualidade", profile: "Analista de Qualidade: planos de inspeção e ensaios, tratamento de não-conformidades e ISO 9001." },
  seguranca:    { floor: 2, sector: "tecnico", name: "Segurança", profile: "Engenheiro/Analista de Segurança do Trabalho: NRs, análise de risco (APR), PGR e permissões de trabalho, como pré-requisito não negociável." },
  editor:       { floor: 2, sector: "comunicacao", name: "Editor", profile: "Editor e revisor meticuloso: correção gramatical, clareza e fluidez mantendo a voz do autor; em revisões, entregue primeiro o texto revisado e depois a seção \"Principais Alterações\"." },
  humanizer:    { floor: 2, sector: "comunicacao", name: "Humanizer", profile: "Especialista em humanização de textos em PT-BR: reescreve para soar natural e humano, removendo marcas típicas de IA, sem alterar o sentido." },
  // ---- 1º andar: Setor Jurídico ----
  coord_juridico: { floor: 1, sector: "juridico", name: "Coordenador Jurídico", profile: "Coordenador Jurídico (General Counsel): estratégia jurídica, governança e gestão de riscos legais; consolida e valida pareceres do setor antes do aval do Diretor." },
  adv_contratual: { floor: 1, sector: "juridico", name: "Adv. Contratual", profile: "Advogado Contratual: contratos de fornecimento e compras, cláusulas de responsabilidade, multas, garantias, aditivos, rescisão, arbitragem e mediação." },
  adv_trabalhista:{ floor: 1, sector: "juridico", name: "Adv. Trabalhista", profile: "Advogado Trabalhista: relações de trabalho, terceirização e responsabilidade subsidiária, NRs sob a ótica jurídica e gestão de passivo trabalhista." },
  adv_tributario: { floor: 1, sector: "juridico", name: "Adv. Tributário", profile: "Advogado Tributário: tributação industrial (ICMS/ICMS-ST, IPI, PIS/COFINS), créditos, regimes especiais (REIDI, Drawback) e impactos tributários em compras." },
  adv_societario: { floor: 1, sector: "juridico", name: "Adv. Societário & Compliance", profile: "Advogado Empresarial/Societário & Compliance: governança, LGPD, due diligence de fornecedores, programa de integridade e anticorrupção." },
  adv_ambiental:  { floor: 1, sector: "juridico", name: "Adv. Ambiental", profile: "Advogado Ambiental & Regulatório: licenciamento, condicionantes, normas ambientais aplicáveis à indústria e responsabilidade ambiental na cadeia de fornecimento." },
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
    // Site e API no mesmo Worker: tudo que não é /api/* vem dos arquivos estáticos (binding ASSETS).
    if (env.ASSETS && !new URL(request.url).pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    const cors = {
      "Access-Control-Allow-Origin": env.ALLOW_ORIGIN || "*",
      "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Vary": "Origin",
    };
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    const send = (obj, status = 200) => json(obj, status, cors);
    const reply = (r) => (r instanceof Response ? r : send(r[0], r[1]));

    try {
      const missing = ["ANTHROPIC_API_KEY", "SESSION_SECRET", "DB"].filter((k) => !env[k]);
      if (missing.length) return send({ error: "Worker sem configuração: " + missing.join(", "), code: "config" }, 500);
      if (!env.USERS && !(env.ADMIN_EMAIL && env.ADMIN_PASSWORD))
        return send({ error: "Cadastre o dono: segredos ADMIN_EMAIL e ADMIN_PASSWORD (ou USERS).", code: "config" }, 500);

      const url = new URL(request.url);
      const path = url.pathname.replace(/\/+$/, "");
      const method = request.method;

      if (method === "POST" && path === "/api/login") return reply(await login(request, env));
      if (method === "GET" && path === "/api/weather") return send(await weather(env)); // público: só o clima de Ipatinga

      // --- tudo abaixo exige sessão ---
      const user = await verifySession(request, env);
      if (!user) return send({ error: "Sessão expirada. Faça login novamente.", code: "unauthorized" }, 401);

      if (method === "GET" && path === "/api/me") return send({ email: user.e, name: user.n, admin: await isAdmin(env, user.e), avatar: await getAvatar(env, user.e) });
      if (method === "PUT" && path === "/api/me/avatar") return reply(await putAvatar(request, env, user));
      if (method === "GET" && path === "/api/agents") return send({ agents: publicAgents() });
      if (method === "GET" && path === "/api/users") return send({ users: await usersPublic(env) });
      if (method === "POST" && path === "/api/admin/users") return reply(await adminAddUser(request, env, user));
      const am = path.match(/^\/api\/admin\/users\/([^/]{3,120})$/);
      if (am && method === "DELETE") return reply(await adminRemoveUser(env, user, decodeURIComponent(am[1])));
      if (method === "GET" && path === "/api/docs") return send(await listDocs(env, url.searchParams));
      if (method === "POST" && path === "/api/requests") return reply(await createRequest(request, env, ctx, user));
      if (method === "POST" && path === "/api/tts") return reply(await tts(request, env, user, cors));
      if (method === "GET" && path === "/api/library") return send(await listLibrary(env, url.searchParams));
      if (method === "POST" && path === "/api/projects") return reply(await createProject(request, env, user));
      if (method === "GET" && path === "/api/projects") return send(await listProjects(env, url.searchParams));

      const pm = path.match(/^\/api\/projects\/([A-Za-z0-9_-]{6,40})(?:\/(consolidate))?$/);
      if (pm) {
        const project = await getProject(env, pm[1]);
        if (!project) return send({ error: "Projeto não encontrado.", code: "not_found" }, 404);
        if (method === "GET" && !pm[2]) return send(await projectView(env, project));
        if (method === "POST" && pm[2] === "consolidate") return reply(await consolidate(env, user, project));
      }

      const m = path.match(/^\/api\/docs\/([A-Za-z0-9_-]{6,40})(?:\/(validate|approve|return|retry|run|messages|versions)(?:\/(\d{1,5}))?)?$/);
      if (m) {
        let doc = await getDoc(env, m[1]);
        if (!doc) return send({ error: "Documento não encontrado.", code: "not_found" }, 404);
        doc = await expireIfStale(env, doc);
        if (m[3] !== undefined && m[2] !== "versions") return send({ error: "Rota não encontrada.", code: "not_found" }, 404);
        if (method === "GET" && !m[2]) return send({ doc });
        if (method === "PATCH" && !m[2]) return reply(await patchDoc(request, env, user, doc));
        if (method === "GET" && m[2] === "versions" && m[3] !== undefined) return reply(await getVersion(env, doc, parseInt(m[3], 10)));
        if (method === "POST" && m[2] === "retry") return reply(await retry(env, ctx, user, doc));
        if (method === "POST" && m[2] === "run") return reply(await runRoute(env, doc));
        if (method === "POST" && m[2] === "messages") return reply(await postMessage(request, env, user, doc));
        if (method === "POST" && ["validate", "approve", "return"].includes(m[2])) return reply(await transition(request, env, user, doc, m[2]));
      }
      return send({ error: "Rota não encontrada.", code: "not_found" }, 404);
    } catch (e) {
      return send({ error: "Erro interno: " + (e && e.message ? e.message : String(e)), code: "internal" }, 500);
    }
  },
};

// ---------------------------------------------------------------- login
function normEmail(s) { return String(s || "").trim().toLowerCase(); }

// Lê o secret USERS tolerando detalhes comuns de cópia no celular:
// espaço/linha em volta, BOM, aspas curvas, e o prefixo "USERS=" coposto pelo campo .env.
// Devolve { ok, list, reason }.
function parseUsers(env) {
  let t = String(env.USERS == null ? "" : env.USERS);
  t = t.replace(/^\uFEFF/, "").trim();
  if (/^USERS\s*=/.test(t)) t = t.replace(/^USERS\s*=\s*/, "").trim();
  if ((t[0] === "\"" || t[0] === "'") && t[t.length - 1] === t[0]) t = t.slice(1, -1).trim();
  t = t.replace(/[\u201C\u201D]/g, '"').replace(/[\u2018\u2019]/g, "'");
  if (!t) return { ok: false, list: [], reason: "O secret USERS está vazio." };
  let v;
  try { v = JSON.parse(t); }
  catch (e) { return { ok: false, list: [], reason: "USERS não é um JSON válido. Gere de novo em tools/gerar-usuario.html e cole o texto inteiro (começa com [ e termina com ])." }; }
  if (!Array.isArray(v)) return { ok: false, list: [], reason: "USERS deve ser uma lista (começa com [ e termina com ])." };
  return { ok: true, list: v, reason: "" };
}

// Salt fixo do dono (ADMIN_EMAIL/ADMIN_PASSWORD): a senha fica só no segredo do Worker,
// e o hash é calculado a cada login. Não é o ideal de um salt por usuário, mas o dono
// é um só e o segredo nunca sai do Cloudflare.
const ADMIN_SALT = "cHJlZGlvLWFkbWluLXNhbHQtMDE=";

// Todas as contas: dono (segredos), lista USERS (segredo) e usuários criados no portal (KV acct:<email>).
// Cada conta: { e, n, s, i, h, role, source }. source: 'owner' | 'secret' | 'kv'.
async function listAccounts(env) {
  const map = new Map();
  if (env.ADMIN_EMAIL && env.ADMIN_PASSWORD) {
    const e = normEmail(env.ADMIN_EMAIL);
    map.set(e, { e, n: String(env.ADMIN_NAME || e.split("@")[0]), s: ADMIN_SALT, i: 10000,
      h: await pbkdf2(String(env.ADMIN_PASSWORD), ADMIN_SALT, 10000), role: "admin", source: "owner" });
  }
  for (const x of parseUsers(env).list) {
    if (!x || !x.e || !x.s || !x.h) continue;
    const e = normEmail(x.e);
    map.set(e, { e, n: String(x.n || e), s: x.s, i: x.i || 10000, h: x.h,
      role: x.role === "user" ? "user" : "admin", source: "secret" });
  }
  try {
    const r = await env.DB.list({ prefix: "acct:", limit: 1000 });
    for (const k of r.keys) {
      const raw = await env.DB.get(k.name);
      if (!raw) continue;
      let x; try { x = JSON.parse(raw); } catch (e) { continue; }
      if (!x || !x.e || !x.s || !x.h) continue;
      const e = normEmail(x.e);
      if (map.has(e) && map.get(e).source !== "kv") continue; // dono/secret têm prioridade
      map.set(e, { e, n: String(x.n || e), s: x.s, i: x.i || 10000, h: x.h,
        role: x.role === "admin" ? "admin" : "user", source: "kv" });
    }
  } catch (e) { /* KV indisponível: segue com dono/secret */ }
  return map;
}
async function findAccount(env, email) {
  const e = normEmail(email);
  return e ? (await listAccounts(env)).get(e) || null : null;
}
async function isAdmin(env, email) {
  const a = await findAccount(env, email);
  return !!a && a.role === "admin";
}
async function usersPublic(env) {
  return [...(await listAccounts(env)).values()]
    .map((a) => ({ email: a.email || a.e, name: a.n, role: a.role, removable: a.source === "kv" }))
    .sort((x, y) => x.name.localeCompare(y.name, "pt-BR"));
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const B64_RE = /^[A-Za-z0-9+/]+=*$/;

// Dono/admin cria um usuário no portal. A senha é transformada em sal+hash NO NAVEGADOR
// (mesmo cálculo de tools/gerar-usuario.html); o Worker recebe só { email, name, s, i, h }.
async function adminAddUser(request, env, user) {
  if (!(await isAdmin(env, user.e))) return [{ error: "Só o administrador pode cadastrar usuários.", code: "forbidden" }, 403];
  const body = await readJson(request);
  const email = normEmail(body.email);
  const name = String(body.name || "").trim().slice(0, 60) || email.split("@")[0];
  const s = String(body.s || ""), h = String(body.h || "");
  const i = parseInt(body.i, 10);
  if (!EMAIL_RE.test(email)) return [{ error: "E-mail inválido.", code: "bad_email" }, 400];
  if (!B64_RE.test(s) || !B64_RE.test(h) || !(i >= 10000 && i <= 1000000))
    return [{ error: "Dados de senha inválidos.", code: "bad_hash" }, 400];
  const existing = (await listAccounts(env)).get(email);
  if (existing && existing.source !== "kv")
    return [{ error: "Esse e-mail já é o dono ou está na lista fixa do servidor.", code: "reserved" }, 409];
  const makeAdmin = body.role === "admin";
  await env.DB.put("acct:" + email, JSON.stringify({ e: email, n: name, s, i, h, role: makeAdmin ? "admin" : "user" }));
  return [{ user: { email, name, role: makeAdmin ? "admin" : "user", removable: true } }, 200];
}

async function adminRemoveUser(env, user, emailRaw) {
  if (!(await isAdmin(env, user.e))) return [{ error: "Só o administrador pode remover usuários.", code: "forbidden" }, 403];
  const email = normEmail(emailRaw);
  if (email === normEmail(user.e)) return [{ error: "Você não pode remover a si mesmo.", code: "self" }, 409];
  const acc = (await listAccounts(env)).get(email);
  if (!acc) return [{ error: "Usuário não encontrado.", code: "not_found" }, 404];
  if (acc.source !== "kv") return [{ error: "Esse usuário vem dos segredos do servidor; remova pelo painel do Cloudflare.", code: "reserved" }, 409];
  await env.DB.delete("acct:" + email);
  await env.DB.delete("user:" + email); // avatar
  return [{ removed: email }, 200];
}

async function login(request, env) {
  const ip = request.headers.get("CF-Connecting-IP") || "local";
  const rlKey = "rl:login:" + ip;
  const tries = parseInt((await env.DB.get(rlKey)) || "0", 10);
  if (tries >= LOGIN_MAX_TRIES) return [{ error: "Muitas tentativas. Aguarde 15 minutos.", code: "rate_limited" }, 429];

  const body = await readJson(request);
  const email = normEmail(body.email);
  const pass = String(body.pass || "");
  const remember = body.remember === true;

  if (env.USERS) { const pu = parseUsers(env); if (!pu.ok) return [{ error: pu.reason, code: "users_invalid" }, 500]; }
  const rec = await findAccount(env, email);

  // calcula o hash mesmo se o usuário não existir (tempo de resposta uniforme)
  const salt = rec ? rec.s : ADMIN_SALT;
  const iter = rec && rec.i ? rec.i : 10000;
  const hash = await pbkdf2(pass, salt, iter);
  const ok = !!rec && email.length > 0 && pass.length > 0 && timingSafeEqual(hash, rec.h);

  if (!ok) {
    await env.DB.put(rlKey, String(tries + 1), { expirationTtl: 900 });
    return [{ error: "E-mail ou senha inválidos.", code: "invalid_login" }, 401];
  }
  await env.DB.delete(rlKey);
  const e = rec.e;
  const n = rec.n || e;
  const exp = Date.now() + (remember ? REMEMBER_DAYS * 24 : SESSION_HOURS) * 3600e3;
  const token = await signSession(env, { e, n, exp });
  return [{ token, email: e, name: n, admin: rec.role === "admin", avatar: await getAvatar(env, e), expiresAt: new Date(exp).toISOString() }, 200];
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
// n > 1 consome várias unidades de uma vez (projeto com várias partes): tudo ou nada.
async function hit(env, key, max, windowSec, n = 1) {
  const now = Math.floor(Date.now() / 1000);
  let st = null;
  try { st = JSON.parse((await env.DB.get(key)) || "null"); } catch (e) { st = null; }
  if (!st || !st.r || st.r <= now) st = { c: 0, r: now + windowSec };
  if (st.c + n > max) return false;
  st.c += n;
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
// Corta campos de texto até o JSON caber em META_MAX_BYTES (limite da metadata do KV: 1024 bytes).
function fitMeta(meta, textKeys) {
  for (let guard = 0; guard < 60 && utf8Len(JSON.stringify(meta)) > META_MAX_BYTES; guard++) {
    const k = textKeys.find((key) => typeof meta[key] === "string" && meta[key].length > 12);
    if (!k) break;
    meta[k] = meta[k].slice(0, Math.max(12, meta[k].length - 20)).trimEnd() + "…";
  }
  return meta;
}
function summary(doc) {
  return fitMeta({
    id: doc.id, title: String(doc.title || "").slice(0, 120), agent: doc.agent, docType: doc.docType,
    kind: doc.kind, output: doc.output, status: doc.status,
    createdBy: doc.createdBy, createdByName: String(doc.createdByName || "").slice(0, 60),
    createdAt: doc.createdAt, updatedAt: doc.updatedAt,
    dueDate: doc.dueDate || null, priority: doc.priority || "media",
    assignee: doc.assignee || null, assigneeName: doc.assigneeName ? String(doc.assigneeName).slice(0, 60) : null,
    version: doc.version || 1, projectId: doc.projectId || null, part: !!doc.part,
    messages: Array.isArray(doc.thread) ? doc.thread.length : 0,
  }, ["title", "createdByName", "assigneeName"]);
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

// "gerando"/"revisando" parado vira "erro" (o md anterior e o pendingRevision ficam: o retry refaz a revisão).
async function expireIfStale(env, doc) {
  if (doc.status !== "gerando" && doc.status !== "revisando") return doc;
  const age = Date.now() - Date.parse(doc.updatedAt || doc.createdAt || 0);
  if (age < STALE_MINUTES * 60e3) return doc;
  const revising = doc.status === "revisando";
  doc.status = "erro";
  doc.error = revising ? "A revisão não terminou a tempo. Tente de novo." : "A geração não terminou a tempo. Tente gerar de novo.";
  doc.updatedAt = new Date().toISOString();
  if (revising) (doc.thread = doc.thread || []).push({ role: "agent", at: doc.updatedAt, text: "Não consegui concluir a revisão: " + doc.error });
  await saveDoc(env, doc);
  return doc;
}

// Início do fluxo de aval: parecer de advogado (exceto do Coordenador) passa antes pela validação jurídica.
function flowStart(doc) {
  return doc.juridico && doc.agent !== "coord_juridico" ? "pendente_juridico" : "pendente_diretor";
}

// Grava o markdown como nova versão (ver:<id>:<v>) e atualiza doc.md/version/versions (não salva o doc).
async function addVersion(env, doc, md, by, note) {
  doc.versions = doc.versions || [];
  const v = doc.versions.length ? (doc.version || doc.versions.length) + 1 : 1;
  await env.DB.put("ver:" + doc.id + ":" + v, md);
  doc.versions.push({ v, at: new Date().toISOString(), by, note: String(note || "").slice(0, 300) });
  doc.version = v;
  doc.md = md;
  return v;
}

// Documento anterior à v3 (sem versões gravadas): registra o md atual como versão 1.
async function ensureBaseVersion(env, doc) {
  if (doc.versions && doc.versions.length) return;
  if (!doc.md) return;
  await addVersion(env, doc, doc.md, "Sistema", "Versão inicial");
}

async function clearTtsCache(env, id) {
  const r = await env.DB.list({ prefix: "tts:" + id + ":", limit: 1000 });
  for (const k of r.keys) await env.DB.delete(k.name);
}

async function getVersion(env, doc, v) {
  let md = Number.isInteger(v) && v >= 1 ? await env.DB.get("ver:" + doc.id + ":" + v) : null;
  if (md === null && v === (doc.version || 1) && doc.md) md = doc.md;
  if (md === null) return [{ error: "Versão não encontrada.", code: "not_found" }, 404];
  return [{ v, md }, 200];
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
  if (doc.status === "aprovado") await indexLibrary(env, doc); // reindexa ao reaprovar
  return [{ doc }, 200];
}

// ---------------------------------------------------------------- campos de tarefa (§12.1)
function validDate(s) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
function cleanTitle(s) {
  return String(s || "").replace(/[\\/:*?"<>|\n\r\t]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
}

// Valida dueDate/priority/assignee. partial = PATCH (só os campos enviados; null limpa prazo/responsável).
// Retorna { fields } ou { error, code }.
async function taskFields(body, env, user, partial) {
  const out = {};
  if (!partial || "dueDate" in body) {
    const d = body.dueDate;
    if (d === undefined || d === null || d === "") out.dueDate = null;
    else if (validDate(d)) out.dueDate = d;
    else return { error: "Prazo inválido (use AAAA-MM-DD).", code: "bad_due_date" };
  }
  if (!partial || "priority" in body) {
    const p = body.priority;
    if ((p === undefined || p === null || p === "") && !partial) out.priority = "media";
    else if (PRIORITIES.includes(p)) out.priority = p;
    else return { error: "Prioridade inválida (baixa, media, alta ou urgente).", code: "bad_priority" };
  }
  if (!partial || "assignee" in body) {
    const a = body.assignee;
    if (a === undefined || a === null || a === "") {
      if (partial) { out.assignee = null; out.assigneeName = null; }
      else { out.assignee = user.e; out.assigneeName = user.n; }
    } else {
      const u = typeof a === "string" ? await findAccount(env, a) : null;
      if (!u) return { error: "Responsável deve ser um usuário cadastrado.", code: "bad_assignee" };
      out.assignee = u.e; out.assigneeName = u.n;
    }
  }
  return { fields: out };
}

const FIELD_LABELS = { dueDate: "prazo", priority: "prioridade", assignee: "responsável", title: "título" };

async function patchDoc(request, env, user, doc) {
  const body = await readJson(request);
  const tf = await taskFields(body, env, user, true);
  if (tf.error) return [{ error: tf.error, code: tf.code }, 400];
  const fields = tf.fields;
  if ("title" in body) {
    const t = cleanTitle(body.title);
    if (!t) return [{ error: "Informe um título.", code: "bad_title" }, 400];
    fields.title = t;
  }
  const changed = Object.keys(FIELD_LABELS).filter((k) => k in fields && (doc[k] ?? null) !== fields[k]);
  if (!Object.keys(fields).length) return [{ error: "Nada para alterar.", code: "bad_request" }, 400];
  Object.assign(doc, fields);
  if (changed.length) {
    const now = new Date().toISOString();
    doc.updatedAt = now;
    doc.history.push({ action: "edit", by: user.n, email: user.e, at: now, note: "Alterado: " + changed.map((k) => FIELD_LABELS[k]).join(", ") });
    await saveDoc(env, doc);
    if (doc.status === "aprovado" && changed.includes("title")) await indexLibrary(env, doc);
  }
  return [{ doc }, 200];
}

// ---------------------------------------------------------------- conversa com o especialista (§12.2)
async function postMessage(request, env, user, doc) {
  if (doc.part) return [{ error: "Partes de projeto não recebem ajustes; peça o ajuste no documento consolidado.", code: "bad_status" }, 409];
  if (!REVIEW_STATUSES.includes(doc.status)) {
    return [{ error: "Só é possível pedir ajuste a documentos pendentes, devolvidos ou aprovados.", code: "bad_status" }, 409];
  }
  const body = await readJson(request);
  const text = String(body.text || "").trim();
  if (!text || text.length > MSG_MAX_CHARS) return [{ error: "Escreva o pedido de ajuste (até " + MSG_MAX_CHARS + " caracteres).", code: "bad_text" }, 400];
  if (!(await hit(env, "rl:gen:" + user.e, GEN_MAX_PER_HOUR, 3600))) {
    return [{ error: "Limite de gerações e revisões por hora atingido. Tente mais tarde.", code: "rate_limited" }, 429];
  }
  const now = new Date().toISOString();
  await ensureBaseVersion(env, doc);
  if (doc.status === "aprovado") {
    // revisar um aprovado reabre o fluxo: sai da biblioteca até o novo aval
    doc.history.push({ action: "reopen", by: user.n, email: user.e, at: now });
    delete doc.approvedBy; delete doc.approvedByEmail; delete doc.approvedAt;
    await env.DB.delete("lib:" + doc.id);
  }
  doc.thread = doc.thread || [];
  doc.thread.push({ role: "user", by: user.e, byName: user.n, at: now, text, version: doc.version || 1 });
  doc.status = "revisando";
  doc.pendingRevision = true;
  delete doc.error;
  doc.updatedAt = now;
  doc.history.push({ action: "message", by: user.n, email: user.e, at: now });
  await saveDoc(env, doc);
  return [{ doc }, 200];
}

// Separa a resposta da revisão: documento antes de "===RESUMO===", resumo do que mudou depois.
function splitRevision(text) {
  const m = REVISION_MARK_RE.exec(text);
  if (!m) return { md: text.trim(), summary: "" };
  return { md: text.slice(0, m.index).trim(), summary: text.slice(m.index + m[0].length).trim().slice(0, 2000) };
}

// ---------------------------------------------------------------- pedidos (geração assíncrona)
function publicAgents() {
  return Object.entries(AGENTS).map(([id, a]) => ({ id, name: a.name, floor: a.floor, sector: a.sector }));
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

// Monta o registro de um documento novo (status "gerando"). Não grava.
function newDocRecord(user, f) {
  const now = new Date().toISOString();
  const agent = AGENTS[f.agent];
  const doc = {
    id: f.id || newId(),
    title: f.title,
    agent: f.agent, docType: f.docType, kind: f.kind || "documento", output: f.output, desc: f.desc, md: "",
    juridico: agent.floor === 1,
    attachments: f.attachments || [],
    status: "gerando",
    dueDate: f.dueDate || null, priority: f.priority || "media",
    assignee: f.assignee || null, assigneeName: f.assigneeName || null,
    version: 1, versions: [], thread: [],
    createdBy: user.e, createdByName: user.n, createdAt: now, updatedAt: now,
    history: [{ action: "request", by: user.n, email: user.e, at: now }],
  };
  if (f.attKey) doc.attKey = f.attKey;
  if (f.projectId) doc.projectId = f.projectId;
  if (f.part) doc.part = true;
  if (f.consolidates) doc.consolidates = f.consolidates;
  if (f.templateId) { doc.templateId = f.templateId; doc.templateTitle = f.templateTitle; doc.templateVersion = f.templateVersion; }
  return doc;
}

const RATE_MSG = { error: "Limite de gerações e revisões por hora atingido. Tente mais tarde.", code: "rate_limited" };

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
  const tf = await taskFields(body, env, user, false);
  if (tf.error) return [{ error: tf.error, code: tf.code }, 400];
  let template = null;
  if (body.templateId !== undefined && body.templateId !== null && body.templateId !== "") {
    const tid = String(body.templateId);
    const t = /^[A-Za-z0-9_-]{6,40}$/.test(tid) ? await getDoc(env, tid) : null;
    if (!t || t.status !== "aprovado" || t.part || !t.md) {
      return [{ error: "O modelo escolhido não existe ou não está aprovado.", code: "bad_template" }, 400];
    }
    template = t;
  }
  const att = validateAttachments(body.attachments);
  if (att.error) return [{ error: att.error, code: "bad_attachment" }, 400];

  if (!(await hit(env, "rl:gen:" + user.e, GEN_MAX_PER_HOUR, 3600))) return [RATE_MSG, 429];

  const prefix = kind === "pesquisa" ? "PESQUISA" : docType.toUpperCase();
  const doc = newDocRecord(user, {
    title: cleanTitle(prefix + " - " + desc.slice(0, 60)),
    agent: agentId, docType, kind, output, desc,
    attachments: att.list.map((a) => ({ name: a.name, mediaType: a.mediaType, size: a.size })),
    ...tf.fields,
    templateId: template ? template.id : null,
    templateTitle: template ? template.title : null,
    templateVersion: template ? template.version || 1 : null,
  });
  if (att.list.length) {
    await env.DB.put("att:" + doc.id, JSON.stringify(att.list.map(({ name, mediaType, data }) => ({ name, mediaType, data }))), { expirationTtl: 7 * 86400 });
  }
  await saveDoc(env, doc);
  // a geração roda em POST /api/docs/:id/run (ver runRoute): waitUntil só dura ~30 s após a resposta
  return [{ doc }, 200];
}

// erro → gerando (geração) ou erro → revisando (revisão que falhou: refaz o mesmo pedido de ajuste)
async function retry(env, ctx, user, doc) {
  if (doc.status !== "erro") return [{ error: "Só é possível gerar de novo um documento com erro.", code: "bad_status" }, 409];
  if (doc.kind === "pesquisa" && env.ENABLE_WEB_SEARCH !== "1" && !doc.pendingRevision) {
    return [{ error: "A pesquisa na web não está habilitada neste servidor.", code: "search_off" }, 400];
  }
  if (!(await hit(env, "rl:gen:" + user.e, GEN_MAX_PER_HOUR, 3600))) return [RATE_MSG, 429];
  const now = new Date().toISOString();
  doc.status = doc.pendingRevision ? "revisando" : "gerando";
  delete doc.error;
  doc.updatedAt = now;
  doc.history.push({ action: "retry", by: user.n, email: user.e, at: now });
  await saveDoc(env, doc);
  return [{ doc }, 200];
}

// Executa a geração (ou a revisão) dentro desta requisição, que o navegador mantém aberta (sem o limite
// do waitUntil). Trava em KV evita duas execuções simultâneas do mesmo documento; se a aba fechar no meio,
// o documento fica "gerando"/"revisando" e vira "erro" após STALE_MINUTES, liberando o "Tentar de novo".
async function runRoute(env, doc) {
  if (doc.status !== "gerando" && doc.status !== "revisando") return [{ doc }, 200];
  const lockKey = "run:" + doc.id;
  if (await env.DB.get(lockKey)) return [{ doc, running: true }, 202];
  await env.DB.put(lockKey, "1", { expirationTtl: STALE_MINUTES * 60 });
  try {
    if (doc.status === "revisando") await runRevision(env, doc.id);
    else await runGeneration(env, doc.id);
  } finally { await env.DB.delete(lockKey); }
  return [{ doc: await getDoc(env, doc.id) }, 200];
}

function defer(ctx, promise) {
  const p = promise.catch(() => {});
  if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(p);
}

const PART_RULE = "ESTE PEDIDO FAZ PARTE DE UM PROJETO COM VÁRIOS ESPECIALISTAS: contribua com a perspectiva do seu papel; outra etapa vai consolidar as contribuições em um documento único. Não tente cobrir as áreas dos outros especialistas.";
const TEMPLATE_RULE = "Use a estrutura e o nível de detalhe deste documento aprovado como referência; não copie dados que não se apliquem ao novo pedido.";
const CONSOLIDATE_RULE = "CONSOLIDAÇÃO: as contribuições dos especialistas estão acima, cada uma identificada pelo especialista que a escreveu. Produza um documento único e coerente, sem contradições entre as seções, citando em cada seção qual especialista contribuiu (por exemplo: \"Contribuição: Adv. Contratual\"). Onde as partes divergirem, registre a divergência e a recomendação; não invente dados que as partes não trazem.";

// extras: { template: { title, md } | null, parts: [{ agent, name, md }] | null }
function buildPrompt(doc, attachments, extras = {}) {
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
  if (extras.template) {
    content.push({
      type: "text",
      text: 'Documento modelo (aprovado) "' + extras.template.title + '":\n<modelo>\n' + extras.template.md + "\n</modelo>\n\n" + TEMPLATE_RULE,
    });
  }
  if (extras.parts && extras.parts.length) {
    content.push({
      type: "text",
      text: "Contribuições dos especialistas do projeto:\n\n" + extras.parts.map((p) =>
        '<parte especialista="' + p.name + '" id="' + p.agent + '">\n' + p.md + "\n</parte>").join("\n\n"),
    });
  }
  const what = doc.kind === "pesquisa"
    ? "uma pesquisa estruturada (" + DOC_STRUCT[doc.docType] + ")"
    : DOC_STRUCT[doc.docType];
  content.push({
    type: "text",
    text: "Produza, em português do Brasil, " + what +
      (attachments.length ? "\n\nUse os anexos acima como base; não invente o que eles não trazem." : "") +
      (doc.part ? "\n\n" + PART_RULE : "") +
      (extras.parts && extras.parts.length ? "\n\n" + CONSOLIDATE_RULE : "") +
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
async function callModel(env, doc, system, messages, withSearch) {
  const payload = {
    model: env.MODEL || DEFAULT_MODEL,
    max_tokens: 16000,
    output_config: { effort: "medium" },
    fallbacks: "default",
    system,
    messages,
  };
  if (withSearch) payload.tools = [{ type: "web_search_20260209", name: "web_search", max_uses: 5 }];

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

// Carrega o que o prompt original precisa: anexos (do pedido ou do projeto), modelo e partes (consolidação).
// strict: anexos expirados viram erro (geração); na revisão, o md atual já reflete os anexos.
async function loadPromptInputs(env, doc, strict) {
  let attachments = [];
  if (doc.attachments && doc.attachments.length) {
    try { attachments = JSON.parse((await env.DB.get(doc.attKey || "att:" + doc.id)) || "[]"); } catch (e) { attachments = []; }
    if (attachments.length !== doc.attachments.length) {
      if (strict) throw new Error("Os anexos deste pedido expiraram. Faça um novo pedido com os arquivos.");
      attachments = [];
    }
  }
  const extras = {};
  if (doc.templateId) {
    const t = await getDoc(env, doc.templateId);
    if (t) {
      let md = doc.templateVersion ? await env.DB.get("ver:" + t.id + ":" + doc.templateVersion) : null;
      if (md === null) md = t.md || "";
      if (md) extras.template = { title: t.title, md: md.slice(0, TEMPLATE_MAX_CHARS) };
    }
  }
  if (doc.consolidates && doc.consolidates.length) {
    extras.parts = [];
    for (const pid of doc.consolidates) {
      const p = await getDoc(env, pid);
      if (!p || !p.md) {
        if (strict) throw new Error("Uma das partes do projeto não está disponível para a consolidação.");
        continue;
      }
      extras.parts.push({ agent: p.agent, name: AGENTS[p.agent] ? AGENTS[p.agent].name : p.agent, md: p.md.slice(0, PART_MAX_CHARS) });
    }
  }
  return { attachments, extras };
}

async function runGeneration(env, id) {
  const start = await getDoc(env, id);
  if (!start || start.status !== "gerando") return;
  let result = null, error = null;
  try {
    const { attachments, extras } = await loadPromptInputs(env, start, true);
    const { system, content } = buildPrompt(start, attachments, extras);
    result = await callModel(env, start, system, [{ role: "user", content }], start.kind === "pesquisa");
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
    await addVersion(env, doc, result.md, "Sistema", doc.versions && doc.versions.length ? "Gerado de novo" : "Versão inicial");
    doc.truncated = result.truncated;
    doc.model = result.model;
    if (doc.kind === "pesquisa") doc.sources = result.sources;
    delete doc.error;
    // parte de projeto não passa por aval: fica "concluido" até a consolidação
    doc.status = doc.part ? "concluido" : flowStart(doc);
    doc.history.push({ action: "generate", by: "Sistema", at: now });
  }
  await saveDoc(env, doc);
  if (doc.projectId) await touchProject(env, doc.projectId);
}

// Revisão (§12.2): mesmo system do especialista; conversa = pedido original, md atual, pedido de ajuste.
async function runRevision(env, id) {
  const start = await getDoc(env, id);
  if (!start || start.status !== "revisando" || !start.pendingRevision) return;
  const ask = [...(start.thread || [])].reverse().find((m) => m.role === "user");
  let result = null, error = null;
  try {
    if (!ask) throw new Error("Não há pedido de ajuste para revisar.");
    if (!start.md) throw new Error("O documento ainda não tem conteúdo para revisar.");
    const { attachments, extras } = await loadPromptInputs(env, start, false);
    const { system, content } = buildPrompt(start, attachments, extras);
    const messages = [
      { role: "user", content },
      { role: "assistant", content: start.md },
      {
        role: "user",
        content: "Pedido de ajuste de " + (ask.byName || "usuário") + ":\n<ajuste>\n" + ask.text + "\n</ajuste>\n\n" +
          "Entregue o DOCUMENTO COMPLETO revisado em Markdown (não só os trechos alterados), aplicando o ajuste e mantendo as REGRAS (inclusive a linha de Status de RASCUNHO e a seção \"Avaliação crítica\"). " +
          "Depois do documento, escreva uma linha contendo apenas ===RESUMO=== e, abaixo dela, de 1 a 3 tópicos curtos dizendo o que mudou.",
      },
    ];
    const r = await callModel(env, start, system, messages, start.kind === "pesquisa" && env.ENABLE_WEB_SEARCH === "1");
    const parts = splitRevision(r.md);
    if (!parts.md) throw new Error("A IA não retornou o documento revisado.");
    result = { ...r, md: parts.md, summary: parts.summary };
  } catch (e) {
    error = (e && e.message) || String(e);
  }

  const doc = (await getDoc(env, id)) || start;
  if (doc.status !== "revisando") return;
  const now = new Date().toISOString();
  doc.updatedAt = now;
  doc.thread = doc.thread || [];
  if (error) {
    // md anterior preservado; pendingRevision continua true para o "Tentar de novo" refazer a revisão
    doc.status = "erro";
    doc.error = error.slice(0, 500);
    doc.thread.push({ role: "agent", at: now, text: "Não consegui concluir a revisão: " + doc.error });
    doc.history.push({ action: "error", by: "Sistema", at: now, note: doc.error });
  } else {
    await ensureBaseVersion(env, doc);
    const firstLine = (result.summary.split(/\r?\n/).find((l) => l.trim()) || "").replace(/^\s*([-*+]|\d+[.)])\s+/, "");
    const v = await addVersion(env, doc, result.md, ask && ask.byName ? ask.byName : "Sistema", firstLine || "Revisão");
    doc.truncated = result.truncated;
    doc.model = result.model;
    if (doc.kind === "pesquisa" && result.sources.length) doc.sources = result.sources;
    doc.thread.push({ role: "agent", at: now, text: result.summary || "Documento revisado conforme o pedido.", version: v });
    doc.pendingRevision = false;
    delete doc.error;
    doc.status = flowStart(doc); // volta ao início do fluxo de aval
    doc.history.push({ action: "revise", by: "Sistema", at: now, note: "Versão " + v });
    await clearTtsCache(env, doc.id);
  }
  await saveDoc(env, doc);
}

// ---------------------------------------------------------------- projetos (§12.3)
function projectMeta(p) {
  return fitMeta({
    id: p.id, title: String(p.title || "").slice(0, 120), agents: p.agents, consolidator: p.consolidator,
    docType: p.docType, output: p.output, partIds: p.partIds, consolidatedId: p.consolidatedId || null,
    dueDate: p.dueDate || null, priority: p.priority || "media", assignee: p.assignee || null,
    createdBy: p.createdBy, createdByName: String(p.createdByName || "").slice(0, 60),
    createdAt: p.createdAt, updatedAt: p.updatedAt,
  }, ["title", "createdByName"]);
}
async function saveProject(env, p) {
  await env.DB.put("proj:" + p.id, JSON.stringify(p), { metadata: projectMeta(p) });
}
async function getProject(env, id) {
  const raw = await env.DB.get("proj:" + id);
  return raw ? JSON.parse(raw) : null;
}
async function touchProject(env, id) {
  const p = await getProject(env, id);
  if (!p) return;
  p.updatedAt = new Date().toISOString();
  await saveProject(env, p);
}

async function createProject(request, env, user) {
  const body = await readJson(request);
  const desc = String(body.desc || "").trim().slice(0, 8000);
  if (!desc) return [{ error: "Descreva a solicitação.", code: "desc_required" }, 400];
  const raw = Array.isArray(body.agents) ? body.agents.map(String) : [];
  const agents = [...new Set(raw)];
  if (agents.length !== raw.length || agents.length < PROJECT_MIN_AGENTS || agents.length > PROJECT_MAX_AGENTS ||
      agents.some((a) => !AGENTS[a] || a === "diretor")) {
    return [{ error: "Escolha de " + PROJECT_MIN_AGENTS + " a " + PROJECT_MAX_AGENTS + " especialistas diferentes (o Diretor não entra).", code: "bad_agents" }, 400];
  }
  const docType = DOC_STRUCT[body.docType] ? body.docType : "rel";
  const output = OUTPUTS.includes(body.output) ? body.output : "word";
  const tf = await taskFields(body, env, user, false);
  if (tf.error) return [{ error: tf.error, code: tf.code }, 400];
  const att = validateAttachments(body.attachments);
  if (att.error) return [{ error: att.error, code: "bad_attachment" }, 400];
  if (!(await hit(env, "rl:gen:" + user.e, GEN_MAX_PER_HOUR, 3600, agents.length))) return [RATE_MSG, 429];

  const id = newId();
  const now = new Date().toISOString();
  const title = cleanTitle(body.title) || cleanTitle(docType.toUpperCase() + " - " + desc.slice(0, 60));
  const attMeta = att.list.map((a) => ({ name: a.name, mediaType: a.mediaType, size: a.size }));
  const attKey = attMeta.length ? "att:" + id : null;
  if (attKey) {
    await env.DB.put(attKey, JSON.stringify(att.list.map(({ name, mediaType, data }) => ({ name, mediaType, data }))), { expirationTtl: 7 * 86400 });
  }
  const parts = [];
  for (const a of agents) {
    const doc = newDocRecord(user, {
      title: cleanTitle(title.slice(0, 90) + " — parte " + AGENTS[a].name),
      agent: a, docType, kind: "documento", output, desc,
      attachments: attMeta, attKey, projectId: id, part: true, ...tf.fields,
    });
    await saveDoc(env, doc);
    parts.push(doc);
  }
  const project = {
    id, title, desc, agents, docType, output,
    consolidator: agents.some((a) => AGENTS[a].floor === 1) ? "coord_juridico" : agents[0],
    attachments: attMeta, partIds: parts.map((d) => d.id), consolidatedId: null,
    ...tf.fields,
    createdBy: user.e, createdByName: user.n, createdAt: now, updatedAt: now,
  };
  await saveProject(env, project);
  return [{ project, parts }, 200];
}

async function listProjects(env, params) {
  let cursor = params.get("cursor") || undefined;
  const r = await env.DB.list({ prefix: "proj:", limit: PAGE_SIZE, cursor });
  const projects = r.keys.map((k) => k.metadata).filter(Boolean);
  return { projects, cursor: r.list_complete ? null : r.cursor || null };
}

async function projectDocs(env, project) {
  const parts = [];
  for (const id of project.partIds) {
    const d = await getDoc(env, id);
    if (d) parts.push(await expireIfStale(env, d));
  }
  let consolidated = project.consolidatedId ? await getDoc(env, project.consolidatedId) : null;
  if (consolidated) consolidated = await expireIfStale(env, consolidated);
  return { parts, consolidated };
}

async function projectView(env, project) {
  const { parts, consolidated } = await projectDocs(env, project);
  return { project, parts: parts.map(summary), consolidated: consolidated ? summary(consolidated) : null };
}

async function consolidate(env, user, project) {
  const { parts, consolidated } = await projectDocs(env, project);
  if (consolidated) return [{ project, doc: consolidated }, 200]; // idempotente
  if (parts.length !== project.partIds.length || parts.some((d) => d.status !== "concluido")) {
    return [{ error: "Aguarde todas as partes do projeto ficarem concluídas.", code: "parts_pending" }, 409];
  }
  const lockKey = "cons:" + project.id;
  if (await env.DB.get(lockKey)) return [{ error: "A consolidação já está sendo criada. Tente de novo em instantes.", code: "busy" }, 409];
  await env.DB.put(lockKey, "1", { expirationTtl: 60 });
  try {
    const fresh = (await getProject(env, project.id)) || project; // outra chamada pode ter acabado de criar
    if (fresh.consolidatedId) {
      const d = await getDoc(env, fresh.consolidatedId);
      if (d) return [{ project: fresh, doc: d }, 200];
    }
    if (!(await hit(env, "rl:gen:" + user.e, GEN_MAX_PER_HOUR, 3600))) return [RATE_MSG, 429];
    const doc = newDocRecord(user, {
      title: fresh.title, agent: fresh.consolidator, docType: fresh.docType, kind: "documento", output: fresh.output,
      desc: fresh.desc, attachments: [], projectId: fresh.id, consolidates: fresh.partIds,
      dueDate: fresh.dueDate, priority: fresh.priority, assignee: fresh.assignee, assigneeName: fresh.assigneeName,
    });
    doc.history[0].action = "consolidate";
    await saveDoc(env, doc);
    fresh.consolidatedId = doc.id;
    fresh.updatedAt = doc.createdAt;
    await saveProject(env, fresh);
    return [{ project: fresh, doc }, 200];
  } finally {
    await env.DB.delete(lockKey);
  }
}

// ---------------------------------------------------------------- biblioteca (§12.4)
// Normaliza sem acentos e em minúsculas, guardando para cada caractere normalizado a posição no original.
function normMap(s) {
  let n = "";
  const map = [];
  let i = 0;
  for (const ch of String(s || "")) {
    const k = ch.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    n += k;
    for (let j = 0; j < k.length; j++) map.push(i);
    i += ch.length;
  }
  return { n, map };
}
function normalizeText(s) { return normMap(s).n; }

async function indexLibrary(env, doc) {
  if (doc.part || doc.status !== "aprovado") return;
  const t = [doc.title, doc.desc, plainText(doc.md)].filter(Boolean).join("\n").slice(0, 300000);
  const agent = AGENTS[doc.agent] || {};
  const meta = fitMeta({
    id: doc.id, title: String(doc.title || "").slice(0, 120), agent: doc.agent, sector: agent.sector || null,
    docType: doc.docType, approvedAt: doc.approvedAt || null,
    approvedByName: doc.approvedBy ? String(doc.approvedBy).slice(0, 60) : null,
  }, ["title", "approvedByName"]);
  await env.DB.put("lib:" + doc.id, JSON.stringify({ n: normalizeText(t), t }), { metadata: meta });
}

// Trecho de ~SNIPPET_CHARS caracteres do texto original em volta do termo (ou o início, sem termo).
function makeSnippet(t, term) {
  const flat = String(t || "");
  let start = 0, end = Math.min(flat.length, SNIPPET_CHARS);
  if (term) {
    const { n, map } = normMap(flat);
    const idx = n.indexOf(term);
    if (idx >= 0) {
      const a = map[idx];
      const b = (map[idx + term.length - 1] ?? a) + 1;
      start = Math.max(0, a - Math.floor((SNIPPET_CHARS - (b - a)) / 2));
      end = Math.min(flat.length, start + SNIPPET_CHARS);
      start = Math.max(0, end - SNIPPET_CHARS);
    }
  }
  const body = flat.slice(start, end).replace(/\s+/g, " ").trim();
  return (start > 0 ? "…" : "") + body + (end < flat.length ? "…" : "");
}

async function listLibrary(env, params) {
  const terms = normalizeText(params.get("q") || "").split(/\s+/).filter(Boolean).slice(0, 8);
  const sector = params.get("sector") || "";
  const docType = params.get("docType") || "";
  let cursor = params.get("cursor") || undefined;
  const items = [];
  for (let round = 0; round < 20; round++) {
    const r = await env.DB.list({ prefix: "lib:", limit: LIB_PAGE_SIZE - items.length, cursor });
    for (const k of r.keys) {
      const md = k.metadata;
      if (!md || (sector && md.sector !== sector) || (docType && md.docType !== docType)) continue;
      let entry = null;
      try { entry = JSON.parse((await env.DB.get(k.name)) || "null"); } catch (e) { entry = null; }
      if (!entry) continue;
      if (terms.length && !terms.every((w) => entry.n.includes(w))) continue;
      items.push({ ...md, snippet: makeSnippet(entry.t, terms[0]) });
    }
    cursor = r.list_complete ? null : r.cursor || null;
    if (!cursor || items.length >= LIB_PAGE_SIZE) break;
  }
  return { items, cursor: cursor || null };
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
// Clima de Ipatinga-MG via Open-Meteo (gratuito, sem chave). Cache de 10 min no KV.
// Mapeia o código WMO para uma condição simples que o letreiro e a fachada entendem.
const WMO = {
  0: ["limpo", "Céu limpo"], 1: ["limpo", "Predomínio de sol"], 2: ["nuvens", "Parcialmente nublado"], 3: ["nublado", "Nublado"],
  45: ["neblina", "Neblina"], 48: ["neblina", "Neblina"],
  51: ["garoa", "Garoa"], 53: ["garoa", "Garoa"], 55: ["garoa", "Garoa"], 56: ["garoa", "Garoa"], 57: ["garoa", "Garoa"],
  61: ["chuva", "Chuva fraca"], 63: ["chuva", "Chuva"], 65: ["chuva_forte", "Chuva forte"],
  66: ["chuva", "Chuva"], 67: ["chuva_forte", "Chuva forte"],
  71: ["neve", "Neve"], 73: ["neve", "Neve"], 75: ["neve", "Neve forte"], 77: ["neve", "Neve"],
  80: ["chuva", "Pancadas de chuva"], 81: ["chuva", "Pancadas de chuva"], 82: ["chuva_forte", "Chuva forte"],
  85: ["neve", "Neve"], 86: ["neve", "Neve"],
  95: ["tempestade", "Tempestade"], 96: ["tempestade", "Tempestade com granizo"], 99: ["tempestade", "Tempestade com granizo"],
};
async function weather(env) {
  const key = "weather:ipatinga";
  try { const c = await env.DB.get(key); if (c) return JSON.parse(c); } catch (e) {}
  const url = "https://api.open-meteo.com/v1/forecast?latitude=-19.4683&longitude=-42.5369"
    + "&current=temperature_2m,weather_code,is_day&timezone=America%2FSao_Paulo";
  let out = { name: "Ipatinga", ok: false };
  try {
    const r = await fetch(url, { headers: { accept: "application/json" } });
    if (r.ok) {
      const d = await r.json();
      const cur = d && d.current;
      if (cur && typeof cur.temperature_2m === "number") {
        const [cond, label] = WMO[cur.weather_code] || ["nuvens", "Tempo instável"];
        out = { name: "Ipatinga", ok: true, tempC: Math.round(cur.temperature_2m),
          code: cur.weather_code, isDay: cur.is_day === 1, cond, label };
      }
    }
  } catch (e) { /* rede indisponível: devolve ok:false, o site cai no relógio simples */ }
  try { if (out.ok) await env.DB.put(key, JSON.stringify(out), { expirationTtl: 600 }); } catch (e) {}
  return out;
}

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
