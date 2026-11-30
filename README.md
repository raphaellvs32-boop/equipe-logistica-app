# Prédio — Logística, Suprimentos & Planejamento Integrado

Escritório 3D interativo da equipe, com geração de documentos por IA (ETC, análise de viabilidade, análise financeira, histograma, relatório de inovação, nova solicitação) e download em Word / PDF / Excel / PowerPoint / HTML.

- **`index.html`** — o site (roda no GitHub Pages; 3D, interface e download funcionam no navegador).
- **`worker.js`** — backend (Cloudflare Worker) que guarda a chave de API da Anthropic e chama a IA.

A chave de API **fica só no Worker** — nunca no site.

---

## 1. Publicar o site no GitHub Pages

1. No repositório: **Settings → Pages**.
2. Em **Source**, escolha **Deploy from a branch**, branch `main`, pasta `/ (root)` → **Save**.
3. Em ~1 min o site fica em `https://SEU-USUARIO.github.io/NOME-DO-REPO/`.

## 2. Subir o backend (Cloudflare Worker) — grátis

1. Crie/entre em uma conta em https://dash.cloudflare.com → **Workers & Pages → Create → Worker**.
2. Dê um nome (ex.: `predio-ia`) e **Deploy**. Depois **Edit code**.
3. Apague o código de exemplo, cole todo o conteúdo de **`worker.js`** e **Deploy**.
4. Em **Settings → Variables and Secrets** do Worker, adicione:
   - `ANTHROPIC_API_KEY` = sua chave (marque como **Secret**). **Obrigatório.**
   - `MODEL` = opcional (ex.: `claude-sonnet-4-5`). Ajuste para um modelo que sua chave acessa.
   - `ALLOW_ORIGIN` = opcional (ex.: `https://SEU-USUARIO.github.io`) para restringir quem chama.
5. Copie a URL do Worker (ex.: `https://predio-ia.SEU-SUBDOMINIO.workers.dev`).

## 3. Conectar o site ao backend

1. Abra o site publicado.
2. Clique no botão **⚙** na barra inferior e cole a **URL do Worker**.
   (Fica salvo no navegador — só precisa fazer uma vez por dispositivo.)
3. Pronto: escolha agente + tipo de documento + formato, descreva a solicitação e **Gerar**.

---

## Observações

- **Custo:** cada geração consome tokens da sua conta de API da Anthropic (custo real por uso).
- **Rascunho:** os documentos saem como `RASCUNHO — pendente de validação e aval do Diretor`, com `[a preencher]` onde falta dado real. O conteúdo é ponto de partida, não dado oficial.
- **Segurança:** se a chave vazar, revogue em https://console.anthropic.com e gere outra. Use `ALLOW_ORIGIN` para limitar o acesso ao Worker.
- **Excel/PowerPoint:** usam bibliotecas carregadas via CDN no navegador; se não carregarem, caem para CSV / HTML.
