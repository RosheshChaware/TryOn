# Smart Mirror: Antigravity Development Roadmap

Companion to [`PROJECT_AUDIT.md`](PROJECT_AUDIT.md) (status, bugs B1–B10, risks R1–R9). Written 1 December 2026 for continuing development in Google Antigravity.

## 0. Rules for every task

- **Don't rebuild from scratch or remove working features.** Extend the existing modules listed per task.
- **Don't spend Decart credits, start billable sessions, deploy publicly or enable paid services without the owner's explicit approval.** Automated tests must never call Decart; use the recorder in `frontend/src/test/fakeDecartSdk.js`.
- **Every task ships with tests,** and all suites stay green: `npm test` (backend + frontend) and `npm run e2e`.
- **Never present a feature as working on Windows, on hardware or with real AI unless it was tested there.** Record results in `docs/TESTING.md`.
- Keep the Decart key server-side only. Keep MediaPipe processing on-device.

## 1. Recommended implementation order

The order isn't strictly by phase number. The **first live Decart test (Task 3.1)** is a gate: its result decides how much Phases 3–4 are worth.

| Step | Tasks | Why this order |
|---|---|---|
| 1 | **Phase 1** (all): stabilise, fix B1–B6 | Cheap, low risk, removes known defects (B1 is a cost/security hole) |
| 2 | **Task 3.1, live Decart evaluation (GATE)** | One afternoon and about $3–4 tells you whether the AI meets the product bar (quality, latency, side/back views, occlusion). Do it before investing in 2–4 |
| 3 | **Phase 5.1 + 5.2**: measure performance on the target PC | Pick the hardware before building heavier features |
| 4 | **Phase 2**: presence, orientation, multi-person, tasks-vision migration | Needed by the 360° and session work |
| 5 | **Phase 3** (rest): session renewal, quality UI, live-test harness | Makes the AI path production-grade |
| 6 | **Phase 4**: realism, back views, smart framing | Only what the gate showed is worth doing |
| 7 | **Phase 6**: retail UI and catalogue | Store-facing polish |
| 8 | **Phase 7**: privacy, security, packaging | Before any pilot in a real store. **7.1 consent** must be done before the first customer pilot |

**Decision point after step 2:** if Decart's output fails your bar (garment fidelity, occlusion, stability, latency or back view), stop and discuss with Decart (enterprise, newer models, portrait/1080p) before continuing. App work can't fix model quality.

---

## 2. Architecture decisions

| Question | Assessment | Change needed |
|---|---|---|
| **Live AI video processing** | Suitable. Decart's SDK is browser WebRTC; the camera track goes straight to Decart and the returned track is shown. All AI code is isolated in `services/tryon/` + `useTryOn.js` | None structurally. Add connection-quality and latency telemetry (3.3) |
| **360° try-on** | The app can host it; the capability is the model's. Realtime VTON is 1280×720 landscape; docs don't cover back views | Add orientation detection (2.3) and back-view reference switching (4.2) as an **experiment**; validate with 3.1 first |
| **Windows desktop deployment** | The current "Node server + browser kiosk" works but isn't a product (manual start, browser updates can change behaviour, permission prompts) | **Package with Electron** (7.5): bundled Chromium, Express in the main process or as a child process, auto-start, auto camera permission, crash restart, signed installer, auto-update. The React app and backend are reused unchanged |
| **Commercial multi-store deployment** | A permanent API key on every kiosk, no fleet visibility | **Central "mirror cloud" service** (7.3): mints Decart client tokens for authenticated kiosks, enforces per-store minute budgets, serves the catalogue, collects health telemetry. The kiosk backend becomes a thin local proxy. Do this before more than one or two pilot stores |
| **Data layer** | JSON catalogue behind a 3-method repository | Add a Supabase/Postgres repository (6.4); no frontend change needed |

**Not recommended:** image-based (single-frame) VTON models as a replacement. They don't meet the live-video requirement. If Decart fails the gate, evaluate only **realtime video** VTON providers, and keep the provider swappable via `services/tryon/`.

---

## Phase 1: Fix existing bugs and stabilise

### 1.1 Bind backend to localhost by default (B1, security)
- **Feature:** New `HOST` env var (default `127.0.0.1`). `app.listen(port, host)`. Document `HOST=0.0.0.0` only for deliberate LAN setups.
- **Existing files:** `backend/src/server.js`, `backend/src/config/env.js`
- **Modify:** `server.js`, `env.js`, `backend/.env.example`, root `.env.example`, `README.md` §5.1
- **Dependencies:** none
- **Expected result:** The API is unreachable from other machines on the store network.
- **Acceptance tests:** backend test: config default host is `127.0.0.1`; manual: `curl http://<kiosk-LAN-IP>:4000/api/health` from another PC fails, `http://localhost:4000` works.
- **Hardware:** none

### 1.2 Presence-aware idle timer (B2)
- **Feature:** Treat "a person is detected in front of the mirror" (body guidance state ≠ `no-person`) as activity, so a customer watching the AI or turning around isn't timed out. Still time out when nobody is present (e.g. 20 s of `no-person` → warning, then end). Fallback to touch-only when detection is unavailable.
- **Existing files:** `frontend/src/hooks/useIdleTimer.js`, `frontend/src/App.jsx`, `frontend/src/hooks/useBodyGuidance.js`, `frontend/src/components/mirror/MirrorStage.jsx`
- **Modify:** expose `guidance` from `MirrorStage` up to `App` (lift `useBodyGuidance` into `App` or add an `onPresence` callback); add `poke()` / `presence` input to `useIdleTimer`; new env `VITE_ABSENT_TIMEOUT_MS`
- **Dependencies:** none
- **Expected result:** A session stays alive while someone stands there; it ends soon after they walk away (saving AI cost).
- **Acceptance tests:** unit (fake timers): presence keeps the timer reset; absence triggers the warning after the configured time; touch still resets. E2E: in `e2e/pose.mjs`, the "good" photo with idle 30 s → no warning after 35 s; the "empty" scene → warning appears.
- **Hardware:** validate with real people (Phase 7.4 checklist).

### 1.3 Graceful AI session renewal at the time cap (B3)
- **Feature:** When `sessionEnded` reason is `session_limit` and the customer is still present, silently reconnect with the current garment (new token), showing "Refreshing try-on…". Cap total renewals per customer session (e.g. `VITE_MAX_AI_RENEWALS`, default 2) to bound cost.
- **Existing files:** `frontend/src/hooks/useTryOn.js`, `frontend/src/services/tryon/decartTryOnService.js`, `errors.js`
- **Modify:** `useTryOn.js` (renewal branch), `errors.js` (non-alarming message), `MirrorStage.jsx` (status text)
- **Dependencies:** none
- **Expected result:** No error banner after 5 minutes; a short refresh instead, bounded by the renewal cap.
- **Acceptance tests:** hook test with the recorder SDK: emit `sessionEnded {reason:'session_limit'}` → a new `connect` with the last garment; after N renewals → friendly "session ended" state with no auto-reconnect.
- **Hardware:** none

### 1.4 Camera auto-reconnect (B4)
- **Feature:** While status is `disconnected` or `unavailable` and the session is active, retry `start()` on `navigator.mediaDevices` `devicechange` and every 3 s (backoff to 15 s). Stop retrying on End Session.
- **Existing files:** `frontend/src/hooks/useCamera.js`, `App.jsx`
- **Modify:** `useCamera.js` (option `autoReconnect: true`), `MirrorStage.jsx` ("Reconnecting camera…" card)
- **Expected result:** Replugging the webcam restores the mirror without a tap.
- **Acceptance tests:** jsdom unit with a mocked `getUserMedia` / `devicechange`; E2E: extend the smoke "camera disconnect" case so it recovers automatically after the mock device returns.
- **Hardware:** physical unplug/replug on the kiosk PC.

### 1.5 Frozen-camera watchdog (B5)
- **Feature:** Detect a live track that stopped producing frames: listen to `track.onmute` / `onunmute`, and use `video.requestVideoFrameCallback` to check frame progress; after 4 s without frames → status `disconnected` → auto-reconnect (1.4).
- **Existing files:** `useCamera.js`, `components/mirror/VideoSurface.jsx`
- **Create:** `frontend/src/hooks/useFrameWatchdog.js` (+ test)
- **Acceptance tests:** unit with fake timers and a fake `requestVideoFrameCallback`.
- **Hardware:** test with a USB hub power-cycle.

### 1.6 Tidy-ups (B6–B8)
- Surface `onConnectionQuality` (see 3.3).
- In `mediapipePoseDetector.js`, clear `pending` in a `try/finally` around `send()`.
- Optional: guard the dev-only StrictMode double load with a module-level detector promise.
- **Acceptance:** existing tests green, plus a unit test for the `send()` failure path.

### 1.7 Run and record the suites on Windows
- **Feature:** Run `npm run setup`, `npm test`, `npm run build`, `npm start`, `npm run e2e:setup`, `npm run e2e` on Windows 10 and 11 (CMD and PowerShell). Push to GitHub and make `.github/workflows/ci.yml` pass on `windows-latest`.
- **Modify:** whatever fails; `docs/TESTING.md` with real Windows results.
- **Acceptance:** CI green on Windows + Ubuntu; TESTING.md lists the Windows versions tested.
- **Hardware:** a Windows 10 and a Windows 11 PC (or VMs for the non-camera parts).

---

## Phase 2: Camera, body detection, pose tracking, segmentation, occlusion

> **Occlusion and garment-on-body alignment are performed by the Decart model**, which regenerates the video. The app has no local garment layer to occlude. Phase 2 provides the *signals* the product needs (presence, orientation, framing, privacy masks), not a local renderer. Don't build a 2D overlay as a substitute.

### 2.1 Migrate to MediaPipe Tasks Vision PoseLandmarker (R6)
- **Feature:** Replace the legacy `@mediapipe/pose` with `@mediapipe/tasks-vision` `PoseLandmarker` (maintained; GPU delegate; `numPoses` > 1; optional segmentation masks). Keep `poseGuidance.js` unchanged; landmark indices are the same 33-point BlazePose set.
- **Existing files:** `frontend/src/services/pose/mediapipePoseDetector.js`, `frontend/scripts/copy-mediapipe.mjs`, `useBodyGuidance.js`
- **Create:** `frontend/src/services/pose/tasksPoseDetector.js`; `frontend/public/models/pose_landmarker_lite.task` (vendored, Apache-2.0, with a SHA-256 check in the copy script) or a one-time `scripts/fetch-models.mjs`
- **Modify:** the copy script (wasm from `@mediapipe/tasks-vision/wasm`), `useBodyGuidance.js` (detector factory), backend CSP if workers are needed (`worker-src 'self' blob:` already set)
- **Dependencies:** `@mediapipe/tasks-vision`; the model file from Google's MediaPipe model hub (download once; not available via npm)
- **Expected result:** Same guidance behaviour; lower CPU with the GPU delegate; supports up to 2–3 people.
- **Acceptance tests:** all `poseGuidance` tests unchanged and green; `e2e/pose.mjs` 9/9 with the new detector; kiosk CSP run passes; no external requests.
- **Hardware:** compare CPU% old vs new on the target PC.

### 2.2 Multi-person handling (B9)
- **Feature:** Detect more than one person; pick the largest/most central as the "customer"; show "One person at a time, please" when two are similarly prominent, and pause AI garment switching until resolved.
- **Files:** `poseGuidance.js` (new state `MULTIPLE`), `useBodyGuidance.js`, `MirrorStage.jsx`
- **Acceptance:** unit tests with two synthetic poses; E2E scene composed of two copies of the test photo.

### 2.3 Body orientation (front / side / back)
- **Feature:** Estimate facing direction from landmarks: shoulder width vs. torso height ratio, nose and eye visibility, left/right shoulder order, landmark `z`. Output `front | left | right | back` with hysteresis.
- **Create:** `frontend/src/services/pose/orientation.js` (+ tests)
- **Modify:** `useBodyGuidance.js` (also return `orientation`), `MirrorStage.jsx` (debug overlay in staff mode)
- **Expected result:** A reliable orientation signal for 4.2 and for analytics.
- **Acceptance tests:** unit tests with synthetic poses; record a short real video of a person turning 360° (with consent) as a y4m/MJPEG fixture and check the sequence front→side→back→side→front.
- **Hardware:** the kiosk camera at its installed height.

### 2.4 Person-centred framing signal
- **Feature:** Smoothed body bounding box (from landmarks) in camera coordinates, exposed for smart framing (4.3).
- **Files:** `useBodyGuidance.js`, new `frontend/src/utils/bodyBox.js` (+ test)
- **Acceptance:** unit tests (smoothing, clamping).

### 2.5 Optional: segmentation for privacy (bystander blur)
- **Feature:** With PoseLandmarker segmentation masks, blur everything except the primary customer **in the local preview only**, behind a setting. Sending modified frames to Decart is **not** recommended until tested in 3.1, since it may hurt model quality.
- **Files:** new `frontend/src/components/mirror/SegmentedPreview.jsx` (canvas/WebGL), `useBodyGuidance.js`
- **Dependencies:** 2.1
- **Acceptance:** E2E: two-person scene; the second person's region is blurred in the preview; measure the CPU/GPU cost (Phase 5).

---

## Phase 3: Complete the live AI video try-on engine

### 3.1 First live Decart evaluation (GATE, needs owner approval and credits)
- **Feature:** Run the protocol in `PROJECT_AUDIT.md` §3.6 on the real kiosk PC, store-like lighting, the installed camera, the store's network.
- **Files:** none to code; results go in `docs/TESTING.md` and a new `docs/LIVE_AI_EVALUATION.md` (videos, timings, per-garment scores)
- **Dependencies:** funded Decart account; `DECART_API_KEY`; `DECART_MAX_SESSION_SECONDS=60`; `DECART_MODEL=lucy-vton-3.6`
- **Expected result:** Measured: time to first AI frame, perceived motion latency, garment fidelity per product, flicker, occlusion (arms, hands, hair), side and back views, behaviour with 2 people, cost per minute.
- **Acceptance:** a written evaluation with videos; an explicit go / no-go decision by the owner.
- **Hardware:** kiosk PC, webcam at final position, display, store network (wired preferred).

### 3.2 Approval-gated live test script
- **Feature:** `e2e/live-decart.mjs`: refuses to run unless `DECART_API_KEY` is set **and** `--i-approve-billing` is passed; uses a real camera (or a recorded person video), caps sessions to 45 s, taps garment A → B → C, screenshots, measures time-to-first-frame with `requestVideoFrameCallback`, disconnects, prints seconds billed.
- **Files:** create `e2e/live-decart.mjs`; document in `docs/TESTING.md`. **Never** wire it into `npm run e2e`.
- **Acceptance:** without the flag it exits immediately with an explanation (test this path automatically).

### 3.3 Connection quality and latency telemetry
- **Feature:** Handle the SDK's `onConnectionQuality`; show a subtle "Network slow" indicator; log time-to-first-AI-frame, reconnect counts and session seconds to the backend (`POST /api/telemetry`, no images or video).
- **Files:** `decartTryOnService.js`, `useTryOn.js`, `MirrorStage.jsx`, new backend route + controller + test
- **Acceptance:** recorder-SDK tests for quality events; backend validation tests.

### 3.4 Pin model and expose resolution option
- **Feature:** Default `DECART_MODEL=lucy-vton-3.6` (pinned); add `DECART_RESOLUTION` (`720p` default, `1080p` experimental) passed to `connect({ resolution })` **only after** 3.1 confirms VTON supports it and the price.
- **Files:** `backend/src/config/env.js`, `systemController.js` (public config), `decartTryOnService.js`, `.env.example` files
- **Acceptance:** contract test asserts `resolution` is passed only when configured.

### 3.5 Outfit combinations (top + bottom)
- **Feature:** Let the customer keep a top and a bottom; send a combined prompt ("Substitute the current top with … and the current pants with …"). Decide reference-image strategy (one image per `set()`, so test which garment to reference, or a composite image) based on a live test.
- **Files:** `useTryOn.js` (outfit state), `App.jsx`, catalogue UI (`ProductDetail.jsx`), `decartTryOnService.js`
- **Acceptance:** hook tests for the combined state; live evaluation of fidelity (approval needed).

### 3.6 Token and session hardening
- **Feature:** Lower `DECART_TOKEN_TTL_SECONDS` to the minimum that reliably connects; per-day minute budget enforced by the backend (refuse tokens when exceeded); metadata with store/kiosk id.
- **Files:** `decartTokenService.js`, `env.js`, new usage store (JSON file now, DB later), tests
- **Acceptance:** backend tests: budget exceeded → 429 with a clear code; UI shows "Try-on unavailable right now".

---

## Phase 4: Garment realism, temporal consistency, 360°

> These tasks tune what the model receives and how its output is shown. They can't add capabilities the model doesn't have. Base every change on 3.1 findings.

### 4.1 Studio reference images and prompt tuning
- **Feature:** Replace CC0 demo photos with studio photos of real stock (front, flat or ghost mannequin, white background, ≥1024 px). Rewrite prompts per Decart's VTON prompting guide (colour, material, fit, details; "substitute" vs "add"). Add Traditional Wear references.
- **Files:** `backend/public/products/`, `backend/src/data/catalogue.json`; use `npm run images:import` / `images:check`
- **Acceptance:** `images:check` 0 errors; live A/B per garment (prompt-only vs prompt+reference), scored in `docs/LIVE_AI_EVALUATION.md`.

### 4.2 Orientation-aware back-view references (experimental)
- **Feature:** Optional `tryOn.backReferenceImage` and `backPrompt` per product. When orientation (2.3) is stably `back` for N frames, call `set()` with the back reference; switch back on `front`. Debounce to avoid visible jumps.
- **Files:** `productSchema.js`, `catalogue.json`, `useTryOn.js`, `decartTryOnService.js`, `MirrorStage.jsx`
- **Dependencies:** 2.3; back photos of garments
- **Expected result:** Better back views **if** the model uses the reference during a back view (unknown).
- **Acceptance:** recorder-SDK tests (orientation sequence → `set()` calls, debounced); live evaluation comparing with and without it. Remove the feature if it doesn't measurably help.

### 4.3 Smart person-centred framing for portrait screens (B10, R2)
- **Feature:** New `VITE_MIRROR_FIT=person` mode: crop the camera and AI video around the smoothed body box (2.4), keeping the person roughly 85% of the stage height, with slow pan/zoom easing. Cap zoom (e.g. 2×) to limit softness.
- **Files:** `utils/fitRect.js` (new `personRect`), `VideoSurface.jsx` (CSS transform on both layers so they stay aligned), `MirrorStage.jsx`
- **Acceptance:** unit tests for the crop maths; E2E with the "good" and "off-centre" photos: the person's box occupies ≥70% of the stage height and the transform is identical for both layers.
- **Hardware:** judge sharpness on the real 43–55" panel.

### 4.4 Temporal stability measures (app side)
- **Feature:** Avoid app-induced instability: no `set()` while switching is in flight (exists), no garment changes during fast motion (optional, using pose velocity), keep the AI layer visible through brief `reconnecting` states, crossfade on garment change.
- **Files:** `useTryOn.js`, `MirrorStage.jsx`
- **Acceptance:** recorder-SDK tests; live observation.

### 4.5 Capture guidance for model quality
- **Feature:** From 3.1 results, encode the camera/lighting requirements: minimum brightness check (average luma of camera frames) with a "Lighting too dark" staff warning; recommended exposure settings.
- **Files:** new `frontend/src/hooks/useLightingCheck.js` (+ test), `docs/HARDWARE.md`

---

## Phase 5: Performance and Windows hardware compatibility

### 5.1 Performance instrumentation
- **Feature:** Staff-only overlay (hidden gesture or `?debug=1`):
  - displayed FPS of the camera and AI layers (`requestVideoFrameCallback`)
  - pose inference ms
  - JS heap (`performance.memory`, Chromium)
  - AI time-to-first-frame

  Also optional periodic POST of these numbers to `/api/telemetry`.
- **Create:** `frontend/src/components/debug/PerfOverlay.jsx`, `frontend/src/hooks/usePerfStats.js` (+ tests)
- **Acceptance:** the overlay renders in E2E with `?debug=1`; numbers are non-zero.

### 5.2 Target hardware benchmark and spec
- **Feature:** Benchmark 2–3 candidate PCs over a 60-minute soak with the camera, body detection and (with approval) AI running. Record CPU, GPU, RAM, temperature and FPS.
- **Starting point, to be validated rather than assumed:**
  - Windows 11 Pro
  - Intel Core i5 (12th gen+) or Ryzen 5 (5000+)
  - 16 GB RAM, SSD
  - a UVC 1080p webcam with good low-light performance
  - wired Ethernet, ≥20 Mbps symmetric
- **Files:** create `docs/HARDWARE.md` (spec, camera placement, display settings, power/sleep, Windows Update policy, network ports)
- **Acceptance:** documented benchmark table; memory growth <10% over 60 minutes.

### 5.3 Adaptive degradation
- **Feature:** If FPS drops: disable the blurred backdrop copies, lower pose fps to 3, use `cover` fit. Make each switch configurable.
- **Files:** `VideoSurface.jsx`, `useBodyGuidance.js`, `MirrorStage.jsx`, `usePerfStats.js`
- **Acceptance:** unit tests for the policy; E2E forcing low-FPS mode.

### 5.4 Webcam compatibility
- **Feature:** Test 3–4 common webcams (resolution negotiation, exposure, `facingMode` reporting, MJPEG vs YUY2 frame rate). Persist the selected camera `deviceId` across restarts (localStorage, try/catch).
- **Files:** `useCamera.js`, `docs/HARDWARE.md`
- **Hardware:** the webcams themselves.

---

## Phase 6: Touchscreen UI, catalogue and retail kiosk features

### 6.1 Customer consent and start flow
- **Feature:** Before the **first AI try-on** in a session, a one-tap consent screen: "Your live video will be processed by a cloud AI service to show the garment. Nothing is recorded by this mirror." Two buttons, Agree and Not now. Without consent: mirror and catalogue only.
- **Files:** new `frontend/src/components/session/AiConsent.jsx`, `App.jsx`, `useTryOn.js` (block connect until consented), `systemController.js` (configurable text)
- **Acceptance:** hook/E2E: no token request before consent; decline → no AI traffic.

### 6.2 Touch UX refinements
- Larger product cards on portrait.
- A sticky "Try this on" button in product detail.
- Swipe between categories.
- Haptic-free visual press feedback.
- 44 px+ target audit in E2E (assert every interactive element is ≥44×44 CSS px).
- **Files:** `components/catalogue/*`, `components/ui/Button.jsx`, `e2e/smoke.mjs`

### 6.3 Size/colour variants and "send to phone"
- **Feature:** Variant selection (colour → different reference image/prompt); a QR code linking to the product page or a store cart.
- **Files:** `productSchema.js`, `catalogue.json`, `ProductDetail.jsx`; a QR library (e.g. `qrcode`, MIT)
- **Acceptance:** schema and UI tests.

### 6.4 Catalogue database and admin
- **Feature:** Supabase/Postgres repository implementing `listCategories`, `listProducts`, `getProductById`; staff admin page (PIN-protected) to add products and upload photos (runs the same validation as `images:import`).
- **Files:** `backend/src/repositories/supabaseProductRepository.js`, `backend/src/app.js` (repository selection by env), new admin routes + tests, new `frontend/src/admin/` app
- **Dependencies:** Supabase project (free tier OK for development; **owner approval before any paid plan**)
- **Acceptance:** the repository passes the same tests as the JSON repository (shared test suite).

### 6.5 Staff mode
- **Feature:** Hidden gesture + PIN → camera selector, test-AI button, perf overlay, guidance thresholds, kiosk id, logs.
- **Files:** new `frontend/src/components/staff/`, `App.jsx`

### 6.6 Localisation
- **Feature:** English + Hindi (and regional languages as needed) for all customer strings.
- **Files:** new `frontend/src/i18n/`, all components with text

### 6.7 Privacy-safe analytics
- **Feature:** Counts only: sessions, try-ons per product, average AI seconds, errors. No images, no personal data.
- **Files:** backend telemetry route (3.3), simple report page in admin

---

## Phase 7: Privacy, security, testing, production packaging

### 7.1 Privacy compliance
- **Feature:** DPDP Act 2023 review with a lawyer. Obtain Decart's data processing terms (retention of streamed video). Add store signage text, consent logging (counts only), and a privacy page reachable from the idle screen.
- **Files:** `docs/PRIVACY.md`, `IdleScreen.jsx`, `AiConsent.jsx`
- **Acceptance:** sign-off by the owner and legal adviser.

### 7.2 Security hardening
- `HOST=127.0.0.1` (1.1).
- Remove the permanent key from kiosks (7.3).
- Dependency audit in CI (`npm audit --omit=dev`).
- Helmet CSP review (narrow `connect-src` to Decart/LiveKit hosts once known from 3.1).
- Lock the Windows account (Assigned Access).
- **Files:** `backend/src/app.js`, `.github/workflows/ci.yml`, `docs/SECURITY.md`

### 7.3 Central token and config service (multi-store)
- **Feature:** A small cloud service (same Express code style) that authenticates kiosks (device key or mTLS), mints Decart client tokens with `allowedOrigins` = kiosk origin, enforces per-store budgets, serves the catalogue and receives telemetry. The kiosk backend's `/api/ai/token` forwards to it.
- **Files:** new `cloud/` package (or separate repo); `backend/src/services/decartTokenService.js` gains a "remote" mode; env `TOKEN_SERVICE_URL`, `KIOSK_ID`, `KIOSK_SECRET`
- **Acceptance:** contract tests both sides; the kiosk works with no `DECART_API_KEY` locally.
- **Approval:** deploying this publicly needs owner approval.

### 7.4 Test completeness
- Windows CI green (1.7).
- **Hardware checklist** in `HANDOFF.md` §6 executed and recorded.
- 8-hour soak test (camera + detection; AI only with approval).
- Live script 3.2 run per release (approval).
- Visual regression screenshots for portrait/landscape.

### 7.5 Windows desktop packaging (Electron)
- **Feature:** `desktop/` Electron app:
  - starts the Express backend (child process or in-process)
  - opens a frameless fullscreen kiosk window at `http://127.0.0.1:<port>`
  - auto-grants camera permission for that origin only (`session.setPermissionRequestHandler`)
  - blocks navigation away from the origin
  - restarts the renderer on crash
  - launches at login
  - logs to `%APPDATA%`
- **Create:** `desktop/package.json`, `desktop/main.js`, `desktop/preload.js`, `electron-builder.yml` (NSIS installer), docs
- **Dependencies:** `electron`, `electron-builder` (MIT); code-signing certificate (paid, **owner approval**); auto-update host (optional)
- **Expected result:** One `.exe` installer; the mirror starts by itself after boot, with no browser or terminal visible.
- **Acceptance:** installs on a clean Windows 11 VM; reboot → app in fullscreen within 30 s; camera works without a prompt; unplugging the network shows the offline state; all existing E2E pass against the packaged app (Playwright `_electron`).
- **Hardware:** the kiosk PC.

### 7.6 Remote operations
- Health heartbeat to the central service, remote log fetch, staged auto-updates, and an alert when a kiosk is offline or AI errors spike.

---

## 3. Acceptance gates summary

| Gate | Pass condition |
|---|---|
| G0 Stabilised | Phase 1 merged; all suites green on Windows + Linux CI |
| **G1 AI viable** | Task 3.1 written evaluation; owner go decision on quality, latency, 360°, cost |
| G2 Hardware chosen | 5.2 benchmark; 60-minute soak without FPS collapse or memory growth |
| G3 Pilot-ready | Consent (6.1), privacy review (7.1), Electron installer (7.5), hardware checklist done |
| G4 Multi-store | Central token service (7.3), remote ops (7.6), DB catalogue (6.4) |

## 4. File index (most-touched files)

| Concern | Files |
|---|---|
| Decart (frontend) | `frontend/src/services/tryon/decartTryOnService.js`, `errors.js`, `status.js`, `frontend/src/hooks/useTryOn.js` |
| Decart (backend) | `backend/src/services/decartTokenService.js`, `backend/src/config/env.js`, `backend/src/controllers/systemController.js`, `backend/src/routes/index.js` |
| Camera | `frontend/src/hooks/useCamera.js`, `frontend/src/components/mirror/VideoSurface.jsx` |
| Body detection | `frontend/src/services/pose/*`, `frontend/src/hooks/useBodyGuidance.js`, `frontend/scripts/copy-mediapipe.mjs` |
| Mirror UI | `frontend/src/components/mirror/MirrorStage.jsx`, `frontend/src/utils/fitRect.js` |
| Session | `frontend/src/App.jsx`, `frontend/src/hooks/useIdleTimer.js` |
| Catalogue | `backend/src/data/catalogue.json`, `backend/src/repositories/*`, `frontend/src/components/catalogue/*`, `backend/scripts/*` |
| Tests | `backend/test/*`, `frontend/src/**/*.test.*`, `frontend/src/test/fakeDecartSdk.js`, `e2e/*.mjs` |
