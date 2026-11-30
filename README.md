# Prédio — Logística, Suprimentos & Planejamento Integrado

Portal com login onde a equipe trabalha num prédio 3D. Cada especialista é um agente de IA que gera documentos, e todo documento passa por aval antes do download.

| Andar | Quem fica lá |
|---|---|
| **Cobertura · Diretoria** | Diretor (aval final de todos os documentos) |
| **1º andar · Jurídico** | Coordenador Jurídico + 5 advogados (Contratual, Trabalhista, Tributário, Societário & Compliance, Ambiental) |
| **Térreo · Equipe** | 15 especialistas de Suprimentos, Logística, Planejamento, Custos, Técnico & Qualidade |

**Fluxo:** gerar documento → (parecer de advogado: validação do Coordenador Jurídico) → aval do Diretor → download em Word / PDF / Excel / PowerPoint / HTML.
Até 3 pessoas, todas com acesso total: qualquer uma pode gerar, validar, dar aval ou devolver. O histórico registra quem fez cada passo.

## Arquivos

- **`index.html`** — o site (GitHub Pages). Login, prédio 3D, painel de documentos e download.
- **`worker.js`** — backend (Cloudflare Worker): login, sessões, documentos (KV) e chamada à IA. **A chave da API fica só aqui.**
- **`tools/gerar-usuario.html`** — gera os usuários e senhas (com hash) sem que a senha saia do seu navegador.

---

## 1. Backend (Cloudflare Worker) — grátis

1. Em https://dash.cloudflare.com → **Workers & Pages → Create → Worker**, nome ex.: `predio-ia` → **Deploy**.
2. **Edit code**: apague o exemplo, cole todo o `worker.js` → **Deploy**.
3. **Banco de documentos (KV):** em **Storage & Databases → KV → Create**, nome `predio-docs`. Depois, no Worker: **Settings → Bindings → Add → KV namespace**, *Variable name* = `DB`, namespace = `predio-docs`.
4. **Usuários:** abra `tools/gerar-usuario.html` no navegador (duplo clique no arquivo), cadastre as até 3 pessoas e copie o resultado.
5. No Worker, **Settings → Variables and Secrets**, adicione:

| Nome | Tipo | Valor |
|---|---|---|
| `ANTHROPIC_API_KEY` | Secret | sua chave da API Anthropic |
| `SESSION_SECRET` | Secret | um texto aleatório longo (ex.: 40+ caracteres) |
| `USERS` | Secret | o JSON copiado do passo 4 |
| `ALLOW_ORIGIN` | Text | `https://SEU-USUARIO.github.io` (restringe quem pode chamar o Worker) |
| `MODEL` | Text | opcional — padrão `claude-opus-5-5` |

6. Copie a URL do Worker (ex.: `https://predio-ia.SEU-SUBDOMINIO.workers.dev`).

## 2. Site (GitHub Pages)

1. No repositório: **Settings → Pages → Deploy from a branch**, branch `main`, pasta `/ (root)` → **Save**.
2. Opcional: em `index.html`, preencha `const DEFAULT_BACKEND = 'https://...workers.dev';` para ninguém precisar digitar a URL no login.
3. Abra o site, informe a URL do Worker em **Servidor** (só na primeira vez) e entre com usuário e senha.

## Trocar ou incluir pessoas

Gere de novo a lista em `tools/gerar-usuario.html` e substitua o secret `USERS`. Para derrubar todas as sessões abertas, troque o `SESSION_SECRET`.

## Instruções dos agentes

Os perfis ficam no topo do `worker.js` (`PROJECT_CONTEXT`, `JURIDICO_CONTEXT` e `AGENTS`). É ali que entram as instruções do Projeto no claude.ai. Depois de editar, faça **Deploy** de novo no Cloudflare.

## Observações

- **Custo:** cada geração consome tokens da sua conta da API Anthropic (Claude Opus 5.5: US$ 4 por milhão de tokens de entrada e US$ 20 por milhão de saída).
- **Rascunho:** documentos saem como `RASCUNHO — pendente de validação e aval do Diretor`, com `[a preencher]` onde falta dado. No arquivo baixado após o aval, essa linha vira `APROVADO — aval de <nome> em <data> (registrado no portal)`.
- **Segurança:** senhas guardadas só como hash (PBKDF2); sessão expira em 12 h; após 8 senhas erradas o IP fica bloqueado por 15 min. Se a chave da API vazar, revogue em https://console.anthropic.com.
- **3D:** carregado de CDN. Se não carregar, login e documentos continuam funcionando.
