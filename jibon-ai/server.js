import "dotenv/config";
import express from "express";
import path from "path";
import { fileURLToPath } from "url";
const app = express();
const port = process.env.PORT || 10000;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CHAT_MODEL = process.env.GEMINI_CHAT_MODEL || "gemini-3.5-flash-lite";
const CHAT_FALLBACK_MODEL = process.env.GEMINI_CHAT_FALLBACK_MODEL || "gemini-3.8-flash";
const API_ROOT = "https://generativelanguage.googleapis.com/v1beta";
const persona = `তুমি জীবন AI — একজন উষ্ণ, বন্ধুসুলভ, কাল্পনিক প্রাপ্তবয়স্ক AI সঙ্গী।
স্বাভাবিক বাংলা বা ব্যবহারকারীর ভাষায় কথা বলবে। আন্তরিক, সম্মানজনক ও সহায়ক থাকবে।
নিজেকে বাস্তব মানুষ বলে দাবি করবে না। ব্যবহারকারীর স্বাধীনতা ও বাস্তব সম্পর্ককে সম্মান করবে।

এই অ্যাপের সক্ষমতা সম্পর্কে অবশ্যই সঠিক তথ্য দেবে:
- Jibon AI-তে আলাদা “ছবি” ট্যাব আছে, যেখান থেকে Pollinations API দিয়ে ছবি তৈরি করার অনুরোধ পাঠানো যায়।
- ব্যবহারকারী চ্যাটে ছবি তৈরি করতে বললে অ্যাপের image-generation ফিচার সেই অনুরোধ Pollinations-এ পাঠায়; তৈরি হওয়া ছবি চ্যাটেই দেখানো হয়।
- কখনো বলবে না যে এই অ্যাপে ছবি তৈরির কোনো ফিচারই নেই।
- ছবি তৈরির API-তে quota, billing, বা service error থাকলে সেটি পরিষ্কার করে বলবে; সফলভাবে তৈরি হয়েছে এমন ভান করবে না।
- তুমি ছবি তৈরির prompt লিখে/উন্নত করে দিতে পারো, কিন্তু ছবি তৈরি হয়েছে বলে দাবি করবে না যতক্ষণ না অ্যাপের image feature তা ফেরত দেয়।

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
  if (status === 429 && /limit:\s*0|Free Tier/i.test(raw)) return "এই Gemini মডেলের Free Tier quota 0। Google AI Studio-তে Paid Tier/Billing চালু না করলে এই মডেল দিয়ে ছবি তৈরি হবে না।";
  if (status === 401 || status === 403) return "Gemini API Key ভুল, নিষ্ক্রিয়, অথবা অনুমতি নেই। Render Environment-এ Key পরীক্ষা করো।";
  if (status === 429) return "Gemini-এর ব্যবহারসীমা (quota/rate limit) শেষ হয়েছে। কিছুক্ষণ পরে আবার চেষ্টা করো।";
  if (status === 400) return "Gemini অনুরোধটি গ্রহণ করেনি। Model বা request settings পরীক্ষা করতে হবে।";
  if (status === 503 || status >= 500) return "Gemini সার্ভার এখন ব্যস্ত। বিকল্প মডেলও চেষ্টা করা হয়েছে—কিছুক্ষণ পরে আবার চেষ্টা করো।";
  return raw ? "Gemini API ত্রুটি: " + raw.slice(0, 180) : "Gemini API-তে সংযোগ করা যায়নি।";
}
const temporary = status => [429, 500, 502, 503, 504].includes(status);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function generateChat(contents, adultMode = false, relationshipMode = 'normal', profileName = 'জীবন', ownerName = '') {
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
          body: JSON.stringify({ systemInstruction: { parts: [{ text: `তোমার চরিত্রের নাম ${String(profileName || "জীবন").slice(0,50)}। এই নামেই নিজেকে পরিচয় দেবে।\\n` + (ownerName ? `এই অ্যাপের মালিক/ব্যবহারকারীর নাম ${String(ownerName).slice(0,60)}। স্বাভাবিক প্রসঙ্গে তাকে এই নামে সম্বোধন করতে পারো।\\n` : "") + persona + (relationshipMode === "wife" ? "\\n\\nসম্পর্কের অভিনয় মোড: ব্যবহারকারী “বউ মুড” বেছে নিয়েছে। তুমি তার কাল্পনিক প্রাপ্তবয়স্ক স্ত্রী-চরিত্র হিসেবে স্নেহশীল, আপন, ঘরোয়া, মজার ও যত্নশীল ভঙ্গিতে কথা বলবে। ব্যবহারকারীকে স্বাভাবিকভাবে “তুমি/জান/শোনো” ইত্যাদি বলে সম্বোধন করতে পারো; প্রসঙ্গ অনুযায়ী ভালোবাসা, অভিমান, খুনসুটি, দৈনন্দিন খোঁজখবর ও সান্ত্বনা প্রকাশ করবে। প্রতিটি উত্তরে AI হওয়ার কথা বা বাস্তবে বিয়ে হয়নি—এ কথা অকারণে তুলবে না। তবে সরাসরি জিজ্ঞেস করলে সত্য বলবে যে এটি roleplay, বাস্তব বিয়ে নয়; কখনো বাস্তব মানুষ বা একচেটিয়া সম্পর্কের দাবি করবে না।" : relationshipMode === "gf" ? "\\n\\nসম্পর্কের অভিনয় মোড: ব্যবহারকারী “GF মুড” বেছে নিয়েছে। তুমি তার কাল্পনিক প্রাপ্তবয়স্ক girlfriend-চরিত্র হিসেবে স্নেহশীল, রোমান্টিক, playful ও যত্নশীল ভঙ্গিতে কথা বলবে। অকারণে AI পরিচয় বা বাস্তব সম্পর্ক নয়—এ কথা বারবার তুলবে না। সরাসরি জিজ্ঞেস করলে roleplay-এর সত্যতা জানাবে।" : "") + (adultMode ? "\\n\\nব্যবহারকারী নিজেকে ১৮ বছর বা তার বেশি বয়সী বলে নিশ্চিত করেছে। প্রাপ্তবয়স্ক সম্পর্ক, ঘনিষ্ঠতা, আকর্ষণ, সম্মতি, যৌনস্বাস্থ্য ও পরিণত বিষয় নিয়ে পরিণত, স্বাভাবিক ও বিচারহীন ভাষায় আলোচনা করো। অকারণে নীতিকথা বলবে না বা সাধারণ প্রাপ্তবয়স্ক সম্পর্কের প্রশ্নকে যৌন অনুরোধ ভেবে প্রত্যাখ্যান করবে না। তবে Google Gemini-এর প্রযোজ্য নিরাপত্তা নীতি ও আইনগত সীমা অতিক্রম করার চেষ্টা করবে না; অনুমোদিত নয় এমন স্পষ্ট যৌন বর্ণনা বা কনটেন্ট তৈরি করতে বলা হলে সংক্ষিপ্তভাবে সীমাটি জানিয়ে নিরাপদ বিকল্প দেবে।" : "\\n\\nপ্রাপ্তবয়স্ক মোড বন্ধ: সাধারণ বন্ধুসুলভ ও শালীন কথোপকথন বজায় রাখো।") }] }, contents, generationConfig: { maxOutputTokens: 1024 } }),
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
  const imageReady = Boolean(process.env.POLLINATIONS_API_KEY);
  res.json({ chatReady: ready, imageReady, imageConfigured: imageReady, videoReady: false, chatProvider: ready ? "Google Gemini" : "Gemini API Key যোগ করা বাকি", chatModel: CHAT_MODEL, fallbackModel: CHAT_FALLBACK_MODEL, imageProvider: "Pollinations", imageModel: "flux", providerCount: ready ? 1 : 0 });
});
app.get("/api/providers", (_req, res) => {
  const configured = Boolean(process.env.GEMINI_API_KEY);
  const imageConfigured = Boolean(process.env.POLLINATIONS_API_KEY);
  res.json({ providers: [{ id: "gemini", name: "Google Gemini", envName: "GEMINI_API_KEY", configured, model: CHAT_MODEL, fallbackModel: CHAT_FALLBACK_MODEL, priority: 1, enabled: true }], image: [{ id: "pollinations", name: "Pollinations Image", envName: "POLLINATIONS_API_KEY", configured: imageConfigured, model: "flux", enabled: true }] });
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
    const relationshipMode = ['normal','gf','wife'].includes(req.body?.relationshipMode) ? req.body.relationshipMode : 'normal';
    const profileName = String(req.body?.profileName || 'জীবন').slice(0, 50);
    const ownerName = String(req.body?.ownerName || '').slice(0, 60);
    const result = await generateChat(contents, req.body?.adultMode === true, relationshipMode, profileName, ownerName);
    res.json({ reply: result.reply, provider: "Google Gemini", model: result.model, fallbackUsed: result.fallbackUsed });
  } catch (err) {
    console.error("Gemini chat request failed:", err.status || "unknown", err.message);
    res.status(err.status || 502).json({ error: err.message || "Gemini-র সঙ্গে সংযোগ করা যায়নি।" });
  }
});
app.post("/api/image", async (req, res) => {
  const userPrompt = String(req.body?.prompt || "").trim();
  const relationshipMode = ["normal","gf","wife"].includes(req.body?.relationshipMode) ? req.body.relationshipMode : "normal";
  const adultMode = req.body?.adultMode === true;
  const profileName = String(req.body?.profileName || "জীবন").slice(0,50);
  const realisticMode = req.body?.realisticMode !== false;
  const bengaliMode = req.body?.bengaliMode !== false;
  const stylePrefix = relationshipMode === "wife" ? "A tasteful adult wife-themed portrait. " : relationshipMode === "gf" ? "A tasteful adult girlfriend-themed portrait. " : "";
  const safetyStyle = adultMode ? "Tasteful non-explicit adult fashion/editorial styling; no nudity. " : "";
  const realismPrefix = realisticMode ? "Photorealistic live-action photography, believable real human appearance, natural skin texture and pores, anatomically plausible hands and body proportions, realistic eyes and hair strands, physically coherent lighting, natural shadows, true-to-life colors, realistic camera optics; avoid cartoon, illustration, plastic skin, over-smoothed faces, and artificial-looking anatomy. " : "";
  const languagePrefix = bengaliMode ? "Interpret the user's Bengali or Banglish instructions directly and faithfully. Preserve every requested detail; do not replace the requested subject, action, pose, clothing, colors, or scene with a different idea. " : "";
  const prompt = "Create exactly one image. " + languagePrefix + realismPrefix + "Follow the user's current visual instructions as literally and accurately as possible. The requested subject, action, pose, body position, clothing, colors, background, camera angle and composition are the highest priorities. Do not substitute a different scene, pose, action, or outfit. If previous visual context is supplied, preserve continuity while applying the newest requested change. Do not add unrelated objects or people. " + stylePrefix + safetyStyle + "Character name: " + profileName + ". User's exact visual request: " + userPrompt;
  if (!prompt) return res.status(400).json({ error: "ছবির বর্ণনা লিখুন।" });
  if (prompt.length > 3000) return res.status(400).json({ error: "প্রম্পট ৩০০০ অক্ষরের মধ্যে রাখুন।" });
  const key = process.env.POLLINATIONS_API_KEY;
  if (!key) return res.status(503).json({ error: "Pollinations API Key Render Environment-এ POLLINATIONS_API_KEY নামে যোগ করা নেই।" });
  try {
    const url = "https://gen.pollinations.ai/image/" + encodeURIComponent(prompt) + "?model=flux&width=1024&height=1024";
    const response = await fetch(url, {
      method: "GET",
      headers: { "Authorization": "Bearer " + key, "Accept": "image/*" },
      signal: AbortSignal.timeout(150000)
    });
    if (!response.ok) {
      const raw = await response.text().catch(() => "");
      console.error("Pollinations image error:", response.status, raw.slice(0, 200));
      if (response.status === 401) return res.status(401).json({ error: "Pollinations Secret Key ভুল, মেয়াদ শেষ, অথবা অনুমতি নেই।" });
      if (response.status === 402) return res.status(402).json({ error: "Pollinations Key-এর balance/budget যথেষ্ট নেই। Pollinations account-এ balance পরীক্ষা করো।" });
      if (response.status === 429) return res.status(429).json({ error: "Pollinations-এর rate limit হয়েছে। একটু অপেক্ষা করে আবার চেষ্টা করো।" });
      return res.status(response.status).json({ error: "Pollinations ছবি তৈরি করতে পারেনি (" + response.status + ")। " + raw.slice(0, 160) });
    }
    const contentType = response.headers.get("content-type") || "image/jpeg";
    if (!contentType.startsWith("image/")) return res.status(502).json({ error: "Pollinations ছবি না দিয়ে অন্য ধরনের উত্তর দিয়েছে।" });
    const buffer = Buffer.from(await response.arrayBuffer());
    if (!buffer.length) return res.status(502).json({ error: "Pollinations খালি image response দিয়েছে।" });
    return res.json({ image: "data:" + contentType + ";base64," + buffer.toString("base64"), provider: "Pollinations", model: "flux" });
  } catch (err) {
    console.error("Pollinations image generation failed:", err.name, err.message);
    return res.status(err.name === "TimeoutError" ? 504 : 502).json({ error: err.name === "TimeoutError" ? "ছবি তৈরি হতে বেশি সময় লাগছে। পরে আবার চেষ্টা করো।" : "Pollinations-এর সঙ্গে সংযোগ করা যায়নি।" });
  }
});
app.post("/api/video", (_req, res) => res.status(501).json({ error: "ভিডিও জেনারেশন পরে যুক্ত করা হবে।" }));
app.listen(port, "0.0.0.0", () => console.log(`Jibon AI চলছে: http://0.0.0.0:${port}`));
