# Architecture

```
┌──────────────────────── Kiosk browser (Chrome / Edge, 100% on-device) ────────────────────────┐
│  React 19 UI                                                                                   │
│   useCamera ──► MediaStream (1280×720@30, getUserMedia)                                        │
│        │                                                                                       │
│        ├──► useBodyGuidance ──► tasksPoseDetector.js (@mediapipe/tasks-vision PoseLandmarker)  │
│        │                          ├─► body guidance & presence timer (6 fps idle / 15 fps 3D)  │
│        │                          └─► trackingRef (landmarks, worldLandmarks, segmentation)    │
│        │                                       │                                               │
│        └──► useTryOn ──► ThreeMirrorCanvas ◄───┘                                               │
│                            │  (lazy-loaded Three.js WebGL2 engine)                             │
│                            ▼                                                                   │
│                   services/tryon3d/                                                            │
│                     ├─► garmentSpec.js        (product → silhouette, fabric, collar, cuffs)    │
│                     ├─► gltfGarmentLoader.js  (GLTFLoader, SkeletonUtils, per-vertex Verlet)   │
│                     ├─► poseRetargeter.js     (shoulder-locked skeletal pose retargeting)      │
│                     ├─► clothSolver.js        (12×5 Verlet lattice + bilinear field deformation│
│                     ├─► bodyOccluder.js       (capped internal cavity depth-occluder shell)    │
│                     └─► tryOnEngine.js        (perspective cam, directional lighting, mask)   │
│                                                                                                │
│   MirrorStage: mirrored camera <video> + aligned transparent 3D WebGL <canvas>                 │
└────────│───────────────────────────────────────────────────────────────────────────────────────┘
         │ Local HTTP only (/api, /media — zero external cloud APIs)
┌────────▼──────────── Express 5 backend ──────────┐
│ /api/health, /api/config                         │
│ /api/categories, /api/products, /api/products/:id│
│ JSON catalogue repository (swappable)            │
│ Strict kiosk CSP (`connect-src 'self' blob:`)    │
└──────────────────────────────────────────────────┘
```

## Request & frame flow for a 3D try-on

1. Customer taps the idle screen → `App` switches from idle to active session and starts `useCamera` (`getUserMedia` at `1280×720`, ideal `30 fps`, mirrored).
2. `useBodyGuidance` lazy-loads `@mediapipe/tasks-vision` `PoseLandmarker` (`/mediapipe/wasm/` + vendored `/models/pose_landmarker_lite.task` with SHA-256 verification) using the `GPU` delegate (safe `CPU` fallback). `blockExternalTelemetry()` in `kioskGuards.js` short-circuits MediaPipe's hardcoded `odml.pa.googleapis.com` telemetry fetch locally so nothing leaves the device.
3. Without a garment selected, detection runs at ~6 fps (`includeMask: false`) and drives `poseGuidance.js` + presence-based idle timeout (`useIdleTimer`).
4. Customer taps a garment → `selectProduct(product)` calls `useTryOn.tryOn(product)` and mounts `ThreeMirrorCanvas`, which lazy-loads `services/tryon3d/tryOnEngine.js` (and `three`). Detection steps up to ~15 fps with `includeMask: true` and passes data via `trackingRef` without triggering React re-renders per frame.
5. Each `requestAnimationFrame` reads `trackingRef.current`, converts 2D+3D landmarks (with upper-body close-up shoulder fallback, forearm depth clamping, and segmentation silhouette width estimation) into smoothed scene coordinates + continuous yaw (`front` / `left` / `right` / `back`) via `services/pose/bodyRig.js`, updates directional light color/angle from the camera video in `ThreeMirrorCanvas.jsx`, steps the local Verlet `clothSolver`, retargets the `SkinnedMesh` skeleton via `poseRetargeter.js`, and renders the garment with `bodyOccluder.js` + `segmentation-depth-mask` in `tryOnEngine.js`.
6. **Reset Try-On** or **End Session** tears down the garment/canvas (`engine.dispose()`), stops camera tracks on End/idle timeout, and returns to idle cleanly.

## Modules

| Layer | Path | Responsibility |
|---|---|---|
| Config | `backend/src/config/env.js` | Validated env (zod); fails fast on bad values |
| Data | `backend/src/repositories/` | Catalogue schema + JSON repository |
| HTTP | `backend/src/routes`, `controllers`, `middleware` | Validation, Helmet/CSP, CORS, error mapping |
| Camera | `frontend/src/hooks/useCamera.js`, `useFrameWatchdog.js` | Permission, device switch, unplug recovery, freeze watchdog with startup grace window |
| Pose & Rig | `frontend/src/services/pose/tasksPoseDetector.js`, `bodyRig.js`, `poseGuidance.js`, `hooks/useBodyGuidance.js` | Local `PoseLandmarker` (`numPoses: 3`, segmentation masks), upper-body close-up support, segmentation width estimation, yaw & 3D joint mapping |
| 3D Garments | `frontend/src/services/tryon3d/garmentSpec.js`, `gltfGarmentLoader.js`, `poseRetargeter.js`, `clothSolver.js`, `bodyOccluder.js`, `tryOnEngine.js` | Binary `.glb` `SkinnedMesh` asset pipeline (`GLTFLoader`), PBR cotton/denim/leather shading, local Verlet vertex & hem cloth physics, bone retargeting, capped internal body depth occlusion, directional + IBL lighting |
| Mirror UI | `frontend/src/components/mirror/MirrorStage.jsx`, `ThreeMirrorCanvas.jsx`, `VideoSurface.jsx` | Contain/cover layout math (`fitRect.js`), aligned transparent WebGL `<canvas>`, blurred fill |
| Guards | `frontend/src/utils/kioskGuards.js` | Context menu / zoom blocking + local telemetry short-circuit |
| Try-On state | `frontend/src/hooks/useTryOn.js` | Active product, loading/active/unavailable/error states, orientation label |
| Staff tools | `backend/scripts/` | Photo validation/export (`sharp`), catalogue image & `.glb` model import/audit/generation tools (`images:*`, `models:*`) |

## Design & hardware notes

- **Why rigged GLTF/GLB SkinnedMesh + lightweight Verlet cloth lattice:** Target kiosk hardware profiling (`12th Gen Intel Core i5-1235U`, `Intel Iris Xe` GPU, `15.7 GB` RAM) shares one GPU between MediaPipe `PoseLandmarker` and WebGL2 rendering. Loading self-contained binary `.glb` `SkinnedMesh` garments (`<= 9k` triangles each) with pre-baked 256×256 PNG PBR textures (`baseColor`, tangent-space `normal`, `metallicRoughness`, seam/collar `ao`) plus a lightweight 12×5 Verlet cloth solver (`clothSolver.sampleField()` driving waist/hem vertices + `Hem*` bones) runs smoothly without stalling camera tracking.
- **Asset workflow:** Starter continuous-manifold `.glb` assets (`backend/scripts/generate-base-glbs.mjs`) exercise the full glTF skeleton/PBR pipeline with fabric swatches sampled from `-ref.jpg` product photos. Store production Clo3D / Blender `.glb` exports drop directly into `backend/public/models/<product-id>.glb` via `npm run models:import --prefix backend -- <file.glb> <id> --update-catalogue` (documented in [3D_ASSET_WORKFLOW.md](3D_ASSET_WORKFLOW.md)).
- **Honest scope & physical limits:** `PoseLandmarker` supplies 33 joints and person-vs-background segmentation, not per-pixel clothing segmentation or neural generative inpainting. The 3D shirt physically covers shoulders/chest/arms and adapts width via the segmentation mask, while original clothing pixels still inside open neck V openings or beyond cuffs are not pixel-inpainted away. Full Clo3D high-poly scan fidelity requires importing studio `.glb` assets (`models:import`).
- **Strict offline CSP:** Kiosk mode (`SERVE_FRONTEND=true`) serves everything under `connect-src 'self' blob:`, `script-src 'self' 'wasm-unsafe-eval'`, `worker-src 'self' blob:`, and `img-src 'self' data: blob:` with zero external hosts.

## Adding products

Edit `backend/src/data/catalogue.json` (validated by `productSchema.js` at startup):

```json
{
  "id": "linen-kurta-sage",
  "name": "Linen Kurta",
  "category": "traditional-wear",
  "price": { "amount": 2799, "currency": "INR" },
  "description": "Breathable linen in sage green.",
  "colors": ["Sage"],
  "sizes": ["S", "M", "L"],
  "image": "/media/products/linen-kurta-sage.webp",
  "tryOn": {
    "prompt": "Knee-length sage green linen kurta, mandarin collar, wooden buttons, long sleeves, relaxed straight fit",
    "referenceImage": "/media/products/linen-kurta-sage-ref.jpg",
    "model3d": "/media/models/linen-kurta-sage.glb"
  },
  "tags": ["linen"]
}
```

Use `npm run images:import --prefix backend -- <photo> <id> --update-catalogue` for catalogue photos and `npm run models:import --prefix backend -- <model.glb> <id> --update-catalogue` (or `npm run models:generate --prefix backend`) for the rigged `.glb` asset. `garmentSpec.js` derives fallback runtime hints (sleeve length, rolled cuffs, collar style, fabric sheen) from `category`, `colors`, `tags`, `name`, `description`, and `tryOn`.
