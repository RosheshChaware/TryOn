# Smart Mirror: Project Audit

Audit date: **1 December 2026**. Scope: the whole repository as handed off in `smart-mirror.zip` (README, HANDOFF, source, tests, config). No source code was changed for this audit.

## How to read this document

Every statement is tagged with how it is known:

| Tag | Meaning |
|---|---|
| **[Verified]** | Shown by an automated test or a run that actually happened (Linux, Chromium, synthetic or file-fed camera), or by reading the installed SDK source |
| **[User-reported]** | Reported by the project owner (the app was extracted and launched on Windows) |
| **[Docs]** | Taken from Decart's public documentation on 1 Dec 2026 (sources at the end) |
| **[Unverified]** | Expected from the code or the docs, but never observed |

**The most important fact in this audit: no real Decart AI video has ever been generated or seen by this project.** Every AI try-on claim below is about code paths and contracts, not observed output.

---

## 1. Executive summary

The project is a **working kiosk shell around a cloud AI model.** All the parts a store needs around the AI exist and are tested:
- camera
- session flow
- catalogue with real photos
- touch UI
- local body detection
- secure token handling
- error handling

The **AI try-on itself** (garment replacement, fit, movement, occlusion, temporal stability, 360°) is not done by this code at all. It is entirely delegated to Decart's `lucy-vton` realtime model over WebRTC. The app sends the camera stream plus a garment prompt and reference photo, and displays the video Decart returns. The integration code matches the installed SDK exactly, but it has never run against the real service.

So whether this becomes your commercial mirror depends less on the remaining app work (which is ordinary, predictable engineering) and more on four things that are still unknown:
1. Decart's real output quality for your garments, including side and back views.
2. Latency from India.
3. Per-minute cost.
4. Decart's realtime output being fixed at **1280×720 landscape** on a portrait mirror.

---

## 2. Feature status

Legend:
- ✅ Fully implemented and tested
- 🟡 Implemented, not fully tested
- 🟠 Partially implemented
- ⬜ Not implemented
- 🔴 Broken or needs improvement

| # | Area | Status | Evidence and notes |
|---|---|---|---|
| 1 | Camera initialisation and live feed | ✅ / 🟡 | **[Verified]**: getUserMedia at 1280×720@30 (the model's native size), mirrored preview; denied, busy, no-camera, unplug and restart states; one live track after restart; tracks released on stop/end/idle (E2E smoke, 19/19). Only tested with Chromium's synthetic camera. **Not tested with real USB webcams.** |
| 2 | MediaPipe body detection | ✅ / 🟡 | **[Verified]**: `@mediapipe/pose` 0.5 lite model runs locally (WebAssembly), files served by the kiosk, no external requests. A real photo of a person fed in as the camera produced the correct guidance in dev and in kiosk/CSP mode (9/9). **Not tested with live people, real lighting, real webcams, or for CPU load.** The package is Google's *legacy* solution, no longer updated (see §5, R6). |
| 3 | Body positioning / alignment guidance | ✅ / 🟡 | **[Verified]**: Step into view, Step back, Stand fully in frame, Move to the centre (mirror-correct direction), Step a little closer, Good positioning; hysteresis against flicker; green/amber corners; neutral fallback when the model fails (14 unit tests + 5 hook tests + E2E). Thresholds (`THRESHOLDS` in `poseGuidance.js`) are guesses, **not tuned on the real kiosk camera.** |
| 4 | Pose tracking and landmarks | 🟠 | Landmarks are computed about 6 times a second but only used for guidance. No front/side/back orientation, no presence signal for the idle timer, no person-centred framing, **single person only** (MediaPipe Pose legacy tracks one body). |
| 5 | Body segmentation | ⬜ | Not implemented (`enableSegmentation: false`). Not needed for the Decart path (the model handles the body itself), but useful for privacy (blurring bystanders) and visual effects. |
| 6 | Garment selection and catalogue | ✅ | **[Verified]**: 21 products, 7 categories, filter, accent-insensitive search, detail view, selection state, last-tap-wins switching (backend 33/33, frontend 68/68, E2E). 18 real CC0 photos with ≥512 px references; 3 Traditional Wear items use illustrations and are prompt-only. |
| 7 | Garment rendering and body alignment | ⬜ (by design) | **There is no local garment rendering, 2D overlay, warping or 3D fitting.** By design: Decart's model generates the garment in the video. Nothing local can be "aligned"; quality depends on Decart plus good input (camera, lighting, framing, reference photo, prompt). |
| 8 | AI virtual try-on integration (app side) | 🟡 | **[Verified]** by contract and integration tests with a recorder that mimics the SDK interface: connect once, `initialState` with prompt + reference image, `set()` to switch garments without reconnecting, serialised last-tap-wins, teardown on Reset/End/idle/camera loss/unmount, timeout, late-session cleanup. **[Unverified]** against the real service. |
| 9 | Decart API integration (backend token) | 🟡 | **[Verified]** with a mocked SDK: 503 when no key, origin check, rate limit, 60 s TTL, model/origin scoping, `maxSessionDuration`, error mapping, key never returned. E2E "invalid key" shows the error UI, but the sandbox couldn't reach Decart at all, so **a real Decart response (success or 401) has never been received.** |
| 10 | Live AI video generation and streaming | 🟡 | WebRTC streaming is implemented through the SDK (`client.realtime.connect(stream, …)`, `onRemoteStream`). **Never observed.** No latency, quality or stability data exists. |
| 11 | Frontend ↔ backend communication | ✅ | **[Verified]**: REST via Vite proxy (dev) or same origin (kiosk); validation, timeouts, server-offline screen, health polling. |
| 12 | Touch interactions and kiosk mode | 🟡 | **[Verified]**: zoom/context-menu/selection guards (unit), touch-sized buttons, portrait and landscape layouts at 4 viewports, single-server `npm start` with strict CSP. **Not done:** physical touch testing, auto-start on boot, crash restart, fullscreen enforcement beyond browser flags, packaged desktop app. |
| 13 | Error handling and camera recovery | ✅ / 🟠 | Error handling ✅ (AI errors mapped to customer and staff messages; camera states). Camera recovery 🟠: unplug is detected, but **recovery needs a Retry tap**; no auto-reconnect; a **frozen camera** (track alive but no frames) isn't detected. |
| 14 | Performance and memory | ⬜ (unmeasured) | No profiling has been done. Known load: 4 `<video>` elements when the AI is visible (camera + AI, each with a blurred backdrop copy), a 28 px CSS blur on a large display, MediaPipe at ~6 fps, the SDK's per-frame mirror copy, WebRTC encode + decode of 720p. **Unknown whether a mid-range Windows PC handles this smoothly.** |
| 15 | Privacy and security | 🟡 / 🔴 | ✅ Key only in `backend/.env`; 60 s scoped client tokens; CSP; rate limit; input validation; no recording; on-screen notice. 🔴 **The backend listens on all network interfaces** (see B1). 🟠 No explicit customer opt-in before video goes to Decart (only a notice). 🟠 The permanent key sits on every kiosk's disk. |
| 16 | Windows compatibility | 🟡 | **[User-reported]**: extracted and launched on Windows. **[Verified]** on Linux only: all automated suites. Code is portable (Node-only scripts, `path.join`, no shell scripts, import case checked, `.gitattributes`). `npm test` / `npm run e2e` **haven't been reported as run on Windows**; the CI workflow has never run. |

---

## 3. Decart integration audit

### 3.1 Files

| File | Role |
|---|---|
| `backend/src/services/decartTokenService.js` | **Only code that uses the permanent key.** Calls `client.tokens.create({ expiresIn, allowedModels, allowedOrigins, constraints.realtime.maxSessionDuration, metadata })` |
| `backend/src/routes/index.js`, `controllers/systemController.js`, `middleware/originGuard.js` | `POST /api/ai/token`: origin check, rate limit, `Cache-Control: no-store` |
| `backend/src/config/env.js` | `DECART_API_KEY`, `DECART_MODEL`, `DECART_SPEED`, `DECART_TOKEN_TTL_SECONDS`, `DECART_MAX_SESSION_SECONDS` |
| `frontend/src/services/tryon/decartTryOnService.js` | **Only frontend module importing `@decartai/sdk`**: connect, `set()`, events, teardown |
| `frontend/src/services/tryon/errors.js`, `status.js` | Error code → customer/staff message; status constants |
| `frontend/src/hooks/useTryOn.js` | Session lifecycle in React: lazy SDK load, one session, garment queueing, teardown |
| `frontend/src/components/mirror/MirrorStage.jsx`, `VideoSurface.jsx` | Shows the AI `<video>` over the camera only when status is `generating` and frames are playing |
| `frontend/src/services/api.js` | `api.getAiToken()` → `POST /api/ai/token` |
| `frontend/src/test/fakeDecartSdk.js` | Test-only recorder with the SDK's interface (never bundled) |

### 3.2 How camera frames reach Decart

1. `useCamera` opens the webcam (`getUserMedia`, ideal 1280×720@30).
2. On the **first garment tap**, `useTryOn` lazy-loads the SDK chunk and calls `createTryOnSession`.
3. `createDecartClient({ apiKeyProvider })`: the SDK calls our provider, which `POST`s `/api/ai/token`. The backend mints a 60-second client token scoped to the model and the kiosk origin.
4. `client.realtime.connect(cameraStream, { model: models.realtime('lucy-vton-latest'), initialState: { prompt: { text, enhance: false }, image: <reference Blob> }, mirror: true, … })`.
   - **[Verified in SDK source]** With `mirror: true`, the SDK wraps the camera track in a frame pump (MediaStreamTrackProcessor, or a canvas fallback) that flips each frame horizontally before publishing.
   - The camera track is then **published over WebRTC** (LiveKit) to Decart's GPU servers. Signalling goes to `api.decart.ai`; the media server is assigned at runtime.
   - The initial prompt and image are sent as a `set_image` signalling message (`image_data` + `prompt` + `enhance_prompt`). **[Verified in SDK source: `dist/realtime/signaling-channel.js`]**
5. Decart returns a **remote WebRTC video track** → `onRemoteStream(remote)` → shown in the AI `<video>`. The SDK states `connecting → connected → generating`. The UI fades the AI video in on `generating`.
6. Another garment tap → `rt.set({ prompt, enhance: false, image | null })`, which sends another `set_image` on the same connection. No reconnect.
7. Reset / End / idle / camera change / page close → `rt.disconnect()`. Billing stops **[Docs: billed per second of session]**.

There are no HTTP request/response calls per frame. It is one continuous bidirectional WebRTC stream; only the token is a REST call.

### 3.3 Is live video streaming actually implemented?

**Yes in code, no in practice.** Everything needed is written and matches the installed SDK (0.2.14, which is also the latest on npm today). It has **never been executed against Decart**: the build sandbox had no route to Decart, and spending credits requires your approval.

### 3.4 Missing or questionable configuration and implementation

| Item | Status |
|---|---|
| A funded `DECART_API_KEY` in `backend/.env` | Missing (by design; needs you) |
| Model version | `lucy-vton-latest` now resolves to **`lucy-vton-3.6`** **[Docs]**. Consider pinning `DECART_MODEL=lucy-vton-3.6` for reproducible behaviour |
| Output resolution | SDK model spec is **1280×720, 30 fps** for all VTON versions **[Verified, SDK]**. The SDK also accepts `resolution: "720p" \| "1080p"` on connect; the app doesn't use it, and whether VTON honours 1080p is **unknown** (pricing lists 720p) |
| Connection quality | SDK exposes `onConnectionQuality`; the app ignores it (no "poor network" indicator) |
| Session length | `DECART_MAX_SESSION_SECONDS=300` cap → after 5 min the customer sees an **error banner** (`session_limit`) instead of a smooth renewal (B3) |
| Real error payloads | Mapping is based on SDK source, not observed responses |
| Reference image quality impact | Sent correctly per docs; effect on output **unknown** |
| Mirror mode | We send `mirror: true` (always flip). Docs examples use `"auto"` (flip front-facing cameras). Equivalent for a USB webcam that reports `facingMode` user; ours is deterministic |
| Multiple people in view | Decart behaviour **unknown**; our guidance tracks one person |

### 3.5 What depends on Decart and what works locally

| Works fully locally / offline (after install) | Needs Decart (internet + credits) |
|---|---|
| Camera, mirror preview, framing | Any garment appearing on the customer |
| Body detection and positioning guidance | Realistic fit, drape, movement, occlusion |
| Catalogue, search, product photos, detail | Garment switching in the video |
| Session flow, idle timeout, error screens | Side/back views of the garment |
| Kiosk UI, touch guards | AI latency/quality |
| Backend API (except `/api/ai/token`) | `/api/ai/token` (needs the key; minting tokens itself is free) |

### 3.6 First real AI video test (needs your approval; about $3–4 / ₹300 for 2–3 capped sessions)

Pricing **[Docs]**: $0.02 per second standard ($1.20/min), $0.04/s fast. A 60-second capped test costs at most $1.20 (about ₹100) per session. Plan 2–3 short sessions.

1. Create a Decart account at <https://platform.decart.ai>; new accounts get some free credits **[Docs]**. Create an API key.
2. `backend\.env`: `DECART_API_KEY=<key>`, `DECART_MAX_SESSION_SECONDS=60`, `DECART_MODEL=lucy-vton-3.6`.
3. `npm run dev`, open <http://localhost:5173> in Chrome; good, even front lighting; stand 2–3 m from the camera until the guidance says **Good positioning**.
4. Tap **Essential Crew Tee**. Expect "Preparing your virtual try-on…", then the AI video fades in with the "AI try-on preview" label.
5. Record (phone video of the screen): time to first AI frame, visible delay when you raise a hand, garment quality, flicker.
6. Tap **Faux Leather Bomber**, then **Slim Tapered Jeans**, then a Traditional Wear item (prompt-only). Expect switches within a second or two without reconnecting.
7. Turn slowly 90° and 180°. Note how side and back look (this is the key 360° test).
8. Raise arms, cross arms, put hands in pockets (occlusion test).
9. Tap **Reset Try-On** (the session must end; check the Decart dashboard usage stops), then **End Session**.
10. Check the backend terminal for errors. Record results in `docs/TESTING.md`.

**Do not claim the AI works until this test has been done and recorded.**

---

## 4. Requirements gap analysis (commercial Smart Mirror)

| Requirement | What exists | What's still needed | Who can solve it |
|---|---|---|---|
| Continuous real-time camera feed | ✅ Live mirrored feed, unplug detection | Auto-reconnect, frozen-frame detection, real-webcam validation, 24/7 soak test | App (straightforward) |
| AI garment replacement, not 2D overlay | 🟡 Integration with a video-to-video model that regenerates the garment; no overlay anywhere | **First live test**; per-garment quality review; prompt/reference tuning | **Decart model** + tuning |
| Natural fitting and movement | Delegated to Decart | Evaluate on real customers; Decart claims learned cloth dynamics (Lucy 2 announcement), with no metrics published | **Decart model** |
| Accurate arm and hand occlusion | Delegated to Decart | Evaluate (arms crossed, hands in pockets, hair over collar). App can't fix model occlusion errors | **Decart model** |
| Stable tracking without flicker | Delegated to Decart; our UI only fades in once | Evaluate long sessions; Decart claims drift correction ("Smart History Augmentation"), unverified | **Decart model** |
| 360° rotation (front/side/back) | ⬜ Nothing specific. Reference images are front-only. Docs say nothing about back views | Live test first. Possible app help: detect orientation from pose and send a **back-view reference image** when the customer turns (experimental, see Roadmap 4.2). Idle timer must not end the session while the customer turns (B2) | Mostly **Decart**; app can assist |
| Touch garment selection | ✅ | Physical touch validation | App |
| Multiple garments and catalogue | ✅ 21 products; one garment at a time (top *or* bottom per prompt) | Outfit combos (top + bottom at once) need a combined prompt; behaviour unknown. Admin UI / database | App + Decart behaviour |
| Smooth live experience, low latency | Unknown | Measure glass-to-glass latency from India; `fast` mode doubles cost; network QoS at the store | **Decart infrastructure** + store network |
| Standalone Windows app | 🟠 Node server + browser in kiosk mode | Desktop packaging (e.g. Electron), auto-start, crash restart, auto-update, installer | App (standard work) |
| Reliable camera recovery and session management | 🟠 Session management ✅; camera recovery manual | Auto-reconnect, AI session renewal at the cap, presence-based idle | App |

---

## 5. Bugs and risks

### 5.1 Bugs and defects (app side, fixable)

| ID | Severity | Issue | Location |
|---|---|---|---|
| **B1** | **High (security/cost)** | `app.listen(port)` binds to **all interfaces**. On a store LAN, anyone who can reach port 4000 can call `POST /api/ai/token`. The Origin check is trivially spoofed outside a browser, so they can mint billable Decart tokens (limited by the 300 s cap and 10/min rate limit). Bind to `127.0.0.1` by default | `backend/src/server.js` |
| **B2** | **High (UX, blocks 360°)** | The idle timer only counts touches/keys. A customer watching the AI or turning around without touching gets "Still there?" after 2 min and the session ends | `frontend/src/hooks/useIdleTimer.js`, `App.jsx` |
| **B3** | Medium | At `DECART_MAX_SESSION_SECONDS` (300 s) Decart ends the session with `session_limit`, shown as an error banner with Retry, not a smooth renewal | `useTryOn.js`, `errors.js` |
| **B4** | Medium | No camera auto-reconnect after unplug/replug; needs a Retry tap | `useCamera.js` |
| **B5** | Medium | Frozen camera not detected (track `muted`, or no new frames while `readyState` is live) | `useCamera.js` |
| **B6** | Low | `onConnectionQuality` ignored; no feedback on a bad network | `decartTryOnService.js` |
| **B7** | Low (dev only) | React StrictMode double-runs effects in development, so the MediaPipe detector loads twice in dev (closed correctly; wasted time). Production is unaffected | `useBodyGuidance.js` |
| **B8** | Low | In the pose detector, if `pose.send()` throws, the pending resolver is left set; the next frame overwrites it. Harmless today, worth tidying | `mediapipePoseDetector.js` |
| **B9** | Low | Multiple people in front of the mirror: guidance follows whichever body MediaPipe picks; no "one person at a time" message | `poseGuidance.js` |
| **B10** | UX | In portrait the 16:9 AI picture is shown whole (by design, nothing cut off), so the customer occupies maybe a third of the screen height. Needs a person-centred zoom mode | `MirrorStage.jsx`, `fitRect.js` |

No broken imports, failing tests or build errors were found. The last full run had all suites passing (backend 33/33, frontend 68/68, E2E 19 + 17 + 9 + 5), and the build is clean.

### 5.2 Technical risks (not fixable by app code alone)

| ID | Risk | Why it matters |
|---|---|---|
| **R1** | **AI quality unknown** | The whole product value is Decart's output. If garment fidelity, occlusion or stability aren't good enough for your stock, app work can't compensate. Only realtime *video* VTON providers are acceptable replacements, and few exist |
| **R2** | **Output fixed at 1280×720 landscape** | Realtime VTON is 720p 16:9 **[SDK + Docs]**. On a 55" portrait (1080×1920 or 2160×3840) screen you either show it letterboxed (person small) or zoom in on the person (upscaled ~2.5×, visibly soft). Batch supports 9:16; realtime doesn't. Ask Decart about portrait or 1080p realtime |
| **R3** | **360° / back view unknown** | Docs don't mention back or side views; the reference photo is front-only. The back of a garment may be invented by the model |
| **R4** | **Latency from India unknown** | Cloud GPU round trip plus WebRTC. Server regions aren't documented. Must be measured; `fast` mode costs 2× |
| **R5** | **Operating cost** | $0.02/s = **$1.20 per minute per active session** (≈ $72/hour continuous). A 3-minute customer session ≈ $3.60. Needs a business model (session caps, staff-started sessions, volume pricing from Decart) |
| **R6** | MediaPipe legacy package | `@mediapipe/pose` is Google's legacy API, no longer updated. Works now; plan migration to `@mediapipe/tasks-vision` (needs the model file vendored, since it isn't bundled in npm) |
| **R7** | Vendor lock-in / availability | Single cloud provider, no SLA documented, internet required. The architecture isolates the provider in one module, which limits switching cost |
| **R8** | Privacy compliance | Live video of customers is sent to a foreign cloud service. India's DPDP Act 2023 expects clear notice and consent; Decart's data retention for streams isn't documented in what we reviewed. Get legal review and Decart's DPA |
| **R9** | Permanent key on every kiosk | Fine for a pilot; for multiple stores, move token minting to a central server you control |

---

## 6. Technical limitations (current state)

- No local AI or garment rendering; nothing works as "try-on" without Decart and internet.
- One garment at a time per prompt; outfit combinations untested.
- Realtime output is 720p landscape; no native portrait.
- Body detection: one person, legacy model, thresholds untuned.
- No segmentation, no orientation detection, no presence-based session logic.
- Not a packaged Windows application yet (Node + browser kiosk).
- No admin UI, analytics, remote monitoring or multi-store management.
- Sample product photos are demo-grade (upscaled 400×533 CC0 photos); Traditional Wear has none.
- Tested on Linux/Chromium only; no Windows test run reported, no hardware tests.

---

## 7. Architecture suitability (summary; detail in ANTIGRAVITY_ROADMAP.md §2)

| Goal | Verdict |
|---|---|
| Live AI video processing | **Suitable.** Browser WebRTC is exactly what Decart's SDK is built for; the provider is isolated in one module |
| 360° try-on | **Suitable as a host; capability depends on Decart.** The app can add orientation detection and back-view references; it can't create 360° quality the model lacks |
| Windows desktop deployment | **Needs packaging, not a rewrite.** Wrap the existing web app + Express backend in Electron (bundled Chromium = consistent WebRTC/MediaPipe, auto-start, camera auto-permission, crash restart, updates) |
| Commercial retail (multi-store) | **Needs two additions before scale:** a central token/config server (no permanent key on kiosks; per-store usage limits) and remote monitoring/updates. The React/Express code carries over |

---

## Sources

- Decart realtime virtual try-on docs: <https://docs.platform.decart.ai/models/realtime/virtual-try-on>
- Decart pricing: <https://docs.platform.decart.ai/getting-started/pricing>
- Decart FAQ: <https://docs.platform.decart.ai/resources/faq>
- Lucy 2 announcement (Decart's claims on temporal stability and cloth dynamics): <https://decart.ai/publications/lucy-2-introducing-sota-video-generation-in-realtime>
- Installed SDK: `@decartai/sdk` 0.2.14 (`dist/shared/model.js`, `dist/realtime/client.js`, `dist/realtime/signaling-channel.js`, `dist/realtime/browser/mirror-stream.js`)
