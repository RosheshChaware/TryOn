# 3D Garment Asset Workflow (GLB / glTF 2.0)

Smart Mirror loads real rigged 3D garments (`SkinnedMesh`) locally using Three.js `GLTFLoader` from `backend/public/models/<product-id>.glb` (served at `/media/models/<product-id>.glb`).

## Starter Assets vs Production Artist Assets

- **Starter assets (`models:generate`):** Because Blender, Marvelous Designer, and Clo3D are not bundled in the repository, `backend/scripts/generate-base-glbs.mjs` builds tailored continuous-manifold `SkinnedMesh` starter `.glb` files (welded torso-armhole-sleeve topology, spread/polo/mandarin/hood collars, shirttail hems, sculpted buttons, pentagonal pockets, and embedded PNG albedo/normal/roughness/AO maps + `KHR_materials_sheen`). These exercise the real glTF/GLB + skinning + cloth pipeline end-to-end.
- **Replacing with studio-sculpted apparel assets:** Retail production photography/looks (like studio Marvelous Designer / Clo3D drapes) can replace any garment `.glb` at any time without touching frontend rendering code by following the rig & import workflow below.

---

## 1. Exporting a Custom Garment `.glb` (Blender / Marvelous Designer / Clo3D)

### Coordinate System & Scale
- **Format:** Self-contained binary glTF 2.0 (`.glb`), max `15 MB` per garment (`<= 40,000` triangles recommended for Intel Iris Xe / mirror GPU frame times).
- **Axes & Units:** Y-up, `+Z` facing the camera (front of shirt), `1.0 unit = 1.0 meter`.
- **Canonical Rest Pose:**
  - Torso origin `(0, 0, 0)` at mid-torso (`Hips` at `y = -0.24`, `Chest` at `y = +0.16`, `Neck` base at `y = +0.29`).
  - Tops rigged in natural **~42° A-pose** (arms angling smoothly downward and outward).
  - Bottoms centered cleanly with `Hips` at `(0, +0.26, 0)` and straight tapered legs down to `AnkleL/R` at `(±0.105, -0.56, 0)`.

### Required Skeleton Bone Names (`Skin` joints)

**Tops (`slot: "top"`):**
- Core torso chain: `Root` → `Hips` → `Spine` → `Chest` → `Neck`
- Left arm chain (`+X` anatomical left before mirroring): `Chest` → `ShoulderL` → `ElbowL` → `WristL`
- Right arm chain (`-X` anatomical right): `Chest` → `ShoulderR` → `ElbowR` → `WristR`
- Optional Verlet cloth skirt control bones (children of `Hips`): `HemFront`, `HemBack`, `HemLeft`, `HemRight`

**Bottoms (`slot: "bottom"`):**
- Core chain: `Root` → `Hips`
- Left leg chain (`+X`): `Hips` → `HipL` → `KneeL` → `AnkleL` (`HemLeft` child optional)
- Right leg chain (`-X`): `Hips` → `HipR` → `KneeR` → `AnkleR` (`HemRight` child optional)

### Materials & Surface Detail
- Bake garment weave, topstitching seams, collar folds, pocket creases, and armhole wrinkles into **PBR maps** embedded inside the `.glb`:
  - `baseColorTexture` (sRGB PNG/WebP)
  - `normalTexture` (OpenGL tangent-space PNG)
  - `metallicRoughnessTexture` (linear PNG; cotton roughness `~0.78–0.92`)
  - `occlusionTexture` (optional baked seam AO)
  - `KHR_materials_sheen` extension recommended for cotton/wool/knit matte edge response.
- Separate hard trim/buttons into a material named `garment-hardware` so runtime material tuning preserves hardware specularity without applying cloth sheen.
- Ensure `mesh` triangles have outward-facing winding; in mirror preview mode (`mirrored: true`), `gltfGarmentLoader.js` automatically mirrors X vertex positions, X normals, triangle winding, and bone inverses cleanly.

---

## 2. Importing & Validating in Smart Mirror

From `smart-mirror/`:

1. Import the `.glb` and register it on an existing product in `backend/src/data/catalogue.json`:
   ```bat
   npm run models:import --prefix backend -- C:\path\to\tailored-shirt.glb cotton-shirt-white --update-catalogue
   ```
   This validates the GLB binary header, mesh count, triangle count, skeleton bone hierarchy, normal maps, and size limit, copies it to `backend/public/models/<product-id>.glb`, and updates `tryOn.model3d`.

2. Audit all catalogue `.glb` assets and images:
   ```bat
   npm run models:check --prefix backend
   npm run images:check --prefix backend
   ```

3. Run automated backend, frontend, and real-Chrome E2E tests:
   ```bat
   npm test
   npm run e2e
   ```

*(If rebuilding starter generated templates after changing garment styling specs: `npm run models:generate --prefix backend -- --force`.)*
