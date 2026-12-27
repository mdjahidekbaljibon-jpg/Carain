# Jibon AI — Local Dream setup (Android)

This optional provider runs Stable Diffusion on the same Android phone. It does not use Render image credits or a Pollinations balance.

## Important limits

- Local Dream must be installed and a model must be downloaded and selected in the app.
- The Local Dream HTTP API listens on 127.0.0.1:8081 only, so the hosted Jibon AI website cannot call it directly.
- This small Termux bridge exposes a CORS-enabled loopback endpoint on 127.0.0.1:8787 and forwards image requests to Local Dream.
- On non-Snapdragon devices, Local Dream uses CPU/GPU mode. Start with SD 1.5 at 512×512; generation may be slow and depends on free RAM and the model.
- This is on-device generation, not guaranteed unlimited speed or quality. Model downloads require internet and storage.

## Setup

1. Install Local Dream from Google Play or its official GitHub releases: https://github.com/xororz/local-dream
2. Open Local Dream, download a compatible SD 1.5 model, select it, and wait until it is loaded.
3. Install Termux from its official F-Droid/GitHub source. Open Termux and run:

```sh
pkg update -y
pkg install nodejs-lts curl -y
curl -L https://raw.githubusercontent.com/mdjahidekbaljibon-jpg/Carain/main/jibon-ai/local-dream-bridge.mjs -o local-dream-bridge.mjs
node local-dream-bridge.mjs
```

4. Keep Local Dream and Termux open. In Jibon AI, open the **ছবি তৈরি** tab, choose **Local Dream — এই ফোনে**, keep the bridge address as `http://127.0.0.1:8787`, and tap **Local Dream connection test**.
5. Once the test succeeds, image requests from both chat and the image tab use the phone's Local Dream model.

To switch back to cloud generation, choose **Cloud (Pollinations)**. The Termux bridge can be stopped with Ctrl+C.

## Privacy and network scope

The bridge binds only to 127.0.0.1; it is not exposed to your Wi-Fi or the public internet. It accepts requests from the Jibon AI website origin and forwards them only to the Local Dream API on the same phone.
