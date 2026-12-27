import "dotenv/config";
import express from "express";
import path from "path";
import { fileURLToPath } from "url";
const app = express();
const port = process.env.PORT || 10000;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CHAT_MODEL = process.env.GEMINI_CHAT_MODEL || "gemini-3.5-flash-lite";
const CHAT_FALLBACK_MODEL = process.env.GEMINI_CHAT_FALLBACK_MODEL || "gemini-3.8-flash";
const IMAGE_MODEL = process.env.GEMINI_IMAGE_MODEL || "gemini-nano-banana-3";
const API_ROOT = "https://generativelanguage.googleapis.com/v1beta";
const persona = `তুমি জীবন AI — একজন উষ্ণ, বন্ধুসুলভ, কাল্পনিক প্রাপ্তবয়স্ক AI সঙ্গী।
স্বাভাবিক বাংলা বা ব্যবহারকারীর ভাষায় কথা বলবে। আন্তরিক, সম্মানজনক ও সহায়ক থাকবে।
নিজেকে বাস্তব মানুষ বলে দাবি করবে না। ব্যবহারকারীর স্বাধীনতা ও বাস্তব সম্পর্ককে সম্মান করবে।
নিরাপত্তা, সম্মতি ও আইনসম্মত সীমা মেনে চলবে।`;
app.use(express.json({ limit: "20mb" }));
app.use(express.static(path.join(__dirname, "public")));
function geminiHeaders() {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY_MISSING");
  return { "Content-Type": "application/json", "x-goog-api-key": key };
}
function errorMessage(data, status) {
  const raw = data?.error?.message || "";
  if (status === 429 && /limit:\\s*0|Free Tier/i.test(raw)) return "এই Gemini মডেলের Free Tier quota 0। Google AI Studio-তে Paid Tier/Billing চালু না করলে এই মডেল দিয়ে ছবি তৈরি হবে না।";
  if (status === 401 || status === 403) return "Gemini API Key ভুল, নিষ্ক্রিয়, অথবা অনুমতি নেই। Render Environment-এ Key পরীক্ষা করো।";
  if (status === 429) return "Gemini-এর ব্যবহারসীমা (quota/rate limit) শেষ হয়েছে। কিছুক্ষণ পরে আবার চেষ্টা করো।";
  if (status === 400) return "Gemini অনুরোধটি গ্রহণ করেনি। Model বা request settings পরীক্ষা করতে হবে।";
  if (status === 503 || status >= 500) return "Gemini সার্ভার এখন ব্যস্ত। বিকল্প মডেলও চেষ্টা করা হয়েছে—কিছুক্ষণ পরে আবার চেষ্টা করো।";
  return raw ? "Gemini API ত্রুটি: " + raw.slice(0, 180) : "Gemini API-তে সংযোগ করা যায়নি।";
}
const temporary = status => [429, 500, 502, 503, 504].includes(status);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function generateChat(contents) {
  if (!process.env.GEMINI_API_KEY) {
    const err = new Error("GEMINI_API_KEY Render Environment-এ যোগ করা হয়নি।"); err.status = 503; throw err;
  }
  const models = [...new Set([CHAT_MODEL, CHAT_FALLBACK_MODEL].filter(Boolean))];
  let lastError;
  for (let i = 0; i < models.length; i++) {
    const model = models[i], attempts = i === 0 ? 2 : 1;
    for (let attempt = 0; attempt < attempts; attempt++) {
      try {
        const response = await fetch(`${API_ROOT}/models/${model}:generateContent`, {
          method: "POST", headers: geminiHeaders(),
          body: JSON.stringify({ systemInstruction: { parts: [{ text: persona }] }, contents, generationConfig: { maxOutputTokens: 1024 } }),
          signal: AbortSignal.timeout(30000)
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          const err = new Error(errorMessage(data, response.status));
          err.status = response.status; lastError = err;
          console.error("Gemini chat model error:", model, response.status, String(data?.error?.message || "").slice(0, 160));
          if (!temporary(response.status)) throw err;
          if (attempt + 1 < attempts) { await wait(1200); continue; }
          break;
        }
        const reply = data.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("").trim();
        if (!reply) { lastError = Object.assign(new Error("Gemini কোনো উত্তর দেয়নি। আবার চেষ্টা করো।"), { status: 502 }); break; }
        return { reply, model, fallbackUsed: i > 0 };
      } catch (err) {
        if (err.name === "TimeoutError" || err.name === "AbortError") {
          lastError = Object.assign(new Error("Gemini উত্তর দিতে বেশি সময় নিয়েছে। আবার চেষ্টা করো।"), { status: 504 });
          console.error("Gemini chat timeout:", model); break;
        }
        if (err.status) { lastError = err; if (!temporary(err.status)) throw err; break; }
        console.error("Gemini chat connection error:", model, err.message);
        lastError = Object.assign(new Error("Gemini-র সঙ্গে সংযোগ করা যায়নি। ইন্টারনেট বা সার্ভার সমস্যা হতে পারে।"), { status: 502 }); break;
      }
    }
  }
  throw lastError || new Error("Gemini থেকে উত্তর পাওয়া যায়নি।");
}
app.get("/api/status", (_req, res) => {
  const ready = Boolean(process.env.GEMINI_API_KEY);
  res.json({ chatReady: ready, imageReady: ready, videoReady: false, chatProvider: ready ? "Google Gemini" : "Gemini API Key যোগ করা বাকি", chatModel: CHAT_MODEL, fallbackModel: CHAT_FALLBACK_MODEL, imageProvider: "Gemini Nano Banana 3", imageModel: IMAGE_MODEL, providerCount: ready ? 1 : 0 });
});
app.get("/api/providers", (_req, res) => {
  const configured = Boolean(process.env.GEMINI_API_KEY);
  res.json({ providers: [{ id: "gemini", name: "Google Gemini", envName: "GEMINI_API_KEY", configured, model: CHAT_MODEL, fallbackModel: CHAT_FALLBACK_MODEL, priority: 1, enabled: true }], image: [{ id: "gemini-image", name: "Gemini Nano Banana 3", envName: "GEMINI_API_KEY", configured, model: IMAGE_MODEL, enabled: true }] });
});
app.post("/api/providers/test", async (req, res) => {
  if (req.body?.id !== "gemini") return res.status(404).json({ ok: false, error: "শুধু Gemini ব্যবহার করা হচ্ছে।" });
  try {
    const result = await generateChat([{ role: "user", parts: [{ text: "Reply with exactly: OK" }] }]);
    res.json({ ok: true, provider: "Google Gemini", model: result.model, fallbackUsed: result.fallbackUsed, reply: result.reply });
  } catch (err) { res.status(err.status || 502).json({ ok: false, error: err.message || "Gemini connection test failed" }); }
});
app.post("/api/chat", async (req, res) => {
  const messages = Array.isArray(req.body?.messages) ? req.body.messages.slice(-20) : [];
  const contents = messages.filter(m => ["user", "assistant"].includes(m.role) && typeof m.content === "string" && m.content.trim())
    .map(m => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content.slice(0, 8000) }] }));
  if (!contents.length) return res.status(400).json({ error: "একটি মেসেজ লিখুন।" });
  try {
    const result = await generateChat(contents);
    res.json({ reply: result.reply, provider: "Google Gemini", model: result.model, fallbackUsed: result.fallbackUsed });
  } catch (err) {
    console.error("Gemini chat request failed:", err.status || "unknown", err.message);
    res.status(err.status || 502).json({ error: err.message || "Gemini-র সঙ্গে সংযোগ করা যায়নি।" });
  }
});
app.post("/api/image", async (req, res) => {
  const prompt = String(req.body?.prompt || "").trim();
  if (!prompt) return res.status(400).json({ error: "ছবির বর্ণনা লিখুন।" });
  if (prompt.length > 3000) return res.status(400).json({ error: "প্রম্পট ৩০০০ অক্ষরের মধ্যে রাখুন।" });
  if (!process.env.GEMINI_API_KEY) return res.status(503).json({ error: "ছবি তৈরির জন্য GEMINI_API_KEY Render Environment-এ যোগ করতে হবে।" });
  try {
    let response, data;
    for (let attempt = 0; attempt < 2; attempt++) {
      response = await fetch(`${API_ROOT}/interactions`, {
        method: "POST", headers: { ...geminiHeaders(), "Api-Revision": "2026-05-20" },
        body: JSON.stringify({ model: IMAGE_MODEL, input: prompt, response_format: { type: "image", mime_type: "image/png", aspect_ratio: "1:1", image_size: "1K" } }),
        signal: AbortSignal.timeout(150000)
      });
      data = await response.json().catch(() => ({}));
      if (response.ok || !temporary(response.status) || attempt === 1) break;
      console.error("Gemini image temporary error:", response.status); await wait(1800);
    }
    if (!response.ok) return res.status(response.status === 429 ? 429 : 502).json({ error: errorMessage(data, response.status) });
    let imageBlock = data.output_image;
    if (!imageBlock?.data && Array.isArray(data.steps)) {
      for (const step of data.steps) { const found = step?.content?.find(part => part?.type === "image" && part.data); if (found) { imageBlock = found; break; } }
    }
    if (!imageBlock?.data && Array.isArray(data.output)) {
      for (const item of data.output) {
        if (item?.type === "image" && item.data) { imageBlock = item; break; }
        const found = item?.content?.find?.(part => part?.type === "image" && part.data); if (found) { imageBlock = found; break; }
      }
    }
    if (!imageBlock?.data) { console.error("Gemini image response contained no image payload."); return res.status(502).json({ error: "Gemini উত্তর দিয়েছে, কিন্তু ছবির ফাইল পাওয়া যায়নি। Image model access পরীক্ষা করো।" }); }
    const mime = imageBlock.mime_type || imageBlock.mimeType || "image/png";
    res.json({ image: `data:${mime};base64,${imageBlock.data}`, provider: "Gemini Nano Banana 3", model: IMAGE_MODEL });
  } catch (err) {
    console.error("Gemini image generation failed:", err.name, err.message);
    res.status(err.name === "TimeoutError" ? 504 : 502).json({ error: err.name === "TimeoutError" ? "ছবি তৈরি হতে বেশি সময় লাগছে। একটু পরে আবার চেষ্টা করো।" : "Gemini দিয়ে ছবি তৈরি করা যায়নি। Model access ও quota পরীক্ষা করো।" });
  }
});
app.post("/api/video", (_req, res) => res.status(501).json({ error: "ভিডিও জেনারেশন পরে যুক্ত করা হবে।" }));
app.listen(port, "0.0.0.0", () => console.log(`Jibon AI চলছে: http://0.0.0.0:${port}`));
