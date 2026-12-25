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

const hfToken = process.env.HF_TOKEN || "";
const chatClient = hfToken ? new OpenAI({
  baseURL: "https://router.huggingface.co/v1",
  apiKey: hfToken
}) : null;
const persona = `তুমি জীবন AI — একজন উষ্ণ, বন্ধুসুলভ, কাল্পনিক প্রাপ্তবয়স্ক AI সঙ্গী।
স্বাভাবিক বাংলা বা ব্যবহারকারীর ভাষায় কথা বলবে। আন্তরিক, সম্মানজনক ও সহায়ক থাকবে।
নিজেকে বাস্তব মানুষ বলে দাবি করবে না। ব্যবহারকারীর স্বাধীনতা ও বাস্তব সম্পর্ককে সম্মান করবে।
নিরাপত্তা, সম্মতি ও আইনসম্মত সীমা মেনে চলবে।`;

app.get("/api/status", (_req, res) => res.json({
  chatReady: !!chatClient,
  imageReady: !!hfToken,
  videoReady: false,
  chatProvider: "Hugging Face Inference",
  imageProvider: "Z-Image-Turbo"
}));

app.post("/api/chat", async (req, res) => {
  try {
    if (!chatClient) return res.status(503).json({ error: "সার্ভারে HF_TOKEN সেট করা নেই।" });
    const messages = Array.isArray(req.body.messages) ? req.body.messages.slice(-20) : [];
    const input = messages.filter(m => ["user", "assistant"].includes(m.role) && typeof m.content === "string")
      .map(m => ({ role: m.role, content: m.content.slice(0, 8000) }));
    if (!input.length) return res.status(400).json({ error: "একটি মেসেজ লিখুন।" });
    const result = await chatClient.chat.completions.create({
      model: process.env.HF_CHAT_MODEL || "deepseek-ai/DeepSeek-V4.1-Flash:cheapest",
      messages: [{ role: "system", content: persona }, ...input],
      max_tokens: 1024
    });
    res.json({ reply: result.choices?.[0]?.message?.content || "দুঃখিত, এবার উত্তর তৈরি করতে পারলাম না।" });
  } catch (err) {
    console.error("Hugging Face chat error:", err);
    res.status(502).json({ error: "Hugging Face AI-তে সমস্যা হয়েছে। HF_TOKEN-এর Inference Providers permission, model availability ও Hugging Face credits পরীক্ষা করুন।" });
  }
});

// Gradio Spaces uses an event ID followed by a server-sent-events result stream.
app.post("/api/image", async (req, res) => {
  try {
    if (!hfToken) return res.status(503).json({ error: "Render-এর Environment-এ HF_TOKEN সেট করা বাকি।" });
    const prompt = String(req.body.prompt || "").trim();
    if (!prompt) return res.status(400).json({ error: "ছবির বর্ণনা লিখুন।" });
    if (prompt.length > 3000) return res.status(400).json({ error: "প্রম্পট ৩০০০ অক্ষরের মধ্যে রাখুন।" });

    const headers = { "Content-Type": "application/json", "X-HF-Authorization": `Bearer ${hfToken}` };
    const started = await fetch(`${HF_SPACE}/gradio_api/call/generate_image`, {
      method: "POST",
      headers,
      body: JSON.stringify({ data: [prompt, 1024, 1024, 9, 42, true] }),
      signal: AbortSignal.timeout(30000)
    });
    if (!started.ok) {
      const detail = await started.text();
      console.error("HF start error:", started.status, detail.slice(0, 500));
      return res.status(502).json({ error: "Hugging Face অনুরোধ গ্রহণ করেনি। Token permission ও Space status পরীক্ষা করুন।" });
    }
    const { event_id: eventId } = await started.json();
    if (!eventId) throw new Error("Hugging Face event ID missing");

    const resultResponse = await fetch(`${HF_SPACE}/gradio_api/call/generate_image/${encodeURIComponent(eventId)}`, {
      headers: { "X-HF-Authorization": `Bearer ${hfToken}` },
      signal: AbortSignal.timeout(180000)
    });
    if (!resultResponse.ok) throw new Error(`Hugging Face result error: ${resultResponse.status}`);
    const streamText = await resultResponse.text();
    const dataLines = streamText.split(/\\r?\\n/).filter(line => line.startsWith("data:"));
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
    const imageResponse = await fetch(absoluteUrl, {
      headers: { "X-HF-Authorization": `Bearer ${hfToken}` },
      signal: AbortSignal.timeout(60000)
    });
    if (!imageResponse.ok) throw new Error(`Could not download generated image: ${imageResponse.status}`);
    const mime = imageResponse.headers.get("content-type") || "image/png";
    const bytes = Buffer.from(await imageResponse.arrayBuffer());
    res.json({ image: `data:${mime};base64,${bytes.toString("base64")}`, provider: "Z-Image-Turbo" });
  } catch (err) {
    console.error("Image generation error:", err);
    const message = String(err?.message || "");
    if (message.includes("exceeded") || message.includes("ZeroGPU")) {
      return res.status(429).json({ error: "Hugging Face ZeroGPU quota শেষ হয়েছে। পরে আবার চেষ্টা করুন বা quota বাড়ান।" });
    }
    if (err.name === "TimeoutError" || err.name === "AbortError") {
      return res.status(504).json({ error: "ছবি তৈরি হতে বেশি সময় লাগছে। একটু পরে আবার চেষ্টা করুন।" });
    }
    res.status(502).json({ error: "Z-Image-Turbo থেকে ছবি আনা যায়নি। Hugging Face token, quota ও Space status পরীক্ষা করুন।" });
  }
});

app.post("/api/video", (_req, res) => res.status(501).json({ error: "ভিডিও জেনারেশন এখনো যুক্ত করা হয়নি। আলাদা ভিডিও API/provider লাগবে।" }));
app.listen(port, () => console.log(`Jibon AI চলছে: http://localhost:${port}`));
