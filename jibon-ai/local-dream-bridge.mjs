import http from "node:http";

const HOST = "127.0.0.1";
const PORT = Number(process.env.JIBON_BRIDGE_PORT || 8787);
const LOCAL_DREAM = "http://127.0.0.1:8081";
const ALLOWED_ORIGINS = new Set([
  "https://jibon-ai.onrender.com",
  "http://localhost",
  "http://127.0.0.1"
]);

function cors(req, res) {
  const origin = req.headers.origin || "";
  if (ALLOWED_ORIGINS.has(origin) || origin.startsWith("http://localhost:") || origin.startsWith("http://127.0.0.1:")) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Access-Control-Allow-Private-Network", "true");
}

function send(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(data));
}

async function readBody(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 100_000) throw new Error("Request body too large");
  }
  return raw ? JSON.parse(raw) : {};
}

function parseSse(text) {
  let lastEvent = null;
  for (const block of text.split(/\r?\n\r?\n/)) {
    let event = "";
    let data = "";
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      if (line.startsWith("data:")) data += line.slice(5).trim();
    }
    if (!data) continue;
    try {
      const parsed = JSON.parse(data);
      if (event === "complete" || parsed.type === "complete") lastEvent = { type: "complete", ...parsed };
      if (event === "error" || parsed.type === "error") lastEvent = { type: "error", ...parsed };
    } catch {}
  }
  return lastEvent;
}

const server = http.createServer(async (req, res) => {
  cors(req, res);
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    return res.end();
  }

  if (req.method === "GET" && req.url === "/health") {
    try {
      const probe = await fetch(LOCAL_DREAM + "/tokenize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: "test" }),
        signal: AbortSignal.timeout(5000)
      });
      const data = await probe.json().catch(() => ({}));
      if (!probe.ok) return send(res, 503, { ok: false, error: data.message || data.error || "Local Dream model/API এখন প্রস্তুত নয়।" });
      return send(res, 200, { ok: true, message: "Local Dream API reachable", modelReady: true });
    } catch {
      return send(res, 503, { ok: false, error: "Local Dream খোলো, একটি model download করে select করো। API 127.0.0.1:8081-এ চালু থাকতে হবে।" });
    }
  }

  if (req.method === "POST" && req.url === "/generate") {
    try {
      const body = await readBody(req);
      if (!String(body.prompt || "").trim()) return send(res, 400, { error: "Prompt is required" });
      const response = await fetch(LOCAL_DREAM + "/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: String(body.prompt).slice(0, 1800),
          negative_prompt: String(body.negative_prompt || "").slice(0, 1800),
          steps: Math.min(30, Math.max(10, Number(body.steps) || 20)),
          cfg: Math.min(12, Math.max(1, Number(body.cfg) || 7.5)),
          scheduler: String(body.scheduler || "dpm"),
          size: 512,
          show_diffusion_process: false
        }),
        signal: AbortSignal.timeout(240000)
      });
      if (!response.ok) {
        const detail = await response.text().catch(() => "");
        return send(res, response.status, { error: "Local Dream generation failed: " + detail.slice(0, 300) });
      }
      const raw = await response.text();
      const result = parseSse(raw);
      if (!result) return send(res, 502, { error: "Local Dream থেকে complete image event পাওয়া যায়নি।" });
      if (result.type === "error") return send(res, 502, { error: result.message || "Local Dream generation error" });
      if (!result.image || !result.width || !result.height) return send(res, 502, { error: "Local Dream image data অসম্পূর্ণ।" });
      return send(res, 200, {
        image: result.image,
        width: result.width,
        height: result.height,
        channels: result.channels || 3,
        seed: result.seed,
        generationTimeMs: result.generation_time_ms
      });
    } catch (err) {
      const message = err.name === "TimeoutError"
        ? "Local Dream-এ ছবি তৈরি হতে ৪ মিনিটের বেশি সময় লাগছে।"
        : err.message === "Request body too large"
          ? err.message
          : "Local Dream bridge error: " + (err.message || "unknown error");
      return send(res, 502, { error: message });
    }
  }

  return send(res, 404, { error: "Not found" });
});

server.listen(PORT, HOST, () => {
  console.log("Jibon AI Local Dream bridge listening on http://" + HOST + ":" + PORT);
});
