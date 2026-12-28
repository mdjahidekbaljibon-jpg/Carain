# Jibon AI v2 rebuild

This is a clean rebuild staged separately from the current production app.

## Non-negotiable preservation rules
- Keep the current production app untouched until v2 passes checks.
- Never delete, print, rotate, or overwrite existing Render secrets.
- Free-first behavior only; never silently fall back to paid image models.
- Keep video generation as a disabled/future placeholder only.
- Mobile-first layout suitable for Android browsers.

## Feature parity checklist
- [ ] Bengali-friendly companion chat using Gemini configuration already present in Render.
- [ ] Chat composer with image attachment and reference-aware image requests.
- [ ] Image creation from chat and dedicated image page; text-only prompt works without a reference.
- [ ] Saved reference library for images and text; reference identity continuity.
- [ ] API manager: Gemini, Pollinations key slots, Uncensored key slot, Tavily key slot; show configured/active status without exposing secrets.
- [ ] Provider selection and explicit on/off controls; preserve existing environment variable names.
- [ ] Pollinations free-key rotation, cooldown handling, and per-account credit/status display.
- [ ] Profile/avatar, companion settings, appearance/theme, chat history, local image storage.
- [ ] Media search with clear source attribution.
- [ ] Video page placeholder only.
- [ ] Clear error handling, loading states, retry controls, and no false success messages.

## Rebuild approach
- Separate frontend assets, API routes, provider adapters, and browser storage modules.
- Validate server syntax and route contracts before deployment.
- Test health/status, key-status, chat error handling, image request behavior, and static asset loading.
- Deploy only after a successful staging review; production Render environment variables remain untouched.
