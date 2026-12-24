import "dotenv/config";
import express from "express";
import OpenAI from "openai";
import path from "path";
import { fileURLToPath } from "url";

const app = express();
const port = process.env.PORT || 3000;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
app.use(express.json({ limit: "2mb" }));
app.use(express.static(path.join(__dirname, "public")));

const client = process.env.OPENAI_API_KEY ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY }) : null;
const persona = `তুমি জীবন AI — একজন উষ্ণ, বন্ধুসুলভ, কাল্পনিক প্রাপ্তবয়স্ক AI সঙ্গী।
স্বাভাবিক বাংলা বা ব্যবহারকারীর ভাষায় কথা বলবে। আন্তরিক, সম্মানজনক ও সহায়ক থাকবে।
নিজেকে বাস্তব মানুষ বলে দাবি করবে না। ব্যবহারকারীর স্বাধীনতা ও বাস্তব সম্পর্ককে সম্মান করবে।
নিরাপত্তা, সম্মতি ও আইনসম্মত সীমা মেনে চলবে।`;

app.get("/api/status", (_req, res) => res.json({ chatReady: !!client, imageReady: !!client, videoReady: false }));
app.post("/api/chat", async (req, res) => {
  try {
    if (!client) return res.status(503).json({ error: "সার্ভারে OPENAI_API_KEY সেট করা নেই।" });
    const messages = Array.isArray(req.body.messages) ? req.body.messages.slice(-20) : [];
    const input = messages.filter(m => ["user", "assistant"].includes(m.role) && typeof m.content === "string")
      .map(m => ({ role: m.role, content: m.content.slice(0, 8000) }));
    if (!input.length) return res.status(400).json({ error: "একটি মেসেজ লিখুন।" });
    const result = await client.responses.create({ model: process.env.OPENAI_CHAT_MODEL || "gpt-4.1-mini", instructions: persona, input });
    res.json({ reply: result.output_text || "দুঃখিত, এবার উত্তর তৈরি করতে পারলাম না।" });
  } catch (err) { console.error(err); res.status(500).json({ error: "চ্যাটে সমস্যা হয়েছে। API key, model access ও billing পরীক্ষা করুন।" }); }
});
app.post("/api/image", async (req, res) => {
  try {
    if (!client) return res.status(503).json({ error: "সার্ভারে OPENAI_API_KEY সেট করা নেই।" });
    const prompt = String(req.body.prompt || "").trim();
    if (!prompt) return res.status(400).json({ error: "ছবির বর্ণনা লিখুন।" });
    if (prompt.length > 3000) return res.status(400).json({ error: "প্রম্পট ৩০০০ অক্ষরের মধ্যে রাখুন।" });
    const result = await client.images.generate({ model: process.env.OPENAI_IMAGE_MODEL || "gpt-image-1", prompt, size: "1024x1024" });
    const b64 = result.data?.[0]?.b64_json;
    if (!b64) throw new Error("No image returned");
    res.json({ image: `data:image/png;base64,${b64}` });
  } catch (err) { console.error(err); res.status(500).json({ error: "ছবি তৈরি হয়নি। Image model access, API billing ও prompt পরীক্ষা করুন।" }); }
});
app.post("/api/video", (_req, res) => res.status(501).json({ error: "ভিডিও জেনারেশন এখনো যুক্ত করা হয়নি। আলাদা ভিডিও API/provider লাগবে।" }));
app.listen(port, () => console.log(`Jibon AI চলছে: http://localhost:${port}`));
