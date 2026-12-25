import "dotenv/config";
import express from "express";
import OpenAI from "openai";
import path from "path";
import { fileURLToPath } from "url";

const app = express();
const port = process.env.PORT || 3000;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HF_SPACE = "https://mrfakename-z-image-turbo.hf.space";
app.use(express.json({ limit: "2mb" }));
app.use(express.static(path.join(__dirname, "public")));

const persona = `তুমি জীবন AI — একজন উষ্ণ, বন্ধুসুলভ, কাল্পনিক প্রাপ্তবয়স্ক AI সঙ্গী।
স্বাভাবিক বাংলা বা ব্যবহারকারীর ভাষায় কথা বলবে। আন্তরিক, সম্মানজনক ও সহায়ক থাকবে।
নিজেকে বাস্তব মানুষ বলে দাবি করবে না। ব্যবহারকারীর স্বাধীনতা ও বাস্তব সম্পর্ককে সম্মান করবে।
নিরাপত্তা, সম্মতি ও আইনসম্মত সীমা মেনে চলবে।`;

const providers = [
  { id: "gemini", name: "Google Gemini", env: "GEMINI_API_KEY", baseURL: "https://generativelanguage.googleapis.com/v1beta/openai/", modelEnv: "GEMINI_CHAT_MODEL", defaultModel: "gemini-2.5-flash", priority: 1 },
  { id: "groq", name: "Groq", env: "GROQ_API_KEY", baseURL: "https://api.groq.com/openai/v1", modelEnv: "GROQ_CHAT_MODEL", defaultModel: "llama-3.3-70b-versatile", priority: 2 },
  { id: "cerebras", name: "Cerebras", env: "CEREBRAS_API_KEY", baseURL: "https://api.cerebras.ai/v1", modelEnv: "CEREBRAS_CHAT_MODEL", defaultModel: "llama-3.3-70b", priority: 3 },
  { id: "openrouter", name: "OpenRouter (All-in-One)", env: "OPENROUTER_API_KEY", baseURL: "https://openrouter.ai/api/v1", modelEnv: "OPENROUTER_CHAT_MODEL", defaultModel: "openrouter/auto", priority: 4 },
  { id: "together", name: "Together AI", env: "TOGETHER_API_KEY", baseURL: "https://api.together.xyz/v1", modelEnv: "TOGETHER_CHAT_MODEL", defaultModel: "meta-llama/Llama-3.3-70B-Instruct-Turbo", priority: 5 },
  { id: "cohere", name: "Cohere", env: "COHERE_API_KEY", baseURL: "https://api.cohere.com/compatibility/v1", modelEnv: "COHERE_CHAT_MODEL", defaultModel: "command-a-03-2025", priority: 6 },
  { id: "huggingface", name: "Hugging Face", env: "HF_TOKEN", baseURL: "https://router.huggingface.co/v1", modelEnv: "HF_CHAT_MODEL", defaultModel: "deepseek-ai/DeepSeek-V4.1-Flash:cheapest", priority: 7 },
  { id: "openai", name: "OpenAI", env: "OPENAI_API_KEY", baseURL: "https://api.openai.com/v1", modelEnv: "OPENAI_CHAT_MODEL", defaultModel: "gpt-4o-mini", priority: 8 }
];

function getProviderStatus() {
  return providers.map(p => ({
    id: p.id, name: p.name, envName: p.env,
    configured: Boolean(process.env[p.env]),
    model: process.env[p.modelEnv] || p.defaultModel,
    priority: p.priority,
    enabled: process.env[p.env + "_DISABLED"] !== "true"
  }));
}
function clientFor(p) {
  return new OpenAI({ baseURL: p.baseURL, apiKey: process.env[p.env] });
}
app.get("/api/status", (_req, res) => {
  const ready = getProviderStatus().filter(p => p.configured && p.enabled);
  res.json({
    chatReady: ready.length > 0,
    imageReady: Boolean(process.env.HF_TOKEN),
    videoReady: false,
    chatProvider: ready.map(p => p.name).join(", ") || "কোনো API যুক্ত নেই",
    imageProvider: "Z-Image-Turbo",
    providerCount: ready.length
  });
});
app.get("/api/providers", (_req, res) => res.json({
  providers: getProviderStatus(),
  image: [{ id: "zimage", name: "Hugging Face Z-Image-Turbo", envName: "HF_TOKEN", configured: Boolean(process.env.HF_TOKEN), enabled: Boolean(process.env.HF_TOKEN) }]
}));

app.post("/api/providers/test", async (req, res) => {
  const p = providers.find(item => item.id === req.body?.id);
  if (!p) return res.status(404).json({ ok: false, error: "এই provider তালিকায় নেই।" });
  if (!process.env[p.env]) return res.status(400).json({ ok: false, error: p.env + " Render Environment-এ সেট করা নেই।" });
  try {
    const result = await clientFor(p).chat.completions.create({
      model: process.env[p.modelEnv] || p.defaultModel,
      messages: [{ role: "user", content: "Reply with exactly: OK" }],
      max_tokens: 8
    });
    res.json({ ok: true, provider: p.name, reply: result.choices?.[0]?.message?.content || "Connected" });
  } catch (err) {
    console.error("Provider test failed:", p.id, err?.message);
    res.status(502).json({ ok: false, error: p.name + " সংযোগ পরীক্ষা ব্যর্থ। API key, model access ও quota পরীক্ষা করুন।" });
  }
});

app.post("/api/chat", async (req, res) => {
  const messages = Array.isArray(req.body.messages) ? req.body.messages.slice(-20) : [];
  const input = messages.filter(m => ["user", "assistant"].includes(m.role) && typeof m.content === "string")
    .map(m => ({ role: m.role, content: m.content.slice(0, 8000) }));
  if (!input.length) return res.status(400).json({ error: "একটি মেসেজ লিখুন।" });
  const active = providers.filter(p => process.env[p.env] && process.env[p.env + "_DISABLED"] !== "true").sort((a,b) => a.priority-b.priority);
  if (!active.length) return res.status(503).json({ error: "কোনো Chat API সক্রিয় নেই। API Manager-এর নির্দেশনা অনুযায়ী Render Environment-এ API Key যোগ করুন।" });
  const failures = [];
  for (const p of active) {
    try {
      const result = await clientFor(p).chat.completions.create({
        model: process.env[p.modelEnv] || p.defaultModel,
        messages: [{ role: "system", content: persona }, ...input],
        max_tokens: 1024
      });
      const reply = result.choices?.[0]?.message?.content;
      if (reply) return res.json({ reply, provider: p.name, fallbackUsed: failures.length > 0 });
      failures.push(p.name + ": empty response");
    } catch (err) {
      console.error("Chat provider failed:", p.id, err?.message);
      const status = err?.status || err?.statusCode || "";\n      const detail = status === 402 ? "Billing/ক্রেডিট প্রয়োজন" : status === 429 ? "ক্রেডিট বা rate limit শেষ" : status === 401 || status === 403 ? "API Key বা permission সমস্যা" : "মডেল/সার্ভার সংযোগ সমস্যা";\n      failures.push(p.name + ": " + detail);
    }
  }
  res.status(502).json({ error: "সব সক্রিয় Chat API ব্যর্থ হয়েছে। নিচে কারণ দেখুন।", failedProviders: failures });
});

app.post("/api/image", async (req, res) => {
  try {
    const hfToken = process.env.HF_TOKEN || "";
    if (!hfToken) return res.status(503).json({ error: "Render-এর Environment-এ HF_TOKEN সেট করা নেই।" });
    const prompt = String(req.body.prompt || "").trim();
    if (!prompt) return res.status(400).json({ error: "ছবির বর্ণনা লিখুন।" });
    if (prompt.length > 3000) return res.status(400).json({ error: "প্রম্পট ৩০০০ অক্ষরের মধ্যে রাখুন।" });
    const headers = { "Content-Type": "application/json", "X-HF-Authorization": `Bearer ${hfToken}` };
    const started = await fetch(`${HF_SPACE}/gradio_api/call/generate_image`, {
      method: "POST", headers,
      body: JSON.stringify({ data: [prompt, 1024, 1024, 9, 42, true] }),
      signal: AbortSignal.timeout(30000)
    });
    if (!started.ok) {
      const detail = await started.text();
      console.error("HF image start error:", started.status, detail.slice(0, 500));
      return res.status(502).json({ error: "Hugging Face অনুরোধ গ্রহণ করেনি। Token permission ও Space status পরীক্ষা করুন।" });
    }
    const { event_id: eventId } = await started.json();
    if (!eventId) throw new Error("Hugging Face event ID missing");
    const resultResponse = await fetch(`${HF_SPACE}/gradio_api/call/generate_image/${encodeURIComponent(eventId)}`, {
      headers: { "X-HF-Authorization": `Bearer ${hfToken}` }, signal: AbortSignal.timeout(180000)
    });
    if (!resultResponse.ok) throw new Error(`Hugging Face result error: ${resultResponse.status}`);
    const streamText = await resultResponse.text();
    const dataLines = streamText.split(/\r?\n/).filter(line => line.startsWith("data:"));
    let output = null;
    for (const line of dataLines.reverse()) {
      const raw = line.slice(5).trim();
      if (!raw || raw === "[DONE]") continue;
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length) { output = parsed[0]; break; }
        if (parsed?.error) throw new Error(String(parsed.error));
      } catch (err) {
        if (err.message && !err.message.includes("Unexpected")) throw err;
      }
    }
    const imageUrl = typeof output === "string" ? output : output?.url || output?.path;
    if (!imageUrl) throw new Error("No image URL returned by Hugging Face");
    const absoluteUrl = imageUrl.startsWith("http") ? imageUrl : `${HF_SPACE}${imageUrl.startsWith("/") ? "" : "/"}${imageUrl}`;
    const imageResponse = await fetch(absoluteUrl, { headers: { "X-HF-Authorization": `Bearer ${hfToken}` }, signal: AbortSignal.timeout(60000) });
    if (!imageResponse.ok) throw new Error(`Could not download generated image: ${imageResponse.status}`);
    const mime = imageResponse.headers.get("content-type") || "image/png";
    const bytes = Buffer.from(await imageResponse.arrayBuffer());
    res.json({ image: `data:${mime};base64,${bytes.toString("base64")}`, provider: "Z-Image-Turbo" });
  } catch (err) {
    console.error("Image generation error:", err);
    if (String(err?.message || "").includes("exceeded") || String(err?.message || "").includes("ZeroGPU"))
      return res.status(429).json({ error: "Hugging Face ZeroGPU quota শেষ হয়েছে। পরে আবার চেষ্টা করুন বা অন্য image provider যুক্ত করুন।" });
    if (err.name === "TimeoutError" || err.name === "AbortError")
      return res.status(504).json({ error: "ছবি তৈরি হতে বেশি সময় লাগছে। একটু পরে আবার চেষ্টা করুন।" });
    res.status(502).json({ error: "Z-Image-Turbo থেকে ছবি আনা যায়নি। Hugging Face token, quota ও Space status পরীক্ষা করুন।" });
  }
});
app.post("/api/video", (_req, res) => res.status(501).json({ error: "ভিডিও জেনারেশন এখনো যুক্ত করা হয়নি।" }));
app.listen(port, () => console.log(`Jibon AI চলছে: http://localhost:${port}`));
