# Handoff: Smart Mirror (AI Virtual Try-On Kiosk)

State as of **1 December 2026**. This file is for the next developer (or AI coding agent, e.g. Google Antigravity) picking up the project.

## 1. Getting running in 5 minutes

```bat
cd C:\smart-mirror
npm run setup
copy backend\.env.example backend\.env
npm test
npm run dev
```

Open <http://localhost:5173>. Full instructions are in `README.md` §3.

The project is plain Node.js / npm. There are no hidden tools, global installs, Docker or proprietary build steps. Playwright (browser tests only) installs with `npm run e2e:setup`.

## 2. Ground rules carried over from the project owner

These came with the original specification and still apply:

- Never expose the Decart API key in frontend code. It lives only in `backend/.env` (git-ignored).
- Never show fake or simulated AI results. If AI isn't configured or fails, say so clearly.
- **Don't spend Decart credits, start billable sessions, activate paid services or deploy publicly without the owner's explicit approval.**
- Don't record or upload customer video unless explicitly enabled and disclosed.
- Don't assume an API, SDK feature or endpoint exists without checking its official docs (or the installed SDK source).
- Don't claim something works on Windows or on kiosk hardware unless it was actually tested there.

## 3. What is complete (implemented and tested)

Test counts are from the last run (Linux, Chromium). See `docs/TESTING.md`.

| Feature | Where | Tests |
|---|---|---|
| Express API: health, public config, categories, products (filter, search, pagination, validation), product by id, static media | `backend/src/` | `backend/test/api.test.js` |
| Decart client-token endpoint: origin check, rate limit, 60 s TTL, model/origin scoping, max session cap, error mapping, key never echoed | `backend/src/services/decartTokenService.js` | api.test.js |
| Kiosk single-server mode with strict CSP (`npm start`) | `backend/src/app.js`, `server.js --kiosk` | api.test.js + kiosk E2E |
| Catalogue: 21 products, 7 categories, zod-validated at boot | `backend/src/data/catalogue.json`, `repositories/` | api.test.js |
| Real product photos (18, CC0) + AI reference images; illustrations for 3 Traditional Wear items | `backend/public/products/`, `docs/IMAGE_CREDITS.md` | productImages.test.js |
| Staff tools: `images:import`, `images:check`, `generate:art` | `backend/scripts/` | productImages.test.js |
| Session flow: idle ↔ active, inactivity warning + auto-end, End Session cleanup | `frontend/src/App.jsx`, `hooks/useIdleTimer.js` | E2E smoke |
| Camera: permission, busy, missing, unplug detection, restart, device switch | `hooks/useCamera.js`, `components/mirror/MirrorStage.jsx` | E2E smoke |
| Decart realtime try-on: lazy SDK, token provider, connect with garment prompt + reference image, `set()` switching, last-tap-wins, teardown on every exit path, queue/capacity UI, error mapping | `services/tryon/`, `hooks/useTryOn.js` | Contract + hook tests with a recorder SDK; E2E invalid-key path |
| "AI not configured" state, no AI traffic | `MirrorStage.jsx`, `useTryOn.js` | Hook test + E2E |
| Portrait framing: whole camera frame (contain) + blurred fill; overlays aligned to the visible picture; `VITE_MIRROR_FIT` | `components/mirror/VideoSurface.jsx`, `utils/fitRect.js` | fitRect.test.js + 16 viewport × camera E2E cases |
| Local body detection (MediaPipe Pose lite, offline) with positioning guidance and fallback | `services/pose/`, `hooks/useBodyGuidance.js`, `scripts/copy-mediapipe.mjs` | Unit tests + real-browser E2E with a person photo as camera, incl. under kiosk CSP |
| Kiosk guards: no context menu, pinch, ctrl+wheel or ctrl +/- zoom; no text selection; touch-sized buttons | `utils/kioskGuards.js`, `styles/index.css`, `components/ui/Button.jsx` | kioskGuards.test.js |
| Responsive portrait / landscape layout | `App.jsx` (Tailwind `portrait:` / `landscape:`) | E2E (4 viewports, no overflow) |

## 4. Verified only partly, or not at all

| Item | Why | How to verify |
|---|---|---|
| **Live Decart AI video** | The dev environment couldn't reach `api.decart.ai`, and credits need owner approval | With approval: set `DECART_API_KEY`, `DECART_MAX_SESSION_SECONDS=60`, `npm run dev`, tap 3–4 garments (see `docs/TESTING.md`, "Suggested first live test") |
| Effect of reference photos on try-on quality | Same | Compare a garment with and without `referenceImage` |
| Windows 10/11 | All runs were on Linux. The code is written to be portable (Node-only scripts, `path.join`, no shell scripts, import case checked, `.gitattributes`) | Run README §3 on a Windows PC; push to GitHub and check `.github/workflows/ci.yml` (Windows + Ubuntu matrix, never run yet) |
| Physical kiosk hardware (43–55" touch display, real webcams, multi-camera Switch) | Not available | See the checklist in §6 |
| Body detection accuracy and CPU load with real people and lighting | Tested with one photo through a fake camera | On the kiosk PC, test distances and positions; watch Task Manager CPU |

## 5. What remains / recommended next steps (priority order)

1. **First live Decart test (needs owner approval and credits).** Confirm the AI video appears, garment switching works, reference images help, and the real error payloads match `services/tryon/errors.js`. Optionally write `e2e/live-decart.mjs` that refuses to run without an explicit `--i-approve-billing` flag and a key, and uses a capped 60 s session.
2. **Windows validation.** Run the README on Windows 10 and 11 (CMD and PowerShell): `npm run setup`, `npm test`, `npm run build`, `npm start`, `npm run e2e`. Enable the GitHub Actions workflow and fix anything it reports.
3. **Camera auto-reconnect.** `hooks/useCamera.js` detects unplug (`disconnected`) and missing devices (`unavailable`) but waits for a Retry tap. Add an auto-retry on `navigator.mediaDevices` `devicechange` plus a slow periodic retry while disconnected or unavailable, with tests and an E2E case (the smoke test already simulates unplugging).
4. **Kiosk extras.**
   - Optional fullscreen request on the first tap (e.g. a `VITE_REQUEST_FULLSCREEN` setting).
   - An E2E touch-target audit (every control ≥ 44 px).
   - A Windows auto-start script (Task Scheduler / Startup shortcut running `npm start` and the Chrome kiosk command).
5. **Hardware documentation.** Write `docs/HARDWARE.md`:
   - camera placement (top-centre of the screen, about 1.6–1.8 m high, angled slightly down; customer 2–3 m away)
   - lighting
   - Windows display orientation
   - power and sleep settings
   - browser camera permission
   - the physical test checklist (§6)
6. **Store photos.** Replace the CC0 demo photos with studio photos of the real stock (`images:import`). Add real Traditional Wear photos to give those products AI reference images.
7. **Catalogue backend.** Add a Supabase (or other DB) repository with the same three async methods as `backend/src/repositories/jsonProductRepository.js`, plus a simple admin UI for products and images.
8. **Optional.**
   - Analytics (privacy-safe counts only).
   - Multi-language UI.
   - Use the pose landmarks to suggest the best moment to start the try-on.

## 6. Physical hardware checklist (not yet done)

- [ ] Display in portrait; layout fills the screen with no scrollbars; text readable from 2 m.
- [ ] Touch: every button responds to one tap; no zoom, selection or context menu on long-press.
- [ ] Camera at top-centre; at 2–3 m the whole body is in frame and the guidance says "Good positioning".
- [ ] Guidance reacts correctly when stepping close, stepping left/right, leaving the frame.
- [ ] Unplug and replug the webcam → "Camera disconnected" → Retry works.
- [ ] Two webcams → **Switch** works.
- [ ] Chrome/Edge kiosk command from README starts full screen and remembers the camera permission.
- [ ] Idle timeout returns to the idle screen and the camera light goes off.
- [ ] (With approval) AI try-on runs on the store network; WebRTC isn't blocked.
- [ ] CPU / GPU load acceptable over a 1-hour session; no memory growth.

## 7. Key design notes for continuing work

- **One AI session at most.** It opens on the first garment tap, not on session start, because Decart bills per second. All teardown paths go through `useTryOn` → `decartTryOnService.disconnect()`.
- **Garment switching** is serialised in `useTryOn.applyToSession` (last tap wins). Keep that if you add features such as colour variants.
- **Mirroring.** The local preview is mirrored with CSS. The SDK's `mirror: true` mirrors what Decart sees, so the AI output already matches. Body-detection landmarks are in raw (un-mirrored) coordinates; `poseGuidance.evaluatePose(..., { mirrored: true })` handles direction.
- **MediaPipe files.** They are copied by `frontend/scripts/copy-mediapipe.mjs` (runs on `predev` / `prebuild`) into `frontend/public/mediapipe/`, which is git-ignored. If you run `vite` directly, run that script first. The Vite proxy uses `/media/` with a trailing slash on purpose, so it doesn't swallow `/mediapipe/`.
- **CSP** in kiosk mode (`backend/src/app.js`): scripts from self plus `'wasm-unsafe-eval'` only; connections to self plus `https:`/`wss:` (LiveKit hosts are assigned at runtime). Loosen it only with a reason.
- **Tests that need the network.** `npm run setup` and `e2e:setup` need the npm registry. `e2e/pose.mjs` downloads one test photo from GitHub on first run (cached in `e2e/.cache/`) and reports SKIPPED if offline. Nothing contacts Decart unless a real key is set.

## 8. File map (where to look)

- Entry points: `backend/src/server.js`, `frontend/src/main.jsx` → `App.jsx`
- AI: `frontend/src/services/tryon/decartTryOnService.js`, `hooks/useTryOn.js`, `backend/src/services/decartTokenService.js`
- Mirror screen: `frontend/src/components/mirror/MirrorStage.jsx`
- Body detection: `frontend/src/services/pose/`, `hooks/useBodyGuidance.js`
- Catalogue data: `backend/src/data/catalogue.json`
- Docs: `README.md`, `docs/ARCHITECTURE.md`, `docs/API.md`, `docs/TESTING.md`, `docs/IMAGE_CREDITS.md`
