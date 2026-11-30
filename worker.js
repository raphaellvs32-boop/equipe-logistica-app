// Cloudflare Worker — proxy da IA para o "Prédio" (Logística, Suprimentos & Planejamento Integrado)
// Guarda a chave de API da Anthropic e repassa as solicitações do site estático.
// A chave NUNCA vai para o site; fica só aqui, como "secret" do Worker.
//
// Variáveis de ambiente (configurar no painel do Cloudflare):
//   ANTHROPIC_API_KEY  -> sua chave (secret, obrigatória)
//   MODEL              -> opcional; ex.: "claude-sonnet-4-5" (ajuste para um modelo que sua chave acessa)
//   ALLOW_ORIGIN       -> opcional; ex.: "https://SEU-USUARIO.github.io" (restringe quem pode chamar)

export default {
  async fetch(request, env) {
    const origin = env.ALLOW_ORIGIN || "*";
    const cors = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    };
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    if (request.method !== "POST")
      return json({ error: "Use POST." }, 405, cors);

    if (!env.ANTHROPIC_API_KEY)
      return json({ error: "ANTHROPIC_API_KEY não configurada no Worker." }, 500, cors);

    let prompt = "";
    try { prompt = (await request.json()).prompt || ""; } catch (e) {}
    if (!prompt) return json({ error: "prompt vazio." }, 400, cors);

    try {
      const r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": env.ANTHROPIC_API_KEY,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: env.MODEL || "claude-sonnet-4-5",
          max_tokens: 4000,
          messages: [{ role: "user", content: prompt }],
        }),
      });
      const data = await r.json();
      if (!r.ok) return json({ error: (data && data.error && data.error.message) || ("API " + r.status) }, r.status, cors);
      const text = (data.content && data.content[0] && data.content[0].text) || "";
      return json({ text }, 200, cors);
    } catch (e) {
      return json({ error: String(e) }, 500, cors);
    }
  },
};

function json(obj, status, cors) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}
