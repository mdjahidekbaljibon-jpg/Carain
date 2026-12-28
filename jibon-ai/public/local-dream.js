(() => {
  "use strict";
  const PROVIDER_KEY = "jibonImageProviderV1";
  const BRIDGE_KEY = "jibonLocalDreamBridgeV1";
  const defaultBridge = "http://127.0.0.1:8787";
  const nativeFetch = window.fetch.bind(window);

  function addLocalDreamControls() {
    const section = document.getElementById("image");
    if (!section || document.getElementById("localDreamCard")) return;
    const card = document.createElement("div");
    card.id = "localDreamCard";
    card.className = "notice";
    card.style.marginTop = "16px";
    card.innerHTML = `
      <strong>ছবি তৈরির ইঞ্জিন</strong>
      <p style="margin:8px 0">Cloud Pollinations অথবা ফোনের Local Dream বেছে নাও। Local Dream চালাতে ফোনে অ্যাপ, একটি model এবং Termux bridge চালু থাকতে হবে।</p>
      <label for="jibonImageProvider">Image provider</label>
      <select id="jibonImageProvider" style="display:block;width:100%;margin:8px 0;padding:11px;border-radius:10px;background:#111420;color:white;border:1px solid #555">
        <option value="pollinations">Cloud (Pollinations)</option>
        <option value="gemini">Google Gemini Image (Gemini API)</option>
        <option value="localdream">Local Dream — এই ফোনে</option>
      </select>
      <label for="jibonLocalDreamBridge">Local bridge address</label>
      <input id="jibonLocalDreamBridge" value="http://127.0.0.1:8787" style="display:block;width:100%;margin:8px 0;padding:11px;border-radius:10px;background:#111420;color:white;border:1px solid #555">
      <button type="button" class="test" id="jibonLocalDreamTest">Local Dream connection test</button>
      <div class="provider-result" id="jibonLocalDreamStatus">Cloud provider বর্তমানে আগের মতোই থাকবে।</div>
      <small>Local mode-এ 512×512 SD1.5 generation হবে। এটি ফোনের CPU/GPU ব্যবহার করবে; গতি ও ফলাফল ফোন/model-এর ওপর নির্ভর করে।</small>
    `;
    const prompt = section.querySelector("#imageprompt");
    (prompt?.parentElement || section).appendChild(card);

    const provider = card.querySelector("#jibonImageProvider");
    const bridge = card.querySelector("#jibonLocalDreamBridge");
    const status = card.querySelector("#jibonLocalDreamStatus");
    provider.value = localStorage.getItem(PROVIDER_KEY) || "pollinations";
    bridge.value = localStorage.getItem(BRIDGE_KEY) || defaultBridge;
    provider.addEventListener("change", () => {
      localStorage.setItem(PROVIDER_KEY, provider.value);
      status.textContent = provider.value === "localdream"
        ? "Local Dream mode নির্বাচিত। ফোনে Local Dream model ও bridge চালু করো।"
        : provider.value === "gemini"
          ? "Gemini Image নির্বাচিত। Render-এ Gemini API Key এবং Google AI billing/উপলভ্যতা লাগতে পারে। Gemini ব্যর্থ হলে Pollinations-এ নিজে থেকে যাবে না।"
          : "Cloud Pollinations mode নির্বাচিত।";
    });
    bridge.addEventListener("change", () => localStorage.setItem(BRIDGE_KEY, bridge.value.trim().replace(/\/$/, "")));
    card.querySelector("#jibonLocalDreamTest").addEventListener("click", async () => {
      const button = card.querySelector("#jibonLocalDreamTest");
      button.disabled = true;
      status.textContent = "ফোনের Local Dream পরীক্ষা হচ্ছে…";
      try {
        const base = (bridge.value.trim() || defaultBridge).replace(/\/$/, "");
        const response = await nativeFetch(base + "/health", { method: "GET", cache: "no-store" });
        const data = await response.json();
        if (!response.ok || !data.ok) throw new Error(data.error || "Local Dream এখনো প্রস্তুত নয়।");
        status.textContent = "✓ Local Dream সংযুক্ত। এখন ছবি তৈরি করা যাবে।";
        status.style.color = "#b9f4d2";
      } catch (error) {
        status.textContent = "✕ " + (error.message || "সংযোগ হয়নি") + " — Local Dream app-এ model load করে Termux bridge চালাও।";
        status.style.color = "#ffb6c7";
      } finally { button.disabled = false; }
    });
  }

  async function makeLocalImage(init) {
    let body = {};
    try { body = JSON.parse(init?.body || "{}"); } catch {}
    const bridge = (localStorage.getItem(BRIDGE_KEY) || defaultBridge).replace(/\/$/, "");
    const translatedResponse = await nativeFetch("/api/image/translate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: String(body.prompt || ""), apiEnabled: JSON.parse(localStorage.getItem("jibonApiControlsV1") || "{}") })
    });
    const translated = await translatedResponse.json().catch(() => ({}));
    if (!translatedResponse.ok) throw new Error(translated.error || "Prompt অনুবাদ করা যায়নি।");
    const response = await nativeFetch(bridge + "/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: translated.prompt, steps: 20, size: 512 })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Local Dream ছবি তৈরি করতে পারেনি।");
    const width = Number(result.width), height = Number(result.height), channels = Number(result.channels || 3);
    const bytes = Uint8Array.from(atob(result.image), c => c.charCodeAt(0));
    if (!width || !height || channels !== 3 || bytes.length !== width * height * channels) {
      throw new Error("Local Dream-এর image data সঠিক নয়।");
    }
    const canvas = document.createElement("canvas");
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext("2d");
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let src = 0, dst = 0; src < bytes.length; src += 3, dst += 4) {
      rgba[dst] = bytes[src]; rgba[dst + 1] = bytes[src + 1]; rgba[dst + 2] = bytes[src + 2]; rgba[dst + 3] = 255;
    }
    ctx.putImageData(new ImageData(rgba, width, height), 0, 0);
    return new Response(JSON.stringify({
      image: canvas.toDataURL("image/png"),
      provider: "Local Dream",
      model: "Stable Diffusion 1.5",
      promptLanguage: "English"
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  }

  const originalFetch = window.fetch;
  window.fetch = function(input, init) {
    const url = typeof input === "string" ? input : (input && input.url) || "";
    let pathname = "";
    try { pathname = new URL(url, location.href).pathname; } catch {}
    if (pathname === "/api/image" && localStorage.getItem(PROVIDER_KEY) === "localdream") {
      return makeLocalImage(init);
    }
    return originalFetch.apply(this, arguments);
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", addLocalDreamControls);
  else addLocalDreamControls();
})();
