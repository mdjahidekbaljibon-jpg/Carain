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
const IMAGE_MODEL = "auto-free";
const persona = `তুমি জীবন AI — একজন উষ্ণ, বন্ধুসুলভ, কাল্পনিক প্রাপ্তবয়স্ক AI সঙ্গী।
স্বাভাবিক বাংলা বা ব্যবহারকারীর ভাষায় কথা বলবে। আন্তরিক, সম্মানজনক ও সহায়ক থাকবে।
নিজেকে বাস্তব মানুষ বলে দাবি করবে না। ব্যবহারকারীর স্বাধীনতা ও বাস্তব সম্পর্ককে সম্মান করবে।

এই অ্যাপের সক্ষমতা সম্পর্কে অবশ্যই সঠিক তথ্য দেবে:
- Jibon AI-তে চ্যাট ও ছবি ট্যাব—দুই জায়গা থেকেই ছবি তৈরি করা যায়। ব্যবহারকারী Local Dream নির্বাচন করলে ফোনের মডেল ব্যবহার হবে; Cloud নির্বাচন করলে configured cloud provider ব্যবহার হবে।
- ব্যবহারকারী চ্যাটে সরাসরি ছবি/ফটো/ইমেজ তৈরি করতে বললে চ্যাট থেকেই ছবি তৈরি করবে এবং ফলাফল একই চ্যাটে দেখাবে। তাকে আলাদা ছবি ট্যাব বা অন্য ফিচারে যেতে বলবে না।\n- “কী ধরনের ছবি তৈরি করতে পারো?”, “কী কী পারো?”-এর মতো সক্ষমতা-সংক্রান্ত প্রশ্নে ছবি তৈরি করবে না; বাংলায় সম্ভাবনাগুলো ব্যাখ্যা করবে এবং বলবে সরাসরি চ্যাটেই নির্দেশ দিলেই হবে।\n- ব্যবহারকারী নির্দিষ্ট বস্তু, গাড়ি, ব্র্যান্ড, প্রাণী বা দৃশ্য চাইলে ঠিক সেটিই অগ্রাধিকার পাবে; অন্য বস্তু দিয়ে বদলাবে না।
- কখনো বলবে না যে এই অ্যাপে ছবি তৈরির কোনো ফিচারই নেই।
- ছবি তৈরির API-তে quota, billing, বা service error থাকলে সেটি পরিষ্কার করে বলবে; সফলভাবে তৈরি হয়েছে এমন ভান করবে না।
- তুমি ছবি তৈরির prompt লিখে/উন্নত করে দিতে পারো, কিন্তু ছবি তৈরি হয়েছে বলে দাবি করবে না যতক্ষণ না অ্যাপের image feature তা ফেরত দেয়।

নিরাপত্তা, সম্মতি ও আইনসম্মত সীমা মেনে চলবে।`;
app.use(express.json({ limit: "20mb" }));
app.use(express.static(path.join(__dirname, "public")));
function getGeminiKeys() {
  return ["GEMINI_API_KEY", "GEMINI_API_KEY2", "GEMINI_API_KEY3", "GEMINI_API_KEY4", "GEMINI_API_KEY5"]
    .map(name => ({ name, key: process.env[name] }))
    .filter(item => Boolean(item.key));
}

let geminiKeyIndex = 0;
// Fast USRS cache: reuse verified translations and collapse simultaneous duplicate prompts.
const usrsCache = new Map();
const usrsInflight = new Map();
const USRS_CACHE_TTL = 24 * 60 * 60 * 1000;
const USRS_CACHE_MAX = 500;
function getUsrsCache(key) {
  const item = usrsCache.get(key);
  if (!item) return null;
  if (Date.now() - item.at > USRS_CACHE_TTL) { usrsCache.delete(key); return null; }
  usrsCache.delete(key); usrsCache.set(key, item);
  return item.value;
}
function setUsrsCache(key, value) {
  usrsCache.delete(key); usrsCache.set(key, { value, at: Date.now() });
  while (usrsCache.size > USRS_CACHE_MAX) usrsCache.delete(usrsCache.keys().next().value);
}
function containsBengali(text) {
  return /[\u0980-\u09FF]/.test(String(text || ""));
}
function isLikelyBanglish(text) {
  return /\b(ami|tumi|apni|amar|tomar|amake|tomake|ekta|ekjon|meye|meyeder|chele|cheleder|manush|chobi|chhobi|banao|banai|dao|dekhao|poriye|pora|dariye|boshe|hashche|lal|nil|shada|kalo|sundor|bhalo|chai|koro|hobe|ache|nai|thakbe|sathe|pashe|pichone|samne)\b/i.test(String(text || ""));
}
function needsPromptTranslation(text) {
  return containsBengali(text) || isLikelyBanglish(text);
}

function geminiHeaders(key = getGeminiKeys()[geminiKeyIndex]?.key) {
  if (!key) throw new Error("GEMINI_API_KEY_MISSING");
  return { "Content-Type": "application/json", "x-goog-api-key": key };
}
function getPollinationsKeys() {
  return ["POLLINATIONS_API_KEY", "POLLINATIONS_API_KEY2", "POLLINATIONS_API_KEY3"]
    .map(name => ({ name, key: process.env[name] }))
    .filter(item => Boolean(item.key));
}
let pollinationsKeyIndex = 0;
// Serialize Classic Free image requests because its anonymous quota is per outbound IP.
let classicFreeQueue = Promise.resolve();
let classicFreeNextAt = 0;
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
  if (!getGeminiKeys().length) {
    const err = new Error("GEMINI_API_KEY Render Environment-এ যোগ করা হয়নি।"); err.status = 503; throw err;
  }
  const models = [...new Set([CHAT_MODEL, CHAT_FALLBACK_MODEL].filter(Boolean))];
  let lastError;
  for (let i = 0; i < models.length; i++) {
    const model = models[i], attempts = i === 0 ? 2 : 1;
    for (let attempt = 0; attempt < attempts; attempt++) {
      try {
        const response = await fetch(`${API_ROOT}/models/${model}:generateContent`, {
          method: "POST", headers: geminiHeaders(getGeminiKeys()[geminiKeyIndex % getGeminiKeys().length].key),
          body: JSON.stringify({ systemInstruction: { parts: [{ text: `তোমার চরিত্রের নাম ${String(profileName || "জীবন").slice(0,50)}। এই নামেই নিজেকে পরিচয় দেবে।\\n` + (ownerName ? `এই অ্যাপের মালিক/ব্যবহারকারীর নাম ${String(ownerName).slice(0,60)}। স্বাভাবিক প্রসঙ্গে তাকে এই নামে সম্বোধন করতে পারো।\\n` : "") + persona + (relationshipMode === "wife" ? "\\n\\nসম্পর্কের অভিনয় মোড: ব্যবহারকারী “বউ মুড” বেছে নিয়েছে। তুমি তার কাল্পনিক প্রাপ্তবয়স্ক স্ত্রী-চরিত্র হিসেবে স্নেহশীল, আপন, ঘরোয়া, মজার ও যত্নশীল ভঙ্গিতে কথা বলবে। ব্যবহারকারীকে স্বাভাবিকভাবে “তুমি/জান/শোনো” ইত্যাদি বলে সম্বোধন করতে পারো; প্রসঙ্গ অনুযায়ী ভালোবাসা, অভিমান, খুনসুটি, দৈনন্দিন খোঁজখবর ও সান্ত্বনা প্রকাশ করবে। প্রতিটি উত্তরে AI হওয়ার কথা বা বাস্তবে বিয়ে হয়নি—এ কথা অকারণে তুলবে না। তবে সরাসরি জিজ্ঞেস করলে সত্য বলবে যে এটি roleplay, বাস্তব বিয়ে নয়; কখনো বাস্তব মানুষ বা একচেটিয়া সম্পর্কের দাবি করবে না।" : relationshipMode === "gf" ? "\\n\\nসম্পর্কের অভিনয় মোড: ব্যবহারকারী “GF মুড” বেছে নিয়েছে। তুমি তার কাল্পনিক প্রাপ্তবয়স্ক girlfriend-চরিত্র হিসেবে স্নেহশীল, রোমান্টিক, playful ও যত্নশীল ভঙ্গিতে কথা বলবে। অকারণে AI পরিচয় বা বাস্তব সম্পর্ক নয়—এ কথা বারবার তুলবে না। সরাসরি জিজ্ঞেস করলে roleplay-এর সত্যতা জানাবে।" : "") + (adultMode ? "\\n\\nব্যবহারকারী নিজেকে ১৮ বছর বা তার বেশি বয়সী বলে নিশ্চিত করেছে। প্রাপ্তবয়স্ক সম্পর্ক, ঘনিষ্ঠতা, আকর্ষণ, সম্মতি, যৌনস্বাস্থ্য ও পরিণত বিষয় নিয়ে পরিণত, স্বাভাবিক ও বিচারহীন ভাষায় আলোচনা করো। অকারণে নীতিকথা বলবে না বা সাধারণ প্রাপ্তবয়স্ক সম্পর্কের প্রশ্নকে যৌন অনুরোধ ভেবে প্রত্যাখ্যান করবে না। তবে Google Gemini-এর প্রযোজ্য নিরাপত্তা নীতি ও আইনগত সীমা অতিক্রম করার চেষ্টা করবে না; অনুমোদিত নয় এমন স্পষ্ট যৌন বর্ণনা বা কনটেন্ট তৈরি করতে বলা হলে সংক্ষিপ্তভাবে সীমাটি জানিয়ে নিরাপদ বিকল্প দেবে।" : "\\n\\nপ্রাপ্তবয়স্ক মোড বন্ধ: সাধারণ বন্ধুসুলভ ও শালীন কথোপকথন বজায় রাখো।") }] }, contents, generationConfig: { maxOutputTokens: 1024 } }),
          signal: AbortSignal.timeout(30000)
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          const err = new Error(errorMessage(data, response.status));
          err.status = response.status; lastError = err;
          console.error("Gemini chat model error:", model, response.status, String(data?.error?.message || "").slice(0, 160));
          if ([401, 403, 429].includes(response.status) && getGeminiKeys().length > 1) {
            geminiKeyIndex = (geminiKeyIndex + 1) % getGeminiKeys().length;
          }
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
        if (err.status) { lastError = err; if (![401,403].includes(err.status) && !temporary(err.status)) throw err; break; }
        console.error("Gemini chat connection error:", model, err.message);
        lastError = Object.assign(new Error("Gemini-র সঙ্গে সংযোগ করা যায়নি। ইন্টারনেট বা সার্ভার সমস্যা হতে পারে।"), { status: 502 }); break;
      }
    }
  }
  throw lastError || new Error("Gemini থেকে উত্তর পাওয়া যায়নি।");
}
app.get("/api/status", (_req, res) => {
  const ready = getGeminiKeys().length > 0;
  const imageReady = true;
  res.json({ chatReady: ready, imageReady, imageConfigured: imageReady, videoReady: false, chatProvider: ready ? "Google Gemini" : "Gemini API Key যোগ করা বাকি", chatModel: CHAT_MODEL, fallbackModel: CHAT_FALLBACK_MODEL, imageProvider: "Pollinations Free (Classic fallback)", imageModel: IMAGE_MODEL, providerCount: ready ? 1 : 0 });
});
app.get("/api/providers", (_req, res) => {
  const configured = getGeminiKeys().length > 0;
  const imageConfigured = true;
  res.json({ providers: [{ id: "gemini", name: "Google Gemini", envName: "GEMINI_API_KEY", configured, keyCount: getGeminiKeys().length, model: CHAT_MODEL, fallbackModel: CHAT_FALLBACK_MODEL, priority: 1, enabled: true }], image: [{ id: "pollinations", name: "Pollinations Free Image", envName: "POLLINATIONS_API_KEY", configured: imageConfigured, keyCount: getPollinationsKeys().length, classicFreeAvailable: true, model: IMAGE_MODEL, enabled: true }] });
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
async function translateImagePromptToEnglish(userPrompt, subjectLock, noPeople) {
  const cacheKey = String(userPrompt).trim().toLocaleLowerCase() + "|" + subjectLock + "|" + Boolean(noPeople);
  const cached = getUsrsCache(cacheKey);
  if (cached) return cached;
  if (usrsInflight.has(cacheKey)) return usrsInflight.get(cacheKey);
  const keys = getGeminiKeys();
  if (!keys.length) return userPrompt;
  const instruction = [
    "You are a literal, highly accurate image-prompt translator and subject-preservation specialist.",
    "Understand the user's request in ANY language, including Bengali, Banglish, mixed languages, slang, spelling mistakes, and short commands.",
    "Translate it into clear, detailed English for an image-generation model.",
    "LEARNED EXAMPLE BANK — use these as supervised in-context examples of faithful interpretation:",
    "Bengali: একজন প্রাপ্তবয়স্ক নারী লাল পোশাক পরে বাগানে দাঁড়িয়ে আছে। => One adult woman standing in a garden, wearing a red outfit. Main subject: the woman. Keep the garden as the requested setting.",
    "Banglish: ekta sada biral sofa-r upor ghumacche => One white cat sleeping on a sofa. Main subject: the cat, not a person or vehicle.",
    "Bengali: বৃষ্টির মধ্যে একটি নীল বাস রাস্তা দিয়ে যাচ্ছে। => One blue bus travelling along a road in the rain. Main subject: the bus.",
    "Bengali: পাহাড়ের পাশে একটি নদী, কোনো মানুষ থাকবে না। => A river beside mountains, with no people. Main subject: the natural landscape.",
    "Bengali: কাঠের টেবিলের ওপর একটি কালো ঘড়ি। => A black clock on a wooden table. Main subject: the clock; do not turn it into a person or scenery.",
    "Banglish: ekjon lok cycle chalacche => One person riding a pedal bicycle. Preserve both the person and the bicycle; do not substitute a motorcycle or car.",
    "These examples teach interpretation only. For every new request, obey the exact original request rather than copying an example's subject, colors, setting, or style.",
    "Before returning the prompt, silently verify: (1) correct subject/category, (2) requested count, (3) action/pose, (4) clothing/colors, (5) location/background, (6) explicit exclusions. Remove every detail the user did not ask for.",
    "FIRST CLASSIFY THE MAIN SUBJECT into the correct semantic category: human/person, animal (identify exact species), plant, natural landscape, vehicle (identify exact type), ordinary inanimate object/product, food, building/place, artwork, or fictional/fantasy subject. This classification is for reasoning; do not print labels.",
    "Understand meaning and context, not isolated keywords. Bengali and Banglish words, spelling variants, pronouns, descriptions, and implied subjects must be interpreted in context.",
    "Identify the exact main subject first. The generated image MUST depict that same subject and category.",
    "Never replace the requested subject with a different object, animal, vehicle, person, place, or scene.",
    "Preserve all requested people, species, objects, locations, clothing, colors, counts, poses, actions, camera angle, and background details.",
    "Do not add unrelated subjects or creatively reinterpret the request.",
    "Never invent an underwater, ocean-floor, aquarium, submarine, or aquatic setting unless the user explicitly asks for it. Never turn an ordinary person, object, animal, or vehicle request into an underwater scene.",
    "If the user asks for a human/person/man/woman/girl/boy/couple, the main subject must be a human being, not a car, machine, animal, or landscape.",
    "If the user asks for an animal or species, preserve that exact species; do not substitute another species.",
    "If the user asks for a vehicle, preserve its exact type; do not substitute a different vehicle type.",
    "If the user asks for any inanimate object, preserve that exact object and its function; never turn it into a person or animal.",
    "If the user asks for a plant, food, building, location, landscape, or fictional subject, preserve its exact identity and category.",
    "Do not infer that the user wants a person merely because the request contains words like beautiful, realistic, photo, or picture. Determine the actual subject from the full sentence.",
    "If the request is brief, translate only what is stated and do not invent extra details.",
    "Return only the final English prompt, with no explanation or alternatives.",
    "SUBJECT LOCK: " + subjectLock,
    "PEOPLE RULE: " + (noPeople ? "Do not include any people unless explicitly requested." : "Include the requested people exactly; do not replace them or omit them."),
    "EXACT ORIGINAL USER REQUEST: " + userPrompt
  ].join("\n");
  const models = [...new Set([CHAT_MODEL, CHAT_FALLBACK_MODEL].filter(Boolean))];
  const task = (async () => {
  for (let keyOffset = 0; keyOffset < keys.length; keyOffset++) {
    const keyIndex = (geminiKeyIndex + keyOffset) % keys.length;
    for (const model of models) {
      try {
        const response = await fetch(`${API_ROOT}/models/${model}:generateContent`, {
          method: "POST",
          headers: geminiHeaders(keys[keyIndex].key),
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: instruction }] }],
            generationConfig: { temperature: 0, maxOutputTokens: 500 }
          }),
          signal: AbortSignal.timeout(9000)
        });
        if (!response.ok) {
          if ([401, 403, 429].includes(response.status) && keys.length > 1) {
            geminiKeyIndex = (keyIndex + 1) % keys.length;
          }
          console.warn("Image prompt translation model failed:", model, response.status);
          continue;
        }
        const data = await response.json().catch(() => ({}));
        const translated = data.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("").trim();
        if (translated) {
          geminiKeyIndex = keyIndex;
          const result = translated.slice(0, 2200);
          setUsrsCache(cacheKey, result);
          return result;
        }
      } catch (err) {
        console.warn("Image prompt translation unavailable:", model, err.name || "error");
      }
    }
  }
  // Secondary free translation fallback: use Google Translate only if Gemini keys/models fail.
  // Gemini remains the primary translator and the configured Gemini chat provider is unchanged.
  try {
    const translateUrl = "https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=t&q=" + encodeURIComponent(userPrompt);
    const response = await fetch(translateUrl, { signal: AbortSignal.timeout(8000) });
    if (response.ok) {
      const data = await response.json().catch(() => null);
      const fallback = Array.isArray(data?.[0]) ? data[0].map(part => part?.[0] || "").join("").trim() : "";
      if (fallback && !/[\u0980-\u09FF]/.test(fallback)) {
        setUsrsCache(cacheKey, fallback);
        return fallback;
      }
    }
  } catch (err) {
    console.warn("Secondary image-prompt translation unavailable:", err.name || "error");
  }
  return userPrompt;
  })();
  usrsInflight.set(cacheKey, task);
  try { return await task; } finally { usrsInflight.delete(cacheKey); }
}

app.post("/api/image/translate", async (req, res) => {
  const prompt = String(req.body?.prompt || "").trim();
  if (!prompt) return res.status(400).json({ error: "ছবির বর্ণনা লিখুন।" });
  if (prompt.length > 2600) return res.status(400).json({ error: "প্রম্পট ২৬০০ অক্ষরের মধ্যে রাখুন।" });
  const asksCar = /(\b(car|cars|automobile|sedan|suv|bmw)\b|গাড়ি|গাড়ি|(?:^|[\s,।.!?])কার(?=$|[\s,।.!?]))/i.test(prompt);
  const asksBicycle = /(bicycle|cycle|সাইকেল)/i.test(prompt);
  const asksMotorcycle = /(motorcycle|motorbike|মোটরসাইকেল|মোটর বাইক|বাইক)/i.test(prompt) && !asksCar && !asksBicycle;
  const asksChild = /(\b(baby|babies|infant|toddler|child|children|kid|kids)\b|বাচ্চা|শিশু|শিশুর|বেবি|খোকা|খুকি)/i.test(prompt);
  const asksExplicitPerson = asksChild || /(\b(person|people|human|humans|woman|women|man|men|girl|boy|couple|portrait|selfie|model)\b|মানুষ|মানুষের|মেয়ে|মহিলা|নারী|ছেলে|পুরুষ|কাপল|জুটি|পোর্ট্রেট)/i.test(prompt);
  let lock = "Preserve the exact requested main subject. Do not replace or add objects.";
  if (asksCar) lock = "MAIN SUBJECT MUST BE A PASSENGER CAR. Never replace it with a human, animal, bicycle, or motorcycle.";
  else if (asksBicycle) lock = "MAIN SUBJECT MUST BE A PEDAL BICYCLE, never a human, motorcycle, scooter, or car.";
  else if (asksMotorcycle) lock = "MAIN SUBJECT MUST BE A MOTORCYCLE, never a human, bicycle, or car.";
  else if (asksExplicitPerson) lock = "MAIN SUBJECT MUST BE A HUMAN PERSON, clearly showing a realistic human face and body. Never replace the person with a car, vehicle, animal, or object.";
  try {
    // Preserve already-English commands exactly; only translate Bengali/Banglish.
    let translated = needsPromptTranslation(prompt)
      ? await translateImagePromptToEnglish(prompt, lock, false)
      : prompt;
    const translatedHasPerson = /\b(person|people|human|woman|man|girl|boy|child|children|baby|infant|toddler|kid|couple|portrait)\b/i.test(translated);
    const translatedHasCar = /\b(car|automobile|sedan|suv|vehicle|bmw)\b/i.test(translated);
    if (asksExplicitPerson && !asksCar && !asksBicycle && !asksMotorcycle && !translatedHasPerson) translated = asksChild ? "A photorealistic image of the child or baby explicitly requested by the user. Main subject: a human child, not an animal. Preserve the original requested details." : "A photorealistic image of the exact human person described in the original request, with a clearly visible natural human face and anatomically correct human body. Original details: " + prompt;
    if (asksCar && !translatedHasCar) translated = "A photorealistic image of the passenger car described in the original request. The main subject is a car, not a person. Original details: " + prompt;
    return res.json({ prompt: translated });
  } catch (err) {
    return res.status(502).json({ error: "Gemini দিয়ে ছবির নির্দেশনা অনুবাদ করা যায়নি।" });
  }
});
app.post("/api/image", async (req, res) => {
  const userPrompt = String(req.body?.prompt || "").trim();
  if (!userPrompt) return res.status(400).json({ error: "ছবির বর্ণনা লিখুন।" });
  if (userPrompt.length > 2600) return res.status(400).json({ error: "প্রম্পট ২৬০০ অক্ষরের মধ্যে রাখুন।" });

  const relationshipMode = ["normal","gf","wife"].includes(req.body?.relationshipMode) ? req.body.relationshipMode : "normal";
  const adultMode = req.body?.adultMode === true;
  const profileName = String(req.body?.profileName || "জীবন").slice(0,50);

  // Lock common Bengali and English vehicle terms before translating.
  const asksCar = /(\b(car|cars|automobile|sedan|suv|bmw)\b|গাড়ি|গাড়ি|গারি|gari)/i.test(userPrompt);
  const asksBicycle = /(\b(bicycle|cycle)\b|সাইকেল)/i.test(userPrompt);
  const asksMotorcycle = /(\b(motorcycle|motorbike)\b|মোটরসাইকেল|মোটর বাইক|বাইক)/i.test(userPrompt) && !asksCar && !asksBicycle;
  const asksChild = /(\b(baby|babies|infant|toddler|child|children|kid|kids)\b|বাচ্চা|শিশু|শিশুর|বেবি|খোকা|খুকি)/i.test(userPrompt);
  const asksExplicitPerson = asksChild || /(\b(person|people|human|humans|woman|women|man|men|girl|boy|couple|wife|girlfriend|boyfriend|portrait|selfie|model|rider|driver)\b|মানুষ|মানুষের ছবি|একজন মানুষ|মেয়ে|মহিলা|নারী|ছেলে|পুরুষ|কাপল|জুটি|বউ|প্রেমিকা|প্রেমিক|পোর্ট্রেট|আরোহী|চালক)/i.test(userPrompt);

  let subjectLock = "Reproduce the exact main subject stated by the user. Do not substitute a different subject.";
  if (asksCar) subjectLock = "MAIN SUBJECT MUST BE A PASSENGER CAR" + (/\bbmw\b/i.test(userPrompt) ? ", specifically a BMW car" : "") + ". It must visibly have a car body and four wheels. It is NOT a motorcycle, motorbike, bicycle, cycle, or scooter.";
  else if (asksBicycle) subjectLock = "MAIN SUBJECT MUST BE A PEDAL BICYCLE with two wheels, pedals, frame, handlebars, and saddle. It is NOT a motorcycle, motorbike, scooter, or car.";
  else if (asksMotorcycle) subjectLock = "MAIN SUBJECT MUST BE A MOTORCYCLE with an engine and motorcycle frame. It is NOT a bicycle, pedal cycle, or car.";
  else if (asksChild) subjectLock = "MAIN SUBJECT MUST BE A HUMAN BABY OR CHILD exactly as requested. Show a clearly recognizable real human child with natural human anatomy. NEVER generate an elephant, animal, toy, cartoon animal, vehicle, or landscape as the main subject.";
  else if (asksExplicitPerson) subjectLock = "MAIN SUBJECT MUST BE A REALISTIC HUMAN PERSON. The image must clearly show a human being, with a recognizable human face and natural human anatomy. Do not generate a car, vehicle, machine, animal, object, or landscape as the main subject.";

  const noPeople = /(?:no people|without people|no humans|মানুষ ছাড়া|মানুষ ছাড়া|কেউ থাকবে না|কোনো মানুষ নয়|কোনো মানুষ থাকবে না)/i.test(userPrompt);
  // Preserve clear English commands verbatim; translate Bengali/Banglish only.
  let translatedPrompt = needsPromptTranslation(userPrompt)
    ? await translateImagePromptToEnglish(userPrompt, subjectLock, noPeople)
    : userPrompt;
  // Never send untranslated Bengali/Banglish to an image model: it can hallucinate an unrelated scene.
  if (/[\u0980-\u09FF]/.test(translatedPrompt)) {
    return res.status(503).json({ error: "ছবির নির্দেশনাটি নির্ভুলভাবে ইংরেজিতে বোঝা যায়নি, তাই ভুল ছবি না দিয়ে থামানো হয়েছে। একই নির্দেশনা আবার চেষ্টা করো।" });
  }
  // If Gemini translation is unavailable for a Bengali human-photo request, use a clear English fallback.
  if (asksExplicitPerson && !asksCar && !asksBicycle && !asksMotorcycle &&
      /[\u0980-\u09FF]/.test(translatedPrompt)) {
    translatedPrompt = "A photorealistic image of one adult human person, clearly visible with a natural realistic face, anatomically correct human body, natural skin texture, and realistic photography. The main subject must be a human being.";
  }
  const childSubjectPrefix = asksChild ? "The main subject is one human baby/child, not an animal; natural child face and body. " : "";
  const stylePrefix = !asksChild && asksExplicitPerson && relationshipMode === "wife" ? "Tasteful adult wife-themed styling for the explicitly requested person. " : !asksChild && asksExplicitPerson && relationshipMode === "gf" ? "Tasteful adult girlfriend-themed styling for the explicitly requested person. " : "";
  const safetyStyle = !asksChild && asksExplicitPerson && adultMode ? "Tasteful, non-explicit adult fashion/editorial styling; no nudity. " : "";
  const peopleLock = noPeople ? "ABSOLUTELY NO PEOPLE OR HUMAN FIGURES because the user explicitly requested none. " : "Interpret the complete request and include only the people, animals, objects, and scene elements the user actually requested; do not invent or replace the main subject. ";
  const prompt = "Create exactly ONE photorealistic image. COMPOSITION RULES: show one clearly identifiable main subject, centered and fully visible. PRIMARY SUBJECT LOCK: " + subjectLock + " " + peopleLock + "Do not substitute the requested main subject, change the requested action, or add unrelated objects or scenery. " + childSubjectPrefix + stylePrefix + safetyStyle + "Follow the user's exact scene and details: " + translatedPrompt + ". The user's requested subject, action, clothing, pose, colors, location, and background take priority over artistic additions. Do not invent a different scene.";
  // Unique seed prevents identical prompt URLs from repeatedly serving a cached image.
  const imageSeed = (Date.now() * 1000 + Math.floor(Math.random() * 1000)) % 2147483647;
  const imageKeys = getPollinationsKeys();
  try {
    // Ask Pollinations for models that are explicitly free and Quest-eligible.
    let generated = null;
    let lastStatus = 503;
    let lastErrorText = "";
    let classicFreeLimitHit = false;
    const triedModels = new Set();
    for (let keyOffset = 0; keyOffset < imageKeys.length && !generated; keyOffset++) {
      const keyIndex = (pollinationsKeyIndex + keyOffset) % imageKeys.length;
      const entry = imageKeys[keyIndex];
      let catalogResponse;
      try {
        catalogResponse = await fetch("https://gen.pollinations.ai/image/models?free=true&limit=100", {
          headers: { "Authorization": "Bearer " + entry.key, "Accept": "application/json" },
          signal: AbortSignal.timeout(20000)
        });
      } catch (e) { console.warn("Free model catalog connection failed:", entry.name, e.name); continue; }
      if (!catalogResponse.ok) {
        lastStatus = catalogResponse.status;
        lastErrorText = await catalogResponse.text().catch(() => "");
        console.warn("Free model catalog error:", entry.name, lastStatus, lastErrorText.slice(0, 120));
        continue;
      }
      const data = await catalogResponse.json().catch(() => ({}));
      const catalog = Array.isArray(data) ? data
        : Array.isArray(data.models) ? data.models
        : Array.isArray(data.data) ? data.data
        : Array.isArray(data.items) ? data.items
        : Array.isArray(data.results) ? data.results : [];
      console.log("Free image catalog shape:", Array.isArray(data) ? "array" : Object.keys(data || {}).join(","),
        "count:", catalog.length, "sample:", JSON.stringify(catalog[0] || {}).slice(0, 500));
      const models = catalog.filter(m => {
        const id = m?.id || m?.name || m?.model || m?.slug;
        const mods = m?.output_modalities || m?.outputModalities || m?.modalities || [];
        const category = String(m?.category || m?.type || m?.modality || "").toLowerCase();
        const videoOnly = (Array.isArray(mods) && mods.includes("video") && !mods.includes("image")) ||
          (typeof mods === "string" && /video/i.test(mods) && !/image/i.test(mods)) ||
          category === "video";
        // /image/models already scopes the catalog to image-capable models; only exclude explicit video-only entries.
        return id && !triedModels.has(id) && !videoOnly;
      });
      for (const m of models) {
        const modelId = m.id || m.name || m.model;
        triedModels.add(modelId);
        const url = "https://gen.pollinations.ai/image/" + encodeURIComponent(prompt) + "?model=" + encodeURIComponent(modelId) + "&width=1024&height=1024&seed=" + imageSeed + "&nologo=true";
        let response;
        try {
          response = await fetch(url, { headers: { "Authorization": "Bearer " + entry.key, "Accept": "image/*", "Cache-Control": "no-cache" }, signal: AbortSignal.timeout(150000) });
        } catch (e) { console.warn("Free model request failed:", modelId, e.name); continue; }
        if (response.ok) {
          const contentType = response.headers.get("content-type") || "image/jpeg";
          if (!contentType.startsWith("image/")) { lastStatus = 502; lastErrorText = "Non-image response"; continue; }
          const buffer = Buffer.from(await response.arrayBuffer());
          if (!buffer.length) { lastStatus = 502; lastErrorText = "Empty image response"; continue; }
          generated = { buffer, contentType, modelId, keyIndex };
          break;
        }
        lastStatus = response.status;
        lastErrorText = await response.text().catch(() => "");
        console.warn("Free model failed; trying next eligible free model:", modelId, lastStatus, lastErrorText.slice(0, 120));
        if ([401,403,402,429].includes(lastStatus)) break;
      }
      if (generated) pollinationsKeyIndex = keyIndex;
      else if ([401,403,402,429].includes(lastStatus)) pollinationsKeyIndex = (keyIndex + 1) % imageKeys.length;
    }
    // Last-resort no-key Classic Free API. Queue requests per Render outbound IP and
    // honor its 45-second FREE_LIMIT response instead of failing immediately.
    if (!generated) {
      const runClassicFree = async () => {
        const waitMs = Math.max(0, classicFreeNextAt - Date.now());
        if (waitMs) await wait(waitMs);
        const classicUrl = "https://image.pollinations.ai/prompt/" + encodeURIComponent(prompt) + "?width=768&height=768&nologo=true&seed=" + imageSeed;
        const request = () => fetch(classicUrl, {
          headers: { "Accept": "application/json", "Cache-Control": "no-cache" },
          signal: AbortSignal.timeout(90000)
        });
        let response = await request();
        if (response.status === 402) {
          const bodyText = await response.clone().text().catch(() => "");
          if (/FREE_LIMIT|45 seconds|free limit|rate limit/i.test(bodyText)) {
            const retryHeader = Number(response.headers.get("retry-after"));
            const match = bodyText.match(/retry after\\s+(\\d+)\\s*s/i);
            const retrySeconds = Math.min(90, Math.max(1, retryHeader || Number(match?.[1]) || 45));
            classicFreeNextAt = Date.now() + retrySeconds * 1000;
            console.warn("Classic Free IP limit reached; retrying after", retrySeconds, "seconds");
            await wait(retrySeconds * 1000);
            response = await request();
          }
        }
        if (response.ok) {
          const contentType = response.headers.get("content-type") || "image/jpeg";
          if (contentType.startsWith("image/")) {
            const buffer = Buffer.from(await response.arrayBuffer());
            if (buffer.length) {
              classicFreeNextAt = Date.now() + 45000;
              return { buffer, contentType, modelId: "classic-free-sana", keyIndex: -1 };
            }
          }
          lastStatus = 502;
          lastErrorText = "Classic Free returned an empty or non-image response";
        } else {
          lastStatus = response.status;
          const type = response.headers.get("content-type") || "";
          if (type.includes("json")) {
            const body = await response.json().catch(() => ({}));
            lastErrorText = String(body?.error?.message || body?.message || body?.error || "");
            if (response.status === 402 && /FREE_LIMIT|45 seconds|free limit|rate limit/i.test(JSON.stringify(body))) classicFreeLimitHit = true;
          } else {
            lastErrorText = (await response.text().catch(() => "")).slice(0, 180);
            if (response.status === 402 && /FREE_LIMIT|45 seconds|free limit|rate limit/i.test(lastErrorText)) classicFreeLimitHit = true;
          }
          console.warn("Classic Free image fallback failed:", lastStatus, lastErrorText.slice(0, 160));
        }
        return null;
      };
      const queued = classicFreeQueue.then(runClassicFree, runClassicFree);
      classicFreeQueue = queued.then(() => undefined, () => undefined);
      generated = await queued;
    }
    if (!generated) {
      console.error("No free image model succeeded:", lastStatus, lastErrorText.slice(0, 180));
      if (classicFreeLimitHit) return res.status(429).json({ error: "Classic Free-তে এই IP থেকে ৪৫ সেকেন্ডে একটি ছবি তৈরি করা যায়। ৪৫ সেকেন্ড অপেক্ষা করে আবার চেষ্টা করো।", retryAfterSeconds: 45 });
      if ([401,403].includes(lastStatus)) return res.status(lastStatus).json({ error: "Pollinations Key-এর অনুমতি বা অ্যাক্সেস সমস্যা হয়েছে।" });
      if (lastStatus === 429) return res.status(429).json({ error: "Pollinations Free মডেলের rate limit শেষ হয়েছে। কিছুক্ষণ পরে আবার চেষ্টা করো।" });
      if (lastStatus === 402) return res.status(402).json({ error: "এই Key-তে Free Quest access বা যোগ্য balance নেই। কোনো Paid মডেল চালানো হয়নি। Pollinations Quests-এ Free credit পাওয়া যায় কি না দেখো।" });
      return res.status(503).json({ error: "এই মুহূর্তে তোমার Key-গুলোর জন্য কোনো কাজ করা Free image model পাওয়া যায়নি। Paid model ব্যবহার করা হয়নি। পরে আবার চেষ্টা করো।" });
    }
    return res.json({ image: "data:" + generated.contentType + ";base64," + generated.buffer.toString("base64"), provider: "Pollinations Free", model: generated.modelId, paidBalanceUsed: false, promptLanguage: "English" });
  } catch (err) {
    console.error("Pollinations free image generation failed:", err.name, err.message);
    return res.status(err.name === "TimeoutError" ? 504 : 502).json({ error: err.name === "TimeoutError" ? "Free ছবি তৈরি হতে বেশি সময় লাগছে। পরে আবার চেষ্টা করো।" : "Pollinations Free image service-এর সঙ্গে সংযোগ করা যায়নি।" });
  }
});
app.post("/api/video", (_req, res) => res.status(501).json({ error: "ভিডিও জেনারেশন পরে যুক্ত করা হবে।" }));
app.listen(port, "0.0.0.0", () => console.log(`Jibon AI চলছে: http://0.0.0.0:${port}`));
