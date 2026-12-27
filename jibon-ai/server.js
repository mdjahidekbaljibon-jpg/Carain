import "dotenv/config";
import express from "express";
import path from "path";
import { fileURLToPath } from "url";

const app = express();
const port = process.env.PORT || 10000;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CHAT_MODEL = process.env.GEMINI_CHAT_MODEL || "gemini-3.8-flash";
const IMAGE_MODEL = process.env.GEMINI_IMAGE_MODEL || "gemini-nano-banana-3";
const API_ROOT = "https://generativelanguage.googleapis.com/v1beta";

app.use(express.json({ limit: "20mb" }));
app.use(express.static(path.join(__dirname, "public")));

const persona = `তুমি জীবন AI — একজন উষ্ণ, বন্ধুসুলভ, কাল্পনিক প্রাপ্তবয়স্ক AI সঙ্গী।
স্বাভাবিক বাংলা বা ব্যবহারকারীর ভাষায় কথা বলবে। আন্তরিক, সম্মানজনক ও সহায়ক থাকবে।
নিজেকে বাস্তব মানুষ বলে দাবি করবে না। ব্যবহারকারীর স্বাধীনতা ও বাস্তব সম্পর্ককে সম্মান করবে।
নিরাপত্তা, সম্মতি ও আইনসম্মত সীমা মেনে চলবে।`;

function geminiHeaders() {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY_MISSING");
  return { "Content-Type": "application/json", "x-goog-api-key": key };
}
function safeGeminiError(data, status) {
  const message = data?.error?.message || "";
  console.error("Gemini API error:", status, message.slice(0, 400));
  if (status === 401 || status === 403) return "Gemini API Key ভুল বা অনুমতি নেই।";
  if (status === 429) return "Gemini quota বা rate limit শেষ হয়েছে। পরে আবার চেষ্টা করো।";
  if (status === 400) return "Gemini অনুরোধটি গ্রহণ করেনি। Prompt বা model settings পরীক্ষা করো।";
  if (status >= 500) return "Gemini সার্ভার সাময়িকভাবে ব্যস্ত। একটু পরে আবার চেষ্টা করো।";
  return "Gemini API-তে সংযোগ করা যায়নি।";
}

app.get("/api/status", (_req, res) => {
  const ready = Boolean(process.env.GEMINI_API_KEY);
  res.json({
    chatReady: ready,
    imageReady: ready,
    videoReady: false,
    chatProvider: ready ? "Google Gemini" : "Gemini API Key যোগ করা বাকি",
    imageProvider: "Gemini Nano Banana 3",
    providerCount: ready ? 1 : 0
  });
});

app.get("/api/providers", (_req, res) => {
  const configured = Boolean(process.env.GEMINI_API_KEY);
  res.json({
    providers: [{
      id: "gemini", name: "Google Gemini", envName: "GEMINI_API_KEY",
      configured, model: CHAT_MODEL, priority: 1, enabled: true
    }],
    image: [{
      id: "gemini-image", name: "Gemini Nano Banana 3", envName: "GEMINI_API_KEY",
      configured, model: IMAGE_MODEL, enabled: true
    }]
  });
});

app.post("/api/providers/test", async (req, res) => {
  if (req.body?.id !== "gemini") return res.status(404).json({ ok: false, error: "শুধু Gemini ব্যবহার করা হচ্ছে।" });
  if (!process.env.GEMINI_API_KEY) return res.status(400).json({ ok: false, error: "GEMINI_API_KEY Render Environment-এ যোগ করা হয়নি।" });
  try {
    const response = await fetch(`${API_ROOT}/models/${CHAT_MODEL}:generateContent`, {
      method: "POST", headers: geminiHeaders(),
      body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: "Reply with exactly: OK" }] }], generationConfig: { maxOutputTokens: 8 } }),
      signal: AbortSignal.timeout(30000)
    });
    const data = await response.json();
    if (!response.ok) return res.status(502).json({ ok: false, error: safeGeminiError(data, response.status) });
    res.json({ ok: true, provider: "Google Gemini", reply: data.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("") || "Connected" });
  } catch (err) {
    console.error("Gemini connection test failed:", err?.message);
    res.status(502).json({ ok: false, error: err.name === "TimeoutError" ? "Gemini উত্তর দিতে সময় নিচ্ছে।" : "Gemini-র সঙ্গে সংযোগ করা যায়নি।" });
  }
});

app.post("/api/chat", async (req, res) => {
  const messages = Array.isArray(req.body.messages) ? req.body.messages.slice(-20) : [];
  const contents = messages
    .filter(m => ["user", "assistant"].includes(m.role) && typeof m.content === "string")
    .map(m => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content.slice(0, 8000) }] }));
  if (!contents.length) return res.status(400).json({ error: "একটি মেসেজ লিখুন।" });
  if (!process.env.GEMINI_API_KEY) return res.status(503).json({ error: "GEMINI_API_KEY Render Environment-এ যোগ করা বাকি।" });
  try {
    const response = await fetch(`${API_ROOT}/models/${CHAT_MODEL}:generateContent`, {
      method: "POST", headers: geminiHeaders(),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: persona }] },
        contents,
        generationConfig: { maxOutputTokens: 1024 }
      }),
      signal: AbortSignal.timeout(60000)
    });
    const data = await response.json();
    if (!response.ok) return res.status(502).json({ error: safeGeminiError(data, response.status) });
    const reply = data.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("").trim();
    if (!reply) return res.status(502).json({ error: "Gemini কোনো উত্তর দেয়নি। আবার চেষ্টা করো।" });
    res.json({ reply, provider: "Google Gemini" });
  } catch (err) {
    console.error("Gemini chat error:", err?.message);
    res.status(err.name === "TimeoutError" ? 504 : 502).json({ error: err.name === "TimeoutError" ? "Gemini উত্তর দিতে বেশি সময় নিচ্ছে। আবার চেষ্টা করো।" : "Gemini-র সঙ্গে সংযোগ করা যায়নি।" });
  }
});

app.post("/api/image", async (req, res) => {
  const prompt = String(req.body?.prompt || "").trim();
  if (!prompt) return res.status(400).json({ error: "ছবির বর্ণনা লিখুন।" });
  if (prompt.length > 3000) return res.status(400).json({ error: "প্রম্পট ৩০০০ অক্ষরের মধ্যে রাখুন।" });
  if (!process.env.GEMINI_API_KEY) return res.status(503).json({ error: "ছবি তৈরির জন্যও GEMINI_API_KEY Render Environment-এ যোগ করতে হবে।" });
  try {
    const response = await fetch(`${API_ROOT}/interactions`, {
      method: "POST",
      headers: { ...geminiHeaders(), "Api-Revision": "2026-05-20" },
      body: JSON.stringify({
        model: IMAGE_MODEL,
        input: prompt,
        response_format: { type: "image", mime_type: "image/png", aspect_ratio: "1:1", image_size: "1K" }
      }),
      signal: AbortSignal.timeout(180000)
    });
    const data = await response.json();
    if (!response.ok) return res.status(502).json({ error: safeGeminiError(data, response.status) });
    let imageBlock = data.output_image;
    if (!imageBlock?.data && Array.isArray(data.output)) {
      for (const item of data.output) {
        if (item?.type === "image" && item.data) { imageBlock = item; break; }
        if (Array.isArray(item?.content)) {
          const found = item.content.find(part => part?.type === "image" && part.data);
          if (found) { imageBlock = found; break; }
        }
      }
    }
    if (!imageBlock?.data) {
      console.error("Gemini image response had no image payload.");
      return res.status(502).json({ error: "Gemini উত্তর দিয়েছে, কিন্তু ছবির ফাইল পাওয়া যায়নি। Image model access পরীক্ষা করো।" });
    }
    const mime = imageBlock.mime_type || imageBlock.mimeType || "image/png";
    res.json({ image: `data:${mime};base64,${imageBlock.data}`, provider: "Gemini Nano Banana 3" });
  } catch (err) {
    console.error("Gemini image generation error:", err?.message);
    res.status(err.name === "TimeoutError" ? 504 : 502).json({ error: err.name === "TimeoutError" ? "ছবি তৈরি হতে বেশি সময় লাগছে। আবার চেষ্টা করো।" : "Gemini দিয়ে ছবি তৈরি করা যায়নি। Model access ও quota পরীক্ষা করো।" });
  }
});

app.post("/api/video", (_req, res) => res.status(501).json({ error: "ভিডিও জেনারেশন পরে যুক্ত করা হবে।" }));
app.listen(port, "0.0.0.0", () => console.log(`Jibon AI চলছে: http://0.0.0.0:${port}`));
