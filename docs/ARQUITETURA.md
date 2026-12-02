# Arquitetura do Prédio (v2) — contratos entre módulos

Este documento é a fonte de verdade para a equipe de agentes. Cada arquivo tem **um dono**. Ninguém edita arquivo de outro dono: se precisar de algo, implemente do seu lado contra o contrato abaixo (com um stub/fallback) e registre no relatório final.

Sem etapa de build: ES modules servidos estáticos (GitHub Pages). Textos de interface em **português do Brasil**. Visual: design system da equipe (§7).

## 1. Estrutura e donos

| Caminho | Dono | Conteúdo |
|---|---|---|
| `js/config.js`, `js/scene/materials.js`, `docs/ARQUITETURA.md` | Coordenação | Constantes, cache de materiais, este contrato |
| `worker.js`, `tools/gerar-usuario.html`, `tests/worker/**` | **Backend** | API, login, KV, IA, voz |
| `js/scene/engine.js`, `js/scene/building.js`, `js/scene/props.js`, `js/scene/nav.js`, `js/scene/neon.js`, `vendor/three/**`, `tests/scene/**` | **Motor 3D** | Cena, andares, setores, desempenho, rotas, letreiro, entrega de documentos |
| `js/scene/characters.js`, `js/scene/life.js`, `tests/characters/**` | **Personagens** | Modelo de pessoa articulado, avatar, prévia do editor, vida dos funcionários |
| `js/scene/pixel/**`, `vendor/fonts/**`, `tests/pixel/**` | **Motor pixel art** | Visual padrão do prédio (canvas 2D, vista de cima), §6.4 |
| `js/markdown.js`, `js/export/**`, `vendor/export/**`, `tests/export/**` | **Exportação** | Markdown, Word/Excel/PPT/HTML/PDF/áudio/vídeo |
| `index.html`, `css/**`, `js/app.js`, `js/api.js`, `js/ui/**`, `tests/ui/**` | **Interface** | Login, avatar, guia lateral, documentos, configurações |

## 2. Carregamento

`index.html` declara o importmap e carrega `js/app.js`:

```html
<script type="importmap">{ "imports": { "three": "./vendor/three/three.module.js", "three/addons/": "./vendor/three/addons/" } }</script>
<script type="module" src="js/app.js"></script>
```

- `vendor/three/three.module.js` = `build/three.module.js` do pacote npm `three@0.160.0`; `vendor/three/addons/` = `examples/jsm/` (copiar só o que for usado, mantendo os caminhos relativos internos).
- `app.js` inicia a interface primeiro e carrega a cena pela ponte `js/ui/scene-bridge.js`, com importação dinâmica dentro de try/catch: por padrão o motor **pixel art** (`js/scene/pixel/engine.js`); com a preferência local `predio_visual = '3d'`, o **3D (beta)** (`js/scene/engine.js`). Se o escolhido falhar, a ponte tenta o outro e, por fim, mostra a vista 2D de reserva: **sem cena, login e documentos continuam funcionando**.

## 3. Esquema de avatar (Personagens define; todos usam)

```js
{
  skin: '#RRGGBB',
  hairColor: '#RRGGBB',
  hairLength: 'buzz' | 'short' | 'medium' | 'long',
  hairType: 'straight' | 'wavy' | 'curly' | 'coily' | 'bun' | 'ponytail',
  top: 'shirt' | 'tshirt' | 'blouse' | 'shirt_tie' | 'blazer' | 'dress',
  topColor: '#RRGGBB',
  bottom: 'pants' | 'skirt',          // ignorado quando top === 'dress'
  bottomColor: '#RRGGBB',
  beard: boolean, glasses: boolean, headset: boolean
}
```

Rótulos em PT-BR (Interface): buzz=Raspado, short=Curto, medium=Médio, long=Longo · straight=Liso, wavy=Ondulado, curly=Cacheado, coily=Crespo, bun=Coque, ponytail=Rabo de cavalo · shirt=Camisa, tshirt=Camiseta, blouse=Blusa, shirt_tie=Social com gravata, blazer=Blazer, dress=Vestido · pants=Calça, skirt=Saia · beard=Barba, glasses=Óculos, headset=Headset. Qualquer pessoa combina qualquer peça (sem "conjunto masculino/feminino").

## 4. `js/scene/characters.js` (Personagens)

```js
export const AVATAR_DEFAULT;                 // objeto do §3
export const AVATAR_OPTIONS;                 // { skin:[8 hex], hairColor:[8 hex], hairLength:[...], hairType:[...], top:[...], bottom:[...], topColor:[10 hex], bottomColor:[6 hex] }
export function normalizeAvatar(p): Avatar   // completa padrões, descarta valores inválidos (mesma regra do backend)
export function createCharacter(avatar, { pose = 'seated', lod = 'high' } = {}): Character
export function createPreview(container: HTMLElement, avatar): { update(avatar), dispose() }  // prévia 3D girando, para o editor

Character = {
  root: THREE.Group,                 // origem no chão, frente para +z
  setAvatar(avatar),                 // troca aparência sem recriar o root
  setPose('seated' | 'standing'),
  setActivity('idle' | 'typing' | 'talking' | 'phone' | 'drinking' | 'walking'),
  update(dt),                        // anima braços/pernas/cabeça conforme pose+atividade
  dispose()
}
```

Requisitos: articulação (braços, antebraço, pernas, cabeça); sentado com digitação; caminhada com balanço; **usar `getMat()`**; meta de ≤ 25 meshes por personagem em `lod:'high'` e ≤ 8 em `lod:'low'`.

## 5. `js/scene/life.js` (Personagens) — vida dos funcionários

```js
export function startLife(world, npcs, opts?) => Life
// world: fornecido pelo Motor (§6.2)
// npcs: [{ id, floor, character }] — character já posicionado sentado na mesa
Life = {
  update(dt),
  claim(id): Promise<Character>,  // interrompe a rotina; resolve com o personagem em pé, ao lado da mesa ou onde estiver, sob controle do chamador
  release(id),                     // devolve: a vida leva o personagem de volta à mesa e retoma a rotina
  isBusy(id): boolean,
  setDensity(0..1),                // fração de NPCs que circulam (modo econômico = 0.3)
  stop()
}
```

Rotina: a maior parte do tempo sentado (digitando, telefone, olhando para o lado). Em intervalos aleatórios (40–120 s), vai a um ponto de interesse (café, água, impressora, janela, colega do mesmo setor), fica 4–10 s e volta. No máximo 30% dos NPCs de um andar em pé ao mesmo tempo. Andar somente por `world.nav.findPath`.

## 6. Motor 3D

### 6.1 `js/scene/engine.js`

```js
export async function createScene(container, { agents, sectors, floors, quality = 'alta' }) => SceneAPI
SceneAPI = {
  setFloor(n), getFloor(), onFloorChange(cb),
  setView('interior' | 'exterior'),          // exterior: prédio inteiro com fachada e letreiro
  enterUser({ id, name, avatar, deskIndex }) => Promise,   // nasce na porta, câmera segue até a mesa da sala da equipe (deskIndex 0..2)
  skipEntrance(),
  updateUserAvatar(id, avatar),
  deliver(agentId, dest: 'coord' | 'diretor') => Promise,  // usa life.claim/release
  bubble(agentId, text, kind: 'ok' | 'info' | 'warn' | 'crit'),
  meeting(sectorId) => Promise,
  setQuality('alta' | 'economica'),
  stats() => { drawCalls, triangles, meshes, materials, fps },
  dispose()
}
```

Prédio: 4 níveis de `FLOORS` (altura 3.6 por andar). Andares acima do visível ficam ocultos; placas (sprites) só no andar visível. Elevador em todos os andares.

- **Térreo:** portaria com porta de entrada e balcão; **sala da equipe** com 3 mesas (usuários); setores Suprimentos & Compras e Logística.
- **1º:** Jurídico (sala do Coordenador, 5 advogados, biblioteca, sala de pareceres).
- **2º:** Planejamento & Dados, Financeiro & Custos, Técnico & Qualidade, Comunicação & Documentação.
- **Cobertura:** Diretoria (sala do Diretor, sala de reunião, lounge) e, no topo, o **letreiro neon** (`neon.js`).

Cada setor: piso/zona de cor do `SECTORS.color`, divisórias baixas, placa e objetos próprios (ex.: porta-paletes na Logística, painel de Curva S no Planejamento, bancada com EPIs no Técnico, telões de BI em Dados, estantes no Jurídico).

Desempenho: meta **< 300 chamadas de desenho** por andar visível em `alta` (medido hoje: ~900 no térreo, ~1.735 na cobertura). Usar `getMat()`, juntar geometria estática por andar (`BufferGeometryUtils.mergeGeometries` agrupado por material), `InstancedMesh` para mesas, cadeiras e monitores, sombra 1024 e pixel ratio ≤ 1.5 em `economica`.

### 6.2 Objeto `world` entregue à vida (§5)

```js
world = {
  floorY: [0, 3.6, 7.2, 10.8],
  groups: [THREE.Group x4],
  seats: { [agentId]: { floor, pos:[x,z], rot, stand:[x,z] } },   // stand = ponto livre ao lado da cadeira
  pois:  [{ floor, type:'coffee'|'water'|'printer'|'window'|'meeting', pos:[x,z], face }],
  nav:   { findPath(floor, from:[x,z], to:[x,z]) => [[x,z], ...] },   // A* numa grade de 0,25 m contornando móveis
  elevator: { in:[x,z], out:[x,z] }
}
```

### 6.3 `js/scene/neon.js`

Letreiro no topo: estrutura metálica + painel com **hora e dia** (fuso America/Sao_Paulo, pt-BR, ex.: `18:42 · SEG 30/11`) em fonte digital, magenta `#FF2BD6`, ciano `#19E3FF` e verde `#84BD00`; brilho por camadas aditivas (sem pós-processamento em `economica`); tremulação sutil; atualiza a cada minuto (CanvasTexture com `colorSpace = SRGBColorSpace`).

### 6.4 Motor pixel art — `js/scene/pixel/` (visual padrão)

Até o 3D ser aperfeiçoado, o prédio aparece em **pixel art visto de cima**: um canvas 2D de 320×208 px (grade de 40×26 tiles de 8 px) ampliado com `image-rendering: pixelated`, que preenche o container mantendo a proporção e acompanha o redimensionamento (`ResizeObserver`). Sem three.js. Placas das salas, balões, letreiro neon e rótulos da fachada são HTML sobreposto em %, com a fonte VT323 (`vendor/fonts/`, licença OFL).

| Arquivo | Conteúdo |
|---|---|
| `engine.js` | `createScene` (mesma SceneAPI do §6.1), simulação de todos os andares, desenho só do visível, fachada |
| `layout.js` | Plantas dos 4 andares: salas (paredes, porta, piso, placa na cor de `SECTORS.color`), móveis, mesas por especialista, pontos de interesse, elevador em (35,23) |
| `sprites.js` | Desenho por código: personagens 8×13 px a partir do esquema de avatar (§3, todos os valores; 4 direções, sentado, andando em 2 quadros), móveis, pisos; `drawAvatarPortrait` |

Comportamento: rotina do §5 (maior parte sentado; café, água, impressora, biblioteca, sofá, terraço; ≤ 30% em pé por andar; caminhos por BFS na grade evitando móveis); `enterUser` nasce na porta da portaria e anda até a mesa `deskIndex` da sala da equipe; `deliver` leva o especialista pelo elevador e o andar visível acompanha; `meeting` reúne o setor em volta da mesa/sofás mais próximos; `setQuality('economica')` limita a 30 quadros/s; `stats()` → `{ drawCalls: 1, triangles: 0, meshes, materials: 0, fps }`. `createScene` aceita também `speed` (multiplicador do tempo, só para testes).

**Extensão da SceneAPI** (opcional; a interface testa se existe — o 3D não implementa):

```js
getTeam(floor) => [{ id, name, sector, status: 'Trabalhando'|'No café'|'Em conversa'|'Andando', task, selected? }]  // especialistas do andar
onTeamChange(cb) => unsubscribe      // no máximo 1×/s, quando status/tarefa/seleção mudam
select(agentId | null)               // destaca o personagem (vai ao andar dele) e mostra o balão da tarefa
onViewChange(cb) => unsubscribe      // a cena pode voltar ao interior sozinha (clique num andar da fachada)
// export do módulo:
drawAvatarPortrait(avatar, canvas)   // retrato 12×14 px (amplie por CSS com image-rendering: pixelated)
```

A guia lateral usa isso na aba **Equipe** (retrato, nome, tarefa, status em chip com rótulo, "Solicitar trabalho"); sem `getTeam`, a aba lista os `AGENTS` do andar. Em **Configurações → Visual do prédio** a pessoa escolhe Pixel art ou 3D (beta); a ponte (`reloadScene`) descarta a cena, carrega o outro motor e recoloca andar e usuários sentados.

## 7. Design system (resumo obrigatório)

Marca `#84BD00` (preenchimentos, cabeçalhos com texto branco bold); texto verde `#5F8A00`/`#3A5200`; tinta `#1C2630`; secundário `#5F6B79`; borda `#D4DCE3`; fundo `#F7F9FB`; semânticos ok `#4CA64C`, atenção `#D99A2B`, crítico `#C0392B`, info `#2F6F8A`. Espaçamento múltiplo de 4; raio 8–12; Inter/system-ui. Status sempre com rótulo, nunca só cor. Contraste mínimo 4.5:1 para texto.

## 8. API do backend (Backend implementa; Interface e Exportação consomem)

Base: URL do Worker. JSON UTF-8. Autenticação: `Authorization: Bearer <token>`. Erros: `{ error: "mensagem em PT-BR", code?: "..." }`.

| Método e rota | Corpo | Resposta |
|---|---|---|
| `POST /api/login` | `{ email, pass, remember }` | `{ token, email, name, avatar \| null, expiresAt }` — `remember`: 30 dias; senão 12 h |
| `GET /api/me` | — | `{ email, name, avatar \| null }` |
| `PUT /api/me/avatar` | `{ avatar }` | `{ avatar }` (validado com a mesma regra de `normalizeAvatar`) |
| `GET /api/docs?cursor=&status=` | — | `{ docs: [Resumo], cursor \| null }` (50 por página, mais novo primeiro) |
| `POST /api/requests` | `{ agent, docType, kind: 'documento'\|'pesquisa', output, desc, attachments? }` | `{ doc }` com `status:'gerando'` **imediatamente**; geração em `ctx.waitUntil` |
| `GET /api/docs/:id` | — | `{ doc }` |
| `POST /api/docs/:id/validate` \| `approve` \| `return` | `{ note?, confirmSelf? }` | `{ doc }`; aval/validação por quem gerou sem `confirmSelf:true` → 409 `code:'self_approval'`; com confirmação, o histórico marca `self:true`. `return` exige `note`. |
| `POST /api/docs/:id/retry` | — | `{ doc }` (de `erro` para `gerando`) |
| `POST /api/tts` | `{ docId, part? }` | `audio/mpeg` (binário). Só para documento `aprovado`. Sem `part`: narração completa; com `part` (0..n-1): narração do slide n. Não configurado → 501 `code:'tts_off'` |

- `attachments`: até 3, ≤ 4 MB cada, `{ name, mediaType, data }` (base64). Aceitos: `application/pdf`, `text/plain`, `text/csv`, `text/markdown`. Planilhas `.xlsx` a Interface converte em CSV antes de enviar.
- `kind:'pesquisa'` usa a ferramenta de busca na web da API, só se `ENABLE_WEB_SEARCH=1`; caso contrário, 400 `code:'search_off'`. O documento traz `sources: [{ title, url }]`.

**Resumo** (lista): `{ id, title, agent, docType, kind, output, status, createdBy, createdAt, updatedAt }`.
**Documento**: Resumo + `{ desc, md, sources?, error?, truncated?, approvedBy?, approvedAt?, history: [{ action, by, at, note?, self? }] }`.
**Status:** `gerando`, `erro`, `pendente_juridico`, `pendente_diretor`, `aprovado`, `devolvido`.

### 8.1 Convenção de Markdown para `output: 'audio' | 'video' | 'pptx'`

O modelo escreve o documento com cada `## Título` = um slide/bloco, e logo abaixo do título uma linha de narração:

```markdown
## 2. Riscos de fornecimento
> Narração: Três riscos se destacam neste fornecimento. O mais crítico é o prazo de entrega…
- Prazo de entrega [a preencher]
- Fornecedor único
```

`js/markdown.js` expõe `extractSlides(md) => [{ title, bullets:[...], table?:rows, narration }]`; o backend usa a mesma regra (linhas `> Narração:`) para montar o texto do `/api/tts`.

## 9. `js/markdown.js` e `js/export/index.js` (Exportação)

```js
// js/markdown.js
export function mdToHtml(md): string          // HTML escapado, seguro para innerHTML
export function parseMd(md): Block[]          // {type:'h',level,text} | {type:'p',text} | {type:'ul'|'ol',items} | {type:'table',rows} | {type:'quote',text} | {type:'hr'}
export function extractSlides(md): Slide[]    // §8.1
export function finalMd(doc): string          // aprovado: troca a linha "Status: RASCUNHO…" por "Status: APROVADO — aval de X em DATA (registrado no portal)"

// js/export/index.js
export async function exportDoc(doc, fmt, { api, onProgress }): Promise<void>  // dispara o download
// api = objeto de js/api.js; usado para POST /api/tts (resposta binária: api.binary('POST','/api/tts',{docId,part}) => Blob)
```

Formatos: `word` (.docx real), `excel` (.xlsx: uma aba por tabela, cabeçalho `#84BD00`, números pt-BR convertidos em número), `pptx` (layout do design system: capa, slides de tópicos e tabela), `html`, `pdf` (janela de impressão), `audio` (.mp3 via `/api/tts`), `video` (.webm: slides 1280×720 desenhados em canvas + narração por slide via `/api/tts {part}`, gravado com MediaRecorder). Bibliotecas em `vendor/export/` (UMD/ESM baixados do npm, versão fixa).

## 10. `js/api.js` (Interface)

```js
export const api = {
  base, token,                               // persistidos: localStorage se "manter conectado", senão sessionStorage
  setBase(url), setSession({ token, remember }), clear(),
  json(method, path, body) => Promise<any>,  // lança Error(msg) com .code e .status; 401 dispara onUnauthorized
  binary(method, path, body) => Promise<Blob>,
  onUnauthorized: () => {}
}
```

## 11. Regras de conteúdo (todos)

Documentos saem como `RASCUNHO — pendente de validação e aval do Diretor`, com `[a preencher]` onde faltar dado; não inventar normas, limites, tolerâncias ou parâmetros; encerrar com "Avaliação crítica". Não incluir identificadores de modelo de IA em mensagens de commit nem em comentários de código.

## 12. v3 — recursos de trabalho (Backend + Interface)

Quatro recursos pedidos pelo usuário: **quadro de tarefas**, **conversa com o especialista**, **pedido para vários especialistas** e **biblioteca**. Toda geração continua passando por `POST /api/docs/:id/run` (requisição que o navegador mantém aberta; trava em KV), inclusive revisões e consolidações.

### 12.1 Campos de tarefa (quadro)

- `POST /api/requests` aceita também: `dueDate` (`'AAAA-MM-DD'` ou null), `priority` (`'baixa'|'media'|'alta'|'urgente'`, padrão `'media'`), `assignee` (e-mail de um usuário ou null; padrão = quem pediu), `templateId` (id de documento **aprovado** usado como modelo — §12.4).
- `PATCH /api/docs/:id` `{ dueDate?, priority?, assignee?, title? }` → `{ doc }` (histórico `action:'edit'`).
- `GET /api/users` → `{ users: [{ email, name }] }` (lista do `USERS`, sem hash).
- **Resumo** ganha: `dueDate, priority, assignee, assigneeName, version, projectId, part` (part = true para partes de projeto).
- Colunas do quadro (Interface): **Gerando** (`gerando` + `revisando`), **Jurídico** (`pendente_juridico`), **Diretor** (`pendente_diretor`), **Aprovado**, **Devolvido / Erro** (`devolvido`, `erro`). Arrastar um cartão só executa transições válidas, sempre com confirmação: Jurídico→Diretor = `validate`; Diretor→Aprovado = `approve`; qualquer pendente→Devolvido = `return` (pede observação). Filtros: responsável, prioridade, setor, vencidas. Cartão mostra título, especialista (retrato pixel se disponível), prioridade (chip com rótulo), prazo (vermelho se vencido), versão.

### 12.2 Conversa com o especialista (revisões)

- Documento ganha `thread: [{ role:'user'|'agent', by?, byName?, at, text, version? }]` e `versions: [{ v, at, by, note }]` (o markdown de cada versão fica em KV `ver:<id>:<v>`; `doc.md` é sempre a versão atual; `doc.version` começa em 1).
- `POST /api/docs/:id/messages` `{ text }` (1–4000 car.) → grava a mensagem em `thread`, `status:'revisando'`, `pendingRevision:true` → `{ doc }`. Permitido em `pendente_juridico`, `pendente_diretor`, `devolvido` e `aprovado` (revisar um aprovado reabre o fluxo). Interface chama `startRun(id)` em seguida.
- `run` com `pendingRevision`: chama a IA com o mesmo system do especialista e `messages = [pedido original, assistant: md atual, user: instrução]`, pedindo o **documento completo revisado** e, depois de uma linha `===RESUMO===`, 1–3 tópicos do que mudou. O worker separa: md novo vira versão `v+1`; o resumo vira mensagem `role:'agent'` no thread. Status volta para o início do fluxo (`pendente_juridico` para advogado ≠ coordenador; senão `pendente_diretor`). Erro → `status:'erro'`, mensagem de erro no thread, md anterior preservado.
- `GET /api/docs/:id/versions/:v` → `{ v, md }`.
- Interface: no visualizador, painel "Conversa" com o thread (balões: usuário à direita, especialista à esquerda com retrato), campo "Pedir ajuste ao <especialista>…" e seletor de versão (ver versão anterior, comparar = destacar parágrafos alterados de forma simples).

### 12.3 Pedido para vários especialistas (projeto)

- `POST /api/projects` `{ title, desc, agents:[2..5 ids, sem 'diretor'], docType, output, dueDate?, priority?, assignee?, attachments? }` → `{ project, parts:[doc] }`. Cria `proj:<id>` e uma **parte** por especialista (`part:true`, `projectId`, status `gerando`; o prompt diz: "Contribua com a perspectiva do seu papel; outra etapa vai consolidar"). Partes **não** passam por aval: ao terminar, status `concluido` (novo status, rótulo "Parte concluída").
- `GET /api/projects/:id` → `{ project, parts:[Resumo], consolidated: Resumo|null }`; `GET /api/projects` → lista (mais novo primeiro).
- `POST /api/projects/:id/consolidate` (todas as partes `concluido`) → cria o documento consolidado (`projectId`, `agent: project.consolidator` = `'coord_juridico'` se algum agente for do Jurídico, senão o especialista do primeiro agente informado; `status:'gerando'`); o `run` dele recebe todas as partes no prompt e gera um documento único sem contradições, citando qual especialista contribuiu em cada seção. O consolidado segue o fluxo normal de aval e aparece no quadro. Idempotente (se já existe, devolve o mesmo).
- Interface: na aba Solicitar, alternância "Um especialista / Vários especialistas" (seleção múltipla agrupada por setor, 2 a 5). Ao enviar, chama `startRun` para cada parte; quando todas concluírem, chama `consolidate` e `startRun` do consolidado. No quadro, o projeto aparece como **um cartão** com barra "3/4 partes" até existir o consolidado. Na cena: `scene.meeting(setor do primeiro especialista)` enquanto gera.

### 12.4 Biblioteca

- `GET /api/library?q=&sector=&docType=&cursor=` → `{ items:[{ id, title, agent, sector, docType, approvedAt, approvedByName, snippet }], cursor }`. Só documentos `aprovado` (não partes). Busca `q` sem diferenciar acentos/maiúsculas em título, descrição e conteúdo; `snippet` = trecho de ~200 caracteres em volta do termo. Índice em KV `lib:<id>` (texto normalizado, gravado no aval; reindexa ao reaprovar).
- Interface: nova área **Biblioteca** (botão no topo ou aba), filtros por setor/tipo, busca com termo destacado no trecho, abrir no visualizador, baixar, e **"Usar como modelo"** (abre Solicitar com `templateId` preenchido e o título do modelo visível; o backend inclui o markdown do modelo no prompt: "use a estrutura e o nível de detalhe deste documento aprovado como referência; não copie dados que não se apliquem ao novo pedido").

### 12.5 Regras

Mesmas do §11. Novos status `revisando` ("Revisando…") e `concluido` ("Parte concluída") entram em `STATUS` do `js/config.js` (a Interface pode editar esse arquivo só para isso). Ninguém altera os motores de cena (`js/scene/**`) nem `js/export/**`/`js/markdown.js`.
