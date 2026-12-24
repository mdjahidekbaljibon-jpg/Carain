# জীবন AI — Web App Starter

এই Node.js ওয়েব অ্যাপে বাংলা AI chat ও image generation আছে। Video tab এখন placeholder; ভিডিও provider যুক্ত হয়নি।

## Deploy
- Root Directory: `jibon-ai`
- Build Command: `npm install`
- Start Command: `npm start`
- Environment Variables: `OPENAI_API_KEY`, `OPENAI_CHAT_MODEL`, `OPENAI_IMAGE_MODEL`

API key কখনো GitHub বা frontend-এ রাখবে না। Hosting provider-এর Environment settings-এ secret হিসেবে দেবে। API usage অনুযায়ী আলাদা বিল হতে পারে। Model ID ও access তোমার API account-এ যাচাই করতে হবে। Production-এর আগে authentication, rate limits ও abuse protection যোগ করো।
