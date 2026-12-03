/**
 * GLTF/GLB garment loader, mirror-handness geometry preprocessor, PBR material
 * adapter, and session-scoped texture/asset cache.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinnedScene } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { createPoseRetargeter } from './poseRetargeter.js';
import { createClothSolver } from './clothSolver.js';
import { attachBodyOccluder } from './bodyOccluder.js';

function mirrorSkinnedCloneX(root) {
  const flippedGeos = new Set();
  const skeletons = new Set();

  root.traverse((obj) => {
    if (obj.isBone) {
      obj.position.x = -obj.position.x;
    }
    if (obj.isSkinnedMesh && obj.skeleton) {
      skeletons.add(obj.skeleton);
    }
    if ((obj.isMesh || obj.isSkinnedMesh) && obj.geometry && !flippedGeos.has(obj.geometry)) {
      const geo = obj.geometry.clone();
      const pos = geo.getAttribute('position');
      const norm = geo.getAttribute('normal');
      if (pos) {
        for (let i = 0; i < pos.count; i += 1) {
          pos.setX(i, -pos.getX(i));
        }
        pos.needsUpdate = true;
      }
      if (norm) {
        for (let i = 0; i < norm.count; i += 1) {
          norm.setX(i, -norm.getX(i));
        }
        norm.needsUpdate = true;
      }
      if (geo.index) {
        const idx = geo.index;
        for (let t = 0; t + 2 < idx.count; t += 3) {
          const b = idx.getX(t + 1);
          const c = idx.getX(t + 2);
          idx.setX(t + 1, c);
          idx.setX(t + 2, b);
        }
        idx.needsUpdate = true;
      }
      obj.geometry = geo;
      flippedGeos.add(geo);
    }
  });

  root.updateMatrixWorld(true);
  for (const skel of skeletons) {
    skel.calculateInverses();
  }
}

function tuneMaterialsForCloth(root, spec) {
  const clonedMaterials = [];
  const baseColor = new THREE.Color(spec?.primaryColor || 0xdcdad6);
  const lum = 0.2126 * baseColor.r + 0.7152 * baseColor.g + 0.0722 * baseColor.b;
  const isLight = lum > 0.65;
  const baseSheenTint = baseColor.clone().lerp(new THREE.Color(0xffffff), 0.22);

  root.traverse((obj) => {
    if (!obj.isMesh && !obj.isSkinnedMesh) return;
    obj.frustumCulled = false;
    obj.renderOrder = 1;

    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    const nextMats = mats.map((m) => {
      if (!m) return m;
      const cloned = m.clone();
      if (cloned.name !== 'garment-hardware') {
        if ('envMapIntensity' in cloned) cloned.envMapIntensity = isLight ? 0.22 : 0.24;
        if ('normalScale' in cloned && cloned.normalScale) {
          const ns = isLight ? 1.25 : 1.05;
          cloned.normalScale.set(ns, ns);
        }
        if (isLight && cloned.color) {
          cloned.color.setHex(0xf4f6fa);
        }
        if (spec?.fabric !== 'leather' && 'sheen' in cloned) {
          cloned.sheen = spec?.fabric === 'silk' ? 0.24 : isLight ? 0.08 : 0.12;
          cloned.sheenRoughness = spec?.fabric === 'silk' ? 0.58 : 0.88;
          cloned.sheenColor = baseSheenTint.clone();
        }
      }
      cloned.needsUpdate = true;
      clonedMaterials.push(cloned);
      return cloned;
    });
    obj.material = Array.isArray(obj.material) ? nextMats : nextMats[0];
  });
  return clonedMaterials;
}

const ARM_BONE_NAMES = new Set(['ShoulderL', 'ElbowL', 'WristL', 'ShoulderR', 'ElbowR', 'WristR']);

function buildClothDeformTargets(skinnedMeshes, slot) {
  const targets = [];
  for (const mesh of skinnedMeshes) {
    const geo = mesh.geometry;
    const posAttr = geo?.getAttribute?.('position');
    if (!posAttr) continue;

    const restPos = new Float32Array(posAttr.array);
    const armIndices = new Set();
    if (slot === 'top' && mesh.skeleton?.bones) {
      mesh.skeleton.bones.forEach((b, idx) => {
        if (ARM_BONE_NAMES.has(b.name)) armIndices.add(idx);
      });
    }
    const skinIdxAttr = geo.getAttribute('skinIndex');
    const skinWtAttr = geo.getAttribute('skinWeight');

    const eligIdx = [];
    const eligTheta = [];
    const eligRowFrac = [];
    const eligAmp = [];

    for (let i = 0; i < posAttr.count; i += 1) {
      const rx = restPos[i * 3];
      const ry = restPos[i * 3 + 1];
      const rz = restPos[i * 3 + 2];

      if (slot === 'top') {
        let armW = 0;
        if (skinIdxAttr && skinWtAttr && armIndices.size > 0) {
          for (let k = 0; k < 4; k += 1) {
            if (armIndices.has(skinIdxAttr.array[i * 4 + k])) armW += skinWtAttr.array[i * 4 + k];
          }
        }
        if (armW > 0.28) {
          // Gentle forearm cuff/underarm drape response when sleeves swing
          if (ry >= 0.08) continue;
          const rowFrac = Math.max(0, Math.min(1, (0.08 - ry) / 0.36));
          eligIdx.push(i);
          eligTheta.push(Math.atan2(rz, rx));
          eligRowFrac.push(rowFrac);
          eligAmp.push(0.24 * Math.sin(rowFrac * Math.PI * 0.7));
          continue;
        }
        if (ry >= 0.16) continue;
        const rowFrac = Math.max(0, Math.min(1, (0.16 - ry) / 0.45));
        const amp = Math.sin(rowFrac * Math.PI * 0.76) * 0.85;
        eligIdx.push(i);
        eligTheta.push(Math.atan2(rz, rx));
        eligRowFrac.push(rowFrac);
        eligAmp.push(amp);
      } else if (ry < -0.18) {
        const rowFrac = Math.max(0, Math.min(1, (-0.18 - ry) / 0.53));
        const amp = Math.sin(rowFrac * Math.PI * 0.85) * 0.35;
        eligIdx.push(i);
        eligTheta.push(Math.atan2(rz, rx));
        eligRowFrac.push(rowFrac);
        eligAmp.push(amp);
      }
    }

    if (eligIdx.length > 0) {
      targets.push({
        posAttr,
        restPos,
        indices: new Uint32Array(eligIdx),
        thetas: new Float32Array(eligTheta),
        rowFracs: new Float32Array(eligRowFrac),
        amps: new Float32Array(eligAmp),
      });
    }
  }
  return targets;
}

function collectBonesAndMeshes(root) {
  const bonesByName = {};
  const skinnedMeshes = [];
  root.traverse((obj) => {
    if (obj.isBone && obj.name) bonesByName[obj.name] = obj;
    if (obj.isSkinnedMesh) skinnedMeshes.push(obj);
  });
  return { bonesByName, skinnedMeshes };
}

export function createGltfGarmentLoader({ gltfLoader = new GLTFLoader() } = {}) {
  const templateCache = new Map();
  const cachedTextures = new Set();

  const loadTemplate = (url) => {
    if (!templateCache.has(url)) {
      const pending = gltfLoader.loadAsync(url).then((gltf) => {
        gltf.scene.traverse((obj) => {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const mat of mats) {
            if (!mat) continue;
            for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) {
              if (mat[key]?.isTexture) cachedTextures.add(mat[key]);
            }
          }
        });
        return gltf;
      });
      templateCache.set(url, pending);
    }
    return templateCache.get(url);
  };

  return {
    /**
     * Load, clone, rig, and attach local cloth simulation & body occluder for `spec`.
     */
    async instantiateGarment(spec, { mirrored = true } = {}) {
      const gltf = await loadTemplate(spec.modelUrl);
      const instanceRoot = cloneSkinnedScene(gltf.scene);
      instanceRoot.name = `garment-gltf-${spec.id}`;
      instanceRoot.visible = false;

      if (mirrored) {
        mirrorSkinnedCloneX(instanceRoot);
      }

      const clonedMaterials = tuneMaterialsForCloth(instanceRoot, spec);
      const { bonesByName, skinnedMeshes } = collectBonesAndMeshes(instanceRoot);
      const primaryMesh = skinnedMeshes[0] ?? null;

      // Clone unmirrored geometries too if not already cloned during mirror pass, so disposal is always isolated
      const ownedGeometries = new Set();
      instanceRoot.traverse((obj) => {
        if ((obj.isMesh || obj.isSkinnedMesh) && obj.geometry) {
          if (!mirrored) obj.geometry = obj.geometry.clone();
          ownedGeometries.add(obj.geometry);
        }
      });

      const retargeter = createPoseRetargeter(instanceRoot, bonesByName, { slot: spec.slot });
      const clothSolver = createClothSolver({ fabric: spec.fabric });
      const clothTargets = buildClothDeformTargets(skinnedMeshes, spec.slot);
      const tmpField = { dx: 0, dy: 0, dz: 0 };
      const occluder = primaryMesh ? attachBodyOccluder(instanceRoot, primaryMesh) : null;

      return {
        group: instanceRoot,
        spec,
        skinnedMeshes,
        bonesByName,
        update(rig, dt = 0.016) {
          if (!rig) {
            retargeter.update(null, null);
            return;
          }
          const torsoH = Math.max(40, rig.torso?.height ?? 200);
          const scaleFactor = Math.max(0.1, torsoH / 0.44);
          const hipRx = Math.max(0.13, ((rig.torso?.hipWidth ?? 120) / scaleFactor) * 0.44);
          const liftFor = (shoulder, elbow) =>
            shoulder && elbow ? Math.max(0, Math.min(1, (elbow.y - shoulder.y) / torsoH + 0.32)) : 0;
          const clothOffsets = clothSolver.step({
            dt,
            velocity: rig.velocity ?? null,
            hipRx,
            hipRz: hipRx * 0.56,
            armLift: {
              left: liftFor(rig.joints?.leftShoulder, rig.joints?.leftElbow),
              right: liftFor(rig.joints?.rightShoulder, rig.joints?.rightElbow),
            },
          });
          for (let t = 0; t < clothTargets.length; t += 1) {
            const { posAttr, restPos, indices, thetas, rowFracs, amps } = clothTargets[t];
            const arr = posAttr.array;
            for (let k = 0; k < indices.length; k += 1) {
              clothSolver.sampleField(thetas[k], rowFracs[k], tmpField);
              const b = indices[k] * 3;
              const amp = amps[k];
              arr[b] = restPos[b] + tmpField.dx * amp;
              arr[b + 1] = restPos[b + 1] + tmpField.dy * amp * 0.6;
              // Prevent inward drape waves from piercing the internal body cavity occluder
              arr[b + 2] = restPos[b + 2] + Math.max(-0.012, tmpField.dz * amp);
            }
            posAttr.needsUpdate = true;
          }
          retargeter.update(rig, clothOffsets);
        },
        dispose() {
          occluder?.dispose();
          for (const g of ownedGeometries) g.dispose();
          for (const m of clonedMaterials) m.dispose();
        },
      };
    },

    disposeAll() {
      templateCache.forEach((promise) => {
        promise
          .then((gltf) => {
            gltf.scene.traverse((obj) => {
              if (obj.geometry) obj.geometry.dispose();
              const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
              for (const m of mats) m?.dispose?.();
            });
          })
          .catch(() => {});
      });
      templateCache.clear();
      for (const tex of cachedTextures) tex.dispose();
      cachedTextures.clear();
    },
  };
}
