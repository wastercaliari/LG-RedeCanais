// Cloudflare Worker: recebe o envio da TV, grava na branch "inbox" do repositorio e dispara o workflow; o GitHub Actions faz o resto.
// A chave do GitHub fica aqui (variavel secreta), nunca no app. A TV manda {key, b64} (b64 = base64 do gzip dos mapas).
// Nao le nem valida o conteudo (o plano gratis limita a 10 ms de CPU); quem valida e o Actions (catalog/inbox_to_jsonl.py).
//
// Variaveis do Worker (Settings > Variables):  UPDATE_KEY (segredo combinado com o app), GITHUB_TOKEN (segredo),
//                                              GITHUB_REPO  (texto: dono/repositorio, ex. wastercaliari/webos-cloud-tv)
// shortcut: limite de 3 MB por envio e um envio a cada 10 min por instancia; troque por KV/limite do Cloudflare se precisar de mais.

const MAX_BODY = 3 * 1024 * 1024;
const MIN_GAP_MS = 10 * 60 * 1000;
const FILE = "maps.b64";
let lastOk = 0;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function reply(status, msg) {
  return new Response(JSON.stringify({ ok: status === 200, msg }), {
    status,
    headers: { "Content-Type": "application/json", ...CORS },
  });
}

function sameKey(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length || !b) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

async function gh(env, path, init) {
  return fetch("https://api.github.com/repos/" + env.GITHUB_REPO + path, {
    ...init,
    headers: {
      Authorization: "Bearer " + env.GITHUB_TOKEN,
      Accept: "application/vnd.github+json",
      "User-Agent": "hometv-update-relay",
      "Content-Type": "application/json",
    },
  });
}

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (req.method !== "POST") return reply(405, "use POST");
    if (Number(req.headers.get("content-length") || 0) > MAX_BODY) return reply(413, "grande demais");

    const text = await req.text();
    if (text.length > MAX_BODY) return reply(413, "grande demais");
    let body;
    try { body = JSON.parse(text); } catch (e) { return reply(400, "json invalido"); }
    if (!sameKey(body.key, env.UPDATE_KEY)) return reply(401, "chave recusada");
    if (typeof body.b64 !== "string" || body.b64.length < 1000) return reply(400, "envio vazio");
    if (Date.now() - lastOk < MIN_GAP_MS) return reply(429, "aguarde 10 minutos entre envios");

    const cur = await gh(env, "/contents/" + FILE + "?ref=inbox", { method: "GET" });
    if (cur.status !== 200 && cur.status !== 404) return reply(502, "github (ler): " + cur.status);
    const sha = cur.status === 200 ? (await cur.json()).sha : undefined;

    const put = await gh(env, "/contents/" + FILE, {
      method: "PUT",
      body: JSON.stringify({ message: "envio da TV", content: body.b64, branch: "inbox", sha }),
    });
    if (put.status !== 200 && put.status !== 201) return reply(502, "github (gravar): " + put.status);
    lastOk = Date.now();
    // um push com este token nao dispara workflow da branch inbox; por isso o disparo e explicito, sobre a main
    const run = await gh(env, "/actions/workflows/update-catalog.yml/dispatches", { method: "POST", body: JSON.stringify({ ref: "main" }) });
    if (run.status !== 204) return reply(502, "github (disparar): " + run.status);
    return reply(200, "recebido; o catalogo atualiza em alguns minutos");
  },
};
