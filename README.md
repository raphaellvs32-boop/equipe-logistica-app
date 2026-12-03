# Prédio — Logística, Suprimentos & Planejamento Integrado

Portal com login onde a equipe trabalha num prédio em pixel art, visto de cima (o 3D segue disponível como opção beta). Cada especialista é um agente de IA que gera documentos, pesquisas, áudios e vídeos, e todo trabalho passa por aval antes do download.

| Andar | Setores |
|---|---|
| **Cobertura** | Diretoria (aval final), sala de reunião, lounge e letreiro neon com hora e data |
| **2º andar** | Planejamento & Dados, Financeiro & Custos, Técnico & Qualidade, Comunicação & Documentação |
| **1º andar** | Jurídico: Coordenador + 5 advogados (validam pareceres antes do Diretor) |
| **Térreo** | Portaria, sala da equipe (mesas das 3 pessoas), Suprimentos & Compras e Logística |

**Fluxo:** pedido na guia lateral → o especialista gera em segundo plano ("Gerando…") → parecer de advogado passa pelo Coordenador Jurídico → aval do Diretor → download em Word, Excel, PowerPoint, HTML, PDF, áudio (MP3) ou vídeo (WebM com slides narrados).
Até 3 pessoas, todas com acesso total. Quem aprova o próprio documento precisa confirmar, e o histórico registra "(autoaprovado)".

## Estrutura

| Caminho | Conteúdo |
|---|---|
| `index.html`, `css/`, `js/app.js`, `js/api.js`, `js/ui/` | Interface: login, criação de personagem, configurações, guia lateral, visualizador |
| `js/scene/pixel/` | Prédio em pixel art — visual padrão (`engine.js`, `layout.js`, `sprites.js`); a fonte VT323 fica em `vendor/fonts/` |
| `js/scene/` | Prédio 3D (beta, em Configurações → Visual do prédio): `engine.js`, `building.js`, `props.js`, `nav.js`, `neon.js`, personagens (`characters.js`, `life.js`) |
| `js/markdown.js`, `js/export/` | Conversão e exportação dos documentos |
| `js/config.js` | Andares, setores, especialistas e aparência de cada um |
| `vendor/` | Bibliotecas com versão fixa (three.js, docx, xlsx, pptxgenjs), sem depender de CDN |
| `worker.js` | Backend (Cloudflare Worker): login, documentos, IA e voz. **As chaves ficam só aqui.** |
| `tools/gerar-usuario.html` | Alternativa para gerar o secret `USERS` (opcional; o dono usa `ADMIN_EMAIL`/`ADMIN_PASSWORD`) |
| `docs/ARQUITETURA.md` | Contratos entre os módulos e a API |
| `tests/` | Testes de cada parte |

## 1. Backend (Cloudflare Worker) — plano grátis

1. https://dash.cloudflare.com → **Workers & Pages → Create → Worker**, nome ex.: `predio-ia` → **Deploy** → **Edit code**: cole todo o `worker.js` → **Deploy**.
2. **KV:** **Storage & Databases → KV → Create** (`predio-docs`). No Worker: **Settings → Bindings → Add → KV namespace**, *Variable name* = `DB`.
3. **Dono:** você entra com `ADMIN_EMAIL` + `ADMIN_PASSWORD` (abaixo). Os demais usuários são cadastrados **dentro do portal**, em Configurações → Equipe (usuários). O arquivo `tools/gerar-usuario.html` e o secret `USERS` seguem funcionando como alternativa, mas não são necessários.
4. Em **Settings → Variables and Secrets**:

| Nome | Tipo | Valor |
|---|---|---|
| `ANTHROPIC_API_KEY` | Secret | chave da API Anthropic (obrigatória) |
| `SESSION_SECRET` | Secret | texto aleatório longo, 40+ caracteres (obrigatório) |
| `ADMIN_EMAIL` | Secret | seu e-mail de dono (obrigatório) |
| `ADMIN_PASSWORD` | Secret | sua senha de dono, 10+ caracteres (obrigatório) |
| `ADMIN_NAME` | Secret | seu nome exibido (opcional) |
| `ALLOW_ORIGIN` | Text | endereço do site, ex.: `https://equipe-logistica-app.pages.dev` (recomendado) |
| `MODEL` | Text | opcional; padrão `claude-opus-5-5` |
| `ENABLE_WEB_SEARCH` | Text | `1` libera "Pesquisa na web" (cada busca tem custo extra na API) |
| `TTS_API_KEY` | Secret | chave do Google Cloud Text-to-Speech; sem ela, áudio fica indisponível e o vídeo sai sem narração |
| `TTS_VOICE` | Text | opcional; padrão `pt-BR-Neural2-B` |

5. Copie a URL do Worker (ex.: `https://predio-ia.SEU-SUBDOMINIO.workers.dev`).

## 2. Site (Cloudflare Pages — funciona com repositório privado, grátis)

1. No Cloudflare: **Workers & Pages → Create → Pages → Connect to Git**, autorize o GitHub e escolha o repositório `equipe-logistica-app`.
2. **Production branch:** `main` · **Framework preset:** None · **Build command:** (vazio) · **Build output directory:** `/` → **Save and Deploy**.
3. O site fica em `https://equipe-logistica-app.pages.dev` (ou nome parecido) e se atualiza sozinho a cada mudança na `main`. Use esse endereço no `ALLOW_ORIGIN` do Worker.

> GitHub Pages também serve, mas só com o repositório público ou num plano pago do GitHub.
2. Opcional: em `js/config.js`, preencha `DEFAULT_BACKEND` com a URL do Worker.
3. Abra o site, informe a URL do Worker em **Servidor** (só na primeira vez) e entre com e-mail e senha. No primeiro acesso, cada pessoa cria o seu personagem.

## Instruções dos agentes

Os perfis ficam num bloco único no topo do `worker.js` (`PROJECT_CONTEXT`, `JURIDICO_CONTEXT`, `AGENTS`). É ali que entram as instruções do Projeto no claude.ai. Depois de editar, faça **Deploy** de novo.

## Testes

```bash
node tests/worker/worker.test.mjs
```

```bash
LANG=C.UTF-8 node tests/ui/run.cjs
```

```bash
LANG=C.UTF-8 node tests/export/run.cjs
```

```bash
node tests/characters/run.cjs
```

```bash
node tests/scene/run.cjs
```

```bash
node tests/pixel/run.cjs
```

Os testes de navegador usam Playwright e um backend simulado; nenhum chama a API real.

## Observações

- **Custo:** cada geração consome tokens da API Anthropic (Claude Opus 5.5: US$ 4 por milhão de tokens de entrada, US$ 20 por milhão de saída). Busca na web e voz têm custo próprio.
- **Geração:** roda dentro de uma chamada que o navegador mantém aberta (`/api/docs/:id/run`), porque o Cloudflare encerra trabalho em segundo plano cerca de 30 s após a resposta. Se a aba fechar no meio, o pedido vira "erro" em até 10 min e o botão "Tentar de novo" resolve.
- **Rascunho:** documentos saem como `RASCUNHO — pendente de validação e aval do Diretor`, com `[a preencher]` onde falta dado. No arquivo aprovado, essa linha vira `APROVADO — aval de <nome> em <data> (registrado no portal)`.
- **Vídeo:** funciona no Chrome, Edge e Firefox de computador; no Safari/iOS pode não funcionar.
- **Segurança:** senhas só como hash (PBKDF2); sessão de 12 h, ou 30 dias com "Manter conectado"; bloqueio após 8 senhas erradas por 15 min. Para derrubar todas as sessões, troque o `SESSION_SECRET`. Se a chave vazar, revogue em https://console.anthropic.com.
