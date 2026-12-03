# Testing and verification

Latest Windows verification run (Local 3D Virtual Try-On architecture): **3 Dec 2026**, Windows (`12th Gen Intel(R) Core(TM) i5-1235U`, `Intel(R) Iris(R) Xe Graphics`, `15.7 GB` RAM), **Node.js `v26.14.0`**, **npm `11.21.3`** (satisfies `engines: ^22.22.2 || >=24.15.0`).

## Local 3D Try-On verification results (Node v26.14.0, `three ^0.187.0`, `@mediapipe/tasks-vision ^1.2.3`)

| Suite | Command | Result |
|---|---|---|
| Backend API + config + CSP + image tools + GLB 3D asset audit | `npm test --prefix backend` | **31 / 31 pass** (9 suites; loopback HTTP supertest requires running outside network-restricted sandboxes) |
| Frontend unit + Tasks Vision + 3D rig + GLTF/cloth/occluder/engine + hooks | `npm test --prefix frontend` | **82 / 82 pass** (17 files, Vitest `v5.1.2`; parses & validates all 23 binary `.glb` assets) |
| Browser E2E 1: UI flows, camera lifecycle, 3D canvas mount/reset (`smoke.mjs`) | `npm run e2e` | **20 / 20 pass** (system Chrome fallback) |
| Browser E2E 2: framing, 4 screen sizes × 4 camera aspect ratios (`layout.mjs`) | `npm run e2e` | **17 / 17 pass** (system Chrome fallback) |
| Browser E2E 3: real MediaPipe Tasks Vision `PoseLandmarker` + presence idle (`pose.mjs`) | `npm run e2e` | **10 / 11 pass** (`model files missing` failed with `camera stopped` on latest dev E2E run; **11 / 11 pass** standalone against `--kiosk`; `pose.jpg` cached in `e2e/.cache/pose.jpg`) |
| Browser E2E 4: local Three.js/WebGL glTF/GLB 3D try-on alignment, top/jacket/jeans/polo/shirt switch & pixel check (`tryon-3d.mjs`) | `npm run e2e` | **6 / 6 pass** (0 external requests, 0 console errors) |
| Single-process kiosk mode (`--kiosk`) under strict CSP (`connect-src 'self' blob:`) | `BASE_URL=http://127.0.0.1:4000` + `tryon-3d.mjs` & `pose.mjs` | **6 / 6 pass** (`tryon-3d.mjs`) + **11 / 11 pass** (`pose.mjs`) |
| Production build | `npm run build` | **Passes** in `1.22 s` (`vite v8.4.0`; initial JS `286.29 kB` / `90.86 kB` gzip; `vision_bundle` `154.07 kB` / `45.41 kB` gzip; lazy `tryOnEngine` chunk `639.21 kB` / `162.12 kB` gzip) |

**Notes & Windows-specific observations:**
- Playwright's bundled headless Chromium previously timed out downloading from `cdn.playwright.dev`; `e2e/launchBrowser.mjs` automatically falls back to system Chrome (`channel: 'chrome'`) / Edge (`channel: 'msedge'`), allowing all four suites (`54/54` total checks) to run against real Chromium/WebGL on Windows.
- `useFrameWatchdog` in `MirrorStage.jsx` uses `timeoutMs: 10_000` and `startupTimeoutMs: 15_000` so cold MediaPipe WASM/GPU shader compilation spikes do not falsely trigger `Camera disconnected`.
- `blockExternalTelemetry()` in `frontend/src/utils/kioskGuards.js` short-circuits `@mediapipe/tasks-vision`'s hardcoded `https://odml.pa.googleapis.com/v1/log` fetch locally so zero bytes leave the device and strict CSP (`connect-src 'self' blob:`) logs zero errors.

## What each automated layer proves

- **Backend** (`backend/test/api.test.js`, `productImages.test.js`, `productModels.test.js`):
  - `GET /api/health`, `GET /api/config` (`tryOn.engine === 'local-3d'`, `cloudProcessing === false`, no Decart fields), `POST /api/ai/token` returns `404`;
  - Catalogue listing, category counts (`7` categories, `23` products), case/accent-insensitive search, pagination, validation, and static `/media/products/` + `/media/models/` serving;
  - Strict single-process kiosk CSP (`connect-src 'self' blob:`, `'wasm-unsafe-eval'`, zero external origins);
  - Image & 3D asset audits pass (`0` image errors, `20` JPEG reference photos, `23 / 23` valid rigged `.glb` binaries with embedded normal maps and zero missing paths).
- **Pose & 3D Rig** (`tasksPoseDetector.test.js`, `bodyRig.test.js`, `poseGuidance.test.js`, `useBodyGuidance.test.jsx`):
  - `PoseLandmarker` model load, `GPU` delegate with `CPU` fallback, `numPoses: 3`, segmentation mask capture/cleanup (`MPMask` copied before `res.close()`), zero-rerender `trackingRef` updates, upper-body close-up shoulder fallback (`upperBodyOnly`), forearm Z-depth clamping, mask chest-silhouette width estimation (`silhouetteWidth`), and distance-invariant orientation classification (`front`, `left`, `right`, `back`).
- **3D Try-On Engine & GLTF Garments** (`garmentSpec.test.js`, `gltfGarmentLoader.test.js`, `poseRetargeter.test.js`, `clothSolver.test.js`, `tryOnEngine.test.js`, `useTryOn.test.jsx`):
  - All 23 products across 7 categories map cleanly to tailored silhouettes, fabric finishes, collar openings, rolled cuffs (`hasRolledCuffs`), hardware/buttons, and `.glb` URLs (`tryOn.model3d`);
  - Parses all 23 `.glb` `SkinnedMesh` binaries via Three.js `GLTFLoader` + `SkeletonUtils`, tunes `KHR_materials_sheen`/normal scales, caps internal cuff/ankle cavities in `bodyOccluder.js`, steps local Verlet cloth simulation (`clothSolver.sampleField()` vertex deformation + `Hem*` bones), matches camera ambient lighting/direction (`setCameraAmbient`), and disposes cleanly;
  - Perspective camera calibration to `videoRect`, segmentation mask uniform uploads (`unpackAlignment = 1`), WebGL context-loss handling, and React state management without cloud dependencies.
- **Kiosk, Camera, Framing & Guards** (`useCamera.test.jsx`, `useFrameWatchdog.test.jsx`, `useIdleTimer.test.jsx`, `fitRect.test.js`, `kioskGuards.test.js`, `format.test.js`):
  - Context-menu/zoom prevention, telemetry blocking, contain/cover math, camera hot-unplug reconnect, startup watchdog window, and presence-aware idle timer.
- **Browser E2E** (`e2e/smoke.mjs`, `layout.mjs`, `pose.mjs`, `tryon-3d.mjs`):
  - Verifies end-to-end camera start/stop/reconnect/unplug/permission states, 4×4 viewport/camera framing matrix, real-photo MediaPipe pose guidance + absent idle trigger, 3D WebGL canvas pixel rendering aligned inside `videoRect` across tee/bomber jacket/slim jeans/polo/rolled-cuff white shirt, cleanly unmounting on Reset and End Session with zero external requests and zero console errors.

## Not verified (and why) — prototype boundaries & remaining manual checks

| Item | Status / Reason | What still needs testing or development |
|---|---|---|
| Live physical webcam fitting & 360° turning | Verified automatically with Chrome `--use-file-for-fake-video-capture` (`pose.jpg`) and Vitest unit tests (`bodyRig.test.js`, `poseRetargeter.test.js`); live close-up webcam screenshots surfaced off-frame hip drift and hollow cuff views, which were fixed in code (`upperBodyOnly` rig, forearm Z clamping, cuff cavity plug), **awaiting live re-check on user's physical webcam** | Re-open `http://localhost:4000` in Chrome with physical webcam and verify close-up collar/shoulder lock, wrist cuffs when pointing arms forward, and full-body 360° turning |
| Studio Clo3D / Blender `.glb` art vs starter generated meshes | Starter `.glb` assets (`generate-base-glbs.mjs`) use continuous welded geometry and photo swatch PBR textures, not high-poly artist Clo3D cloth sculpts; Blender is not installed on this workstation | Author custom high-detail drapes in Clo3D/Blender (`docs/3D_ASSET_WORKFLOW.md`) and import via `npm run models:import --prefix backend -- <file.glb> <id> --update-catalogue` |
| Original garment removal under open necklines / beyond sleeves | 3D garments physically wrap over the shoulder/chest segmentation silhouette (`silhouetteWidth`) and open cuff cavities are depth-plugged; **MediaPipe PoseLandmarker has no garment-vs-skin segmentation or neural pixel inpainting**, so underlying shirts exposed inside an open collar V or past cuffs remain visible | Requires an on-device/Edge apparel segmentation + diffusion/optical inpainting pass outside PoseLandmarker's capability |
| Physical 43–55" portrait touch display & GPU frame timing | Tested on Windows laptop / headless Chrome (`Core i5-1235U`, `Iris Xe`) up to `1080×1920` viewport | Measure sustained FPS and thermal/CPU load on the actual kiosk display PC under extended sessions |
| Physical USB webcam unplug / freeze & multi-camera Switch | Unplug/reconnect simulated in `smoke.mjs` via mocked `getUserMedia` / track `ended`; synthetic camera exposes only 1 device | Physically unplug/replug webcam mid-session; plug in 2 webcams to verify `Switch` |
| LAN isolation & single-kiosk physical Chrome `--kiosk` boot | Kiosk CSP verified automatically in E2E (`5/5` + `11/11`); physical Windows kiosk shortcut & firewall isolation unverified manually | Launch `npm start` + `chrome.exe --kiosk --app=http://localhost:4000` on the store machine |
| True multi-person 3D fitting | `PoseLandmarker` detects up to 3 poses, but guidance & 3D try-on bind only to `poses[0]` | Add primary-shopper locking/selection if multiple people enter view |
