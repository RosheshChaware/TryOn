import { describe, expect, test, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { createGltfGarmentLoader } from './gltfGarmentLoader.js';
import { buildGarmentSpec } from './garmentSpec.js';
import { extractBodyRig, RIG_LM } from '../pose/bodyRig.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const catalogue = JSON.parse(
  readFileSync(path.resolve(here, '../../../../backend/src/data/catalogue.json'), 'utf8'),
);

function sampleRig() {
  const pts = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.95 }));
  const set = (i, x, y) => {
    pts[i] = { x, y, z: 0, visibility: 0.95 };
  };
  set(RIG_LM.NOSE, 0.5, 0.2);
  set(RIG_LM.L_SHOULDER, 0.58, 0.32);
  set(RIG_LM.R_SHOULDER, 0.42, 0.32);
  set(RIG_LM.L_ELBOW, 0.62, 0.45);
  set(RIG_LM.R_ELBOW, 0.38, 0.45);
  set(RIG_LM.L_WRIST, 0.64, 0.56);
  set(RIG_LM.R_WRIST, 0.36, 0.56);
  set(RIG_LM.L_HIP, 0.55, 0.55);
  set(RIG_LM.R_HIP, 0.45, 0.55);
  set(RIG_LM.L_KNEE, 0.55, 0.72);
  set(RIG_LM.R_KNEE, 0.45, 0.72);
  set(RIG_LM.L_ANKLE, 0.55, 0.88);
  set(RIG_LM.R_ANKLE, 0.45, 0.88);
  return extractBodyRig(pts, null, { mirrored: true, viewport: { width: 800, height: 1000 } });
}

describe('gltfGarmentLoader', () => {
  test('parses real binary GLB SkinnedMesh garments, applies cloth/pose/occlusion, and disposes cleanly', async () => {
    const hadSelf = 'self' in globalThis;
    if (!hadSelf) globalThis.self = globalThis;
    const origCreateImageBitmap = globalThis.createImageBitmap;
    globalThis.createImageBitmap = vi.fn(async () => ({ width: 256, height: 256, close: () => {} }));

    try {
      const gltfLoader = new GLTFLoader();
      gltfLoader.loadAsync = async (url) => {
        const rel = url.replace(/^\/media\//, '');
        const filePath = path.resolve(here, '../../../../backend/public', rel);
        const buf = readFileSync(filePath);
        const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
        return gltfLoader.parseAsync(ab, '');
      };

      const loader = createGltfGarmentLoader({ gltfLoader });
      const rig = sampleRig();

      for (const product of catalogue.products) {
        const spec = buildGarmentSpec(product);
        const inst = await loader.instantiateGarment(spec, { mirrored: true });

        expect(inst.skinnedMeshes.length).toBeGreaterThanOrEqual(1);
        expect(inst.skinnedMeshes[0]).toBeInstanceOf(THREE.SkinnedMesh);
        expect(Object.keys(inst.bonesByName).length).toBeGreaterThanOrEqual(10);

        // Verify PBR material has normal map (no flat unshaded primitive look)
        const mats = Array.isArray(inst.skinnedMeshes[0].material)
          ? inst.skinnedMeshes[0].material
          : [inst.skinnedMeshes[0].material];
        expect(mats[0].normalMap).toBeTruthy();

        inst.update(null, 0.016);
        expect(inst.group.visible).toBe(false);

        inst.update(rig, 0.016);
        expect(inst.group.visible).toBe(true);

        // Verify per-vertex cloth solver actively displaces lower fabric geometry under motion
        const posAttr = inst.skinnedMeshes[0].geometry.getAttribute('position');
        const before = new Float32Array(posAttr.array);
        const movingRig = { ...rig, velocity: { x: 420, yaw: 0.7 } };
        for (let step = 0; step < 5; step += 1) inst.update(movingRig, 0.016);
        let maxVertexDelta = 0;
        for (let i = 0; i < posAttr.array.length; i += 1) {
          const diff = Math.abs(posAttr.array[i] - before[i]);
          if (diff > maxVertexDelta) maxVertexDelta = diff;
        }
        expect(maxVertexDelta).toBeGreaterThan(0.0002);

        const box = new THREE.Box3().setFromObject(inst.group);
        expect(box.max.x - box.min.x).toBeGreaterThan(20);
        expect(box.max.y - box.min.y).toBeGreaterThan(20);
        expect(box.max.z - box.min.z).toBeGreaterThan(20);

        expect(() => inst.dispose()).not.toThrow();
      }

      expect(() => loader.disposeAll()).not.toThrow();
    } finally {
      globalThis.createImageBitmap = origCreateImageBitmap;
      if (!hadSelf) delete globalThis.self;
    }
  });
});
