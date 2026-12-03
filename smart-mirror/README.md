# Smart Mirror: Local 3D Virtual Try-On Kiosk

A retail smart-mirror web app for a large portrait touch screen (43–55"). Everything runs **100% locally on the kiosk device** — zero cloud try-on APIs, zero per-minute API billing, zero external uploads:

- sees the customer live, mirrored (`1280×720`)
- runs on-device **MediaPipe Tasks Vision** (`PoseLandmarker`) for body-positioning guidance, presence-aware idle timeout, 3D pose landmarks, and segmentation masks
- renders articulated **Three.js / WebGL 3D garments** aligned to the customer's body for tops, jackets, hoodies, traditional wear, jeans, trousers, and joggers

![Portrait mirror](docs/screenshots/portrait-mirror.png)

---

## Contents

1. [Features](#1-features)
2. [Technology stack](#2-technology-stack)
3. [Windows installation (step by step)](#3-windows-installation-step-by-step)
4. [Commands](#4-commands)
5. [Environment variables](#5-environment-variables)
6. [Testing](#6-testing)
7. [Project structure](#7-project-structure)
8. [How it works](#8-how-it-works)
9. [Adding products and photos](#9-adding-products-and-photos)
10. [Security and privacy](#10-security-and-privacy)
11. [Status and known limitations](#11-status-and-known-limitations)

See also **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**, **[docs/API.md](docs/API.md)**, and **[docs/TESTING.md](docs/TESTING.md)**.

---

## 1. Features

| Area | What it does |
|---|---|
| Session flow | Idle screen with camera **off** → tap to start → live mirror → End Session or presence-aware inactivity timeout returns to idle and releases the camera |
| Live camera | `getUserMedia` at `1280×720` / `30 fps`, mirrored. Handles permission denied, no camera, camera busy, unplugged camera, automatic hot-replug recovery, restart, and freeze watchdog |
| Portrait framing | Shows the whole camera frame (`object-fit: contain`) over a blurred fill so legs/arms are not cropped (`VITE_MIRROR_FIT=cover` available if desired). Keeps body guidance and 3D canvas strictly aligned to the visible picture |
| Body detection & rig | `@mediapipe/tasks-vision` `PoseLandmarker` (`pose_landmarker_lite.task`, Apache-2.0) runs locally in WebAssembly (`GPU` delegate with automatic `CPU` fallback), supporting `numPoses: 3`, segmentation masks, 3D `worldLandmarks`, and distance-invariant body yaw (`front` / `left` / `right` / `back`) |
| Local 3D try-on engine | Lazy-loaded Three.js/WebGL glTF/GLB engine (`services/tryon3d/`) loading rigged `SkinnedMesh` garments (`/media/models/<id>.glb`), 1-button-open & tailored collars, 3/4 rolled cuffs, swatch-baked PBR cotton/denim/leather/fleece textures, capped internal forearm/torso depth occlusion (`bodyOccluder.js`), real-time camera directional light matching, and local Verlet vertex + bone cloth physics |
| Catalogue | 23 products across 7 categories (T-Shirts, Shirts, Jeans, Trousers, Jackets, Hoodies, Traditional Wear), category filter, accent-insensitive search, product detail, sizes, colours, INR pricing |
| Kiosk hardening | Touch-sized controls, no text selection, no context menu, no pinch/ctrl zoom, strict single-process production CSP (`connect-src 'self' blob:`), and local interception of MediaPipe's hardcoded telemetry logger (`odml.pa.googleapis.com`) |
| Staff tools | `images:import`, `images:check`, `models:import`, `models:check`, and `models:generate` CLI tools for studio product photos & custom Blender/Clo3D `.glb` assets |

---

## 2. Technology stack

| Layer | Technology |
|---|---|
| Frontend | React 19, Vite 8, Tailwind CSS 4 (`@tailwindcss/vite`), Lucide icons, Manrope + Instrument Serif (self-hosted via Fontsource) |
| 3D Rendering | `three` (`^0.187.0`), WebGL2/WebGL transparent canvas (`ThreeMirrorCanvas.jsx`) |
| Body tracking | `@mediapipe/tasks-vision` (`^1.2.3`) `PoseLandmarker` (vendored WASM + `pose_landmarker_lite.task`) |
| Backend | Node.js, Express 5, zod (validation), Helmet (security headers/CSP), cors, dotenv |
| Data | Local JSON catalogue behind a swappable repository interface |
| Tests | Node test runner + supertest (backend), Vitest + Testing Library + jsdom (frontend), Playwright + Chrome/Chromium (E2E) |

Node.js **22.22.2+** or **24.15.0+** is required (verified on Windows with Node.js `v26.14.0` and npm `11.21.3`).

---

## 3. Windows installation (step by step)

Works on Windows 10 and 11 (Command Prompt or PowerShell).

### 3.1 Install prerequisites

1. **Node.js 22 LTS or 24+.** Download from <https://nodejs.org> and keep "Add to PATH" enabled.
2. **Google Chrome** or **Microsoft Edge**, current version (with hardware WebGL enabled).
3. A **webcam** (USB or built-in).

Check in a terminal:

```bat
node -v
npm -v
```

### 3.2 Install dependencies

From the project root (`smart-mirror/`):

```bat
npm run setup
```

### 3.3 Configure environment (optional)

```bat
copy backend\.env.example backend\.env
```

No API keys are required. Optional frontend settings live in `frontend\.env` (`copy frontend\.env.example frontend\.env`).

### 3.4 Run in development

```bat
npm run dev
```

- API → <http://localhost:4000>
- Mirror UI → **<http://localhost:5173>** (open in Chrome or Edge)

### 3.5 Run in production / kiosk mode (single server)

```bat
npm start
```

Builds `frontend\dist` and serves everything from **<http://localhost:4000>** under a strict offline CSP:

```bat
"C:\Program Files\Google\Chrome\Application\chrome.exe" --kiosk --app=http://localhost:4000
```

- Always open `http://localhost:4000` (not a LAN IP over plain HTTP) so browser `getUserMedia` permissions work cleanly.

---

## 4. Commands

Run from `smart-mirror/`:

| Command | What it does |
|---|---|
| `npm run setup` | Install root, backend, and frontend dependencies |
| `npm run dev` | Run backend (4000) + frontend dev server (5173) |
| `npm start` | Build frontend and start single kiosk server on 4000 |
| `npm run build` | Build frontend only (`frontend\dist`) |
| `npm test` | Run backend + frontend automated test suites |
| `npm run e2e:setup` | Install Playwright/browser runner |
| `npm run e2e` | Run all 4 browser E2E suites (`smoke`, `layout`, `pose`, `tryon-3d`) |

Staff catalogue tools:

| Command | What it does |
|---|---|
| `npm run images:import --prefix backend -- <photo> <product-id> --update-catalogue` | Validate photo, write `.webp` + `-ref.jpg`, update catalogue |
| `npm run images:check --prefix backend` | Audit all catalogue images |
| `npm run models:import --prefix backend -- <model.glb> <product-id> --update-catalogue` | Validate and import a custom rigged `.glb` garment asset |
| `npm run models:check --prefix backend` | Audit all 23 catalogue `.glb` models, bones, and embedded PBR maps |
| `npm run models:generate --prefix backend -- --force` | Regenerate continuous-manifold starter `.glb` garments |
| `npm run generate:art --prefix backend` | Regenerate SVG fallback art |

---

## 5. Environment variables

See [`.env.example`](.env.example). Real runtime config uses **`backend\.env`** and optional **`frontend\.env`**.

### 5.1 `backend\.env`

| Variable | Default | Purpose |
|---|---|---|
| `NODE_ENV` | `development` | `development` / `production` / `test` |
| `HOST` | `127.0.0.1` | Bind address (`127.0.0.1` keeps the mirror local; set `0.0.0.0` only for deliberate LAN setup) |
| `PORT` | `4000` | API port |
| `STORE_NAME` | `Smart Mirror` | Displayed on idle screen and top bar |
| `ALLOWED_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Allowed browser origins; `--kiosk` adds its own origin automatically |
| `SERVE_FRONTEND` | `false` | Serve `frontend\dist` from Express (`true` in `npm start` / `--kiosk`) |

### 5.2 `frontend\.env`

| Variable | Default | Purpose |
|---|---|---|
| `VITE_IDLE_TIMEOUT_MS` | `120000` | Inactive session timeout when body detection is off/unavailable |
| `VITE_ABSENT_TIMEOUT_MS` | `20000` | Absent timeout when body detection sees no person |
| `VITE_IDLE_WARNING_MS` | `20000` | "Still there?" countdown length |
| `VITE_API_PROXY_TARGET` | `http://localhost:4000` | Dev proxy target |
| `VITE_MIRROR_FIT` | `contain` | `contain` (whole frame + blurred fill) or `cover` |
| `VITE_BODY_DETECTION` | `on` | Set `off` to disable local MediaPipe body detection |
| `VITE_API_BASE_URL` | *(unset)* | Optional explicit API origin |

---

## 6. Testing

```bat
npm test
npm run e2e
```

Runs backend tests (`node --test`), frontend tests (`vitest run`), and 4 browser E2E suites (`smoke.mjs`, `layout.mjs`, `pose.mjs`, `tryon-3d.mjs`) using spare ports (`4100` / `5174`) and cached photo fixtures in `e2e\.cache\`. See [`docs/TESTING.md`](docs/TESTING.md).

---

## 7. Project structure

```
smart-mirror/
├── package.json
├── .env.example
├── README.md
├── backend/
│   ├── src/
│   │   ├── server.js  app.js  config/env.js
│   │   ├── routes/  controllers/  middleware/  repositories/
│   │   └── data/catalogue.json
│   ├── public/products/      product images (.webp, -ref.jpg, .svg)
│   ├── public/models/        rigged 3D garment binaries (<product-id>.glb)
│   ├── scripts/              images:import, images:check, models:import, models:check, models:generate
│   └── test/                 API, image tool & 3D model validation tests
├── frontend/
│   ├── scripts/copy-mediapipe.mjs
│   ├── public/               vendored models/ + generated mediapipe/wasm/
│   └── src/
│       ├── App.jsx  main.jsx
│       ├── components/       mirror/ (ThreeMirrorCanvas, MirrorStage, VideoSurface), catalogue/, layout/, session/, ui/
│       ├── hooks/            useCamera, useFrameWatchdog, useTryOn, useBodyGuidance, useCatalogue, useIdleTimer
│       ├── services/pose/    tasksPoseDetector.js, bodyRig.js, poseGuidance.js
│       ├── services/tryon/   status.js
│       ├── services/tryon3d/ garmentSpec.js, gltfGarmentLoader.js, poseRetargeter.js, clothSolver.js, bodyOccluder.js, tryOnEngine.js
│       └── utils/            fitRect.js, kioskGuards.js, format.js
├── e2e/                      smoke.mjs, layout.mjs, pose.mjs, tryon-3d.mjs, run.mjs
└── docs/                     API.md, ARCHITECTURE.md, 3D_ASSET_WORKFLOW.md, TESTING.md, IMAGE_CREDITS.md, screenshots/
```

---

## 8. How it works

1. **Idle screen:** camera is off. Tapping anywhere starts the session and opens the local webcam stream (`1280×720`).
2. **Body tracking:** `PoseLandmarker` tracks 33 pose landmarks + segmentation locally and drives live positioning guidance plus presence detection.
3. **3D try-on selection:** tapping a product resolves its GLB specification via `garmentSpec.js`, loads its rigged `.glb` asset through `gltfGarmentLoader.js`, runs `clothSolver.js` Verlet vertex + hem physics and `poseRetargeter.js`, and renders it in WebGL over `MirrorStage` aligned to `videoRect` with camera directional lighting, capped cavity occlusion (`bodyOccluder.js`), and segmentation masks.
4. **Reset / End:** **Reset Try-On** unmounts the 3D canvas cleanly; **End Session** or idle timeout releases camera tracks and returns home.

---

## 9. Adding products, photos & 3D assets

1. Add the entry to `backend\src\data\catalogue.json` (see `docs\ARCHITECTURE.md`).
2. Run `npm run images:import --prefix backend -- <photo> <id> --update-catalogue` and `npm run images:check --prefix backend`.
3. Import an artist-sculpted `.glb` (`npm run models:import --prefix backend -- <model.glb> <id> --update-catalogue`) or generate a tailored starter asset (`npm run models:generate --prefix backend`), then verify `npm run models:check --prefix backend`.

---

## 10. Security and privacy

- **100% on-device execution:** zero cloud AI SDKs, zero video/image uploads, zero API keys, and local interception of MediaPipe's third-party ODML telemetry endpoint (`odml.pa.googleapis.com`).
- **CSP hardening:** `--kiosk` mode sets `connect-src 'self' blob:`, `script-src 'self' 'wasm-unsafe-eval'`, `worker-src 'self' blob:`, `frame-ancestors 'none'`.
- **Camera privacy:** camera is never active on the idle screen and tracks stop immediately on End Session or inactivity timeout.

---

## 11. Status and known limitations

| Item | Status |
|---|---|
| Core GLTF/GLB 3D try-on pipeline | **Implemented & verified automatically** (Three.js `GLTFLoader` + `SkinnedMesh` rendering across 23 products, MediaPipe `PoseLandmarker` + close-up upper-body tracking + segmentation occlusion, zero external requests) |
| Starter `.glb` assets vs Clo3D scans | **Starter generated meshes (`models:generate`):** continuous welded torso/sleeves/collars/rolled cuffs/buttons/pockets with real swatch PBR maps; retail studio Clo3D/Blender sculpted drapes remain an drop-in artist replacement via `models:import` ([docs/3D_ASSET_WORKFLOW.md](docs/3D_ASSET_WORKFLOW.md)) |
| Cloth simulation & collision | **Lightweight real-time Verlet (`12×5` lattice):** drives both waist/hem vertices (`sampleField()`) and skirt control bones with hip-capsule push-out; fine multi-layer high-res self-collision and aerodynamic wind aren't modeled in-browser |
| Original clothing erasure / inpainting | **Physical 3D wrap only (no neural inpainting):** the 3D garment expands to cover the body's shoulder/torso silhouette mask (`bodyRig.js`), and open cuff/neck cavities are depth-plugged; original garment pixels exposed inside open V-collars or beyond cuffs are not pixel-inpainted |
| 360° side / back tracking | **Heuristic:** orientation classifier (`front` / `left` / `right` / `back`) + full 3D back geometry works on synthetic/photo inputs, while extended multi-angle live turning on physical webcams still requires manual QA |
| Multi-person scenes | `PoseLandmarker` detects up to 3 poses, but `useBodyGuidance` / 3D fitting currently targets the primary person (`poses[0]`) |
| Physical hardware checks | Live USB webcam unplug/freeze, multi-camera `Switch`, physical 43–55" portrait touch display, and real-time FPS/CPU profiling on physical hardware remain unverified manually |
