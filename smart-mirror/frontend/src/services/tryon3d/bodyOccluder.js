/**
 * Creates a continuous skinned internal body-cavity depth occluder (`colorWrite: false,
 * depthWrite: true`) inset strictly along surface inward normals so chest, back,
 * collar, sleeves, and legs stay occluded smoothly without poking through fabric.
 */
import * as THREE from 'three';

function findBoundaryLoops(indexAttr) {
  if (!indexAttr) return [];
  const arr = indexAttr.array;
  const undirectedCounts = new Map();
  const halfEdges = [];

  for (let i = 0; i + 2 < arr.length; i += 3) {
    const tri = [arr[i], arr[i + 1], arr[i + 2]];
    for (let k = 0; k < 3; k += 1) {
      const a = tri[k];
      const b = tri[(k + 1) % 3];
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      undirectedCounts.set(key, (undirectedCounts.get(key) ?? 0) + 1);
      halfEdges.push([a, b, key]);
    }
  }

  const nextMap = new Map();
  for (const [a, b, key] of halfEdges) {
    if (undirectedCounts.get(key) === 1 && !nextMap.has(a)) {
      nextMap.set(a, b);
    }
  }

  const visited = new Set();
  const loops = [];
  for (const start of nextMap.keys()) {
    if (visited.has(start)) continue;
    const loop = [];
    let cur = start;
    while (cur !== undefined && !visited.has(cur)) {
      visited.add(cur);
      loop.push(cur);
      cur = nextMap.get(cur);
    }
    if (cur === start && loop.length >= 6 && loop.length <= 48) {
      loops.push(loop);
    }
  }
  return loops;
}

function buildInsetBodyGeometry(skinnedMesh) {
  const srcGeo = skinnedMesh.geometry;
  const posAttr = srcGeo.getAttribute('position');
  const normAttr = srcGeo.getAttribute('normal');
  const uvAttr = srcGeo.getAttribute('uv');
  const skinIdxAttr = srcGeo.getAttribute('skinIndex');
  const skinWgtAttr = srcGeo.getAttribute('skinWeight');
  if (!posAttr || !normAttr || !skinIdxAttr || !skinWgtAttr) return null;

  const baseCount = posAttr.count;
  const posList = [];
  const idxList = Array.from(srcGeo.index ? srcGeo.index.array : []);
  const skinIdxList = Array.from(skinIdxAttr.array);
  const skinWgtList = Array.from(skinWgtAttr.array);

  for (let i = 0; i < baseCount; i += 1) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const nx = normAttr.getX(i);
    const ny = normAttr.getY(i);
    const nz = normAttr.getZ(i);
    const vCoord = uvAttr ? uvAttr.getY(i) : 0.5;

    // Inner-folded cuff/hem rims (v <= 0.06) have inward-pointing normals; keep them strictly recessed, never push out.
    const inset = vCoord <= 0.06 ? 0.0 : y > 0.24 ? 0.012 : y > 0.08 ? 0.026 : 0.034;

    posList.push(x - nx * inset, y - ny * inset * 0.45, z - nz * inset);
  }

  // Cap open sleeve cuffs & ankle loops inside the cavity occluder so hollow inner sleeve walls never show
  const boundaryLoops = findBoundaryLoops(srcGeo.index);
  for (const loop of boundaryLoops) {
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (const vi of loop) {
      cx += posList[vi * 3];
      cy += posList[vi * 3 + 1];
      cz += posList[vi * 3 + 2];
    }
    cx /= loop.length;
    cy /= loop.length;
    cz /= loop.length;

    let maxR = 0;
    for (const vi of loop) {
      const r = Math.hypot(posList[vi * 3] - cx, posList[vi * 3 + 1] - cy, posList[vi * 3 + 2] - cz);
      if (r > maxR) maxR = r;
    }

    // Target sleeve cuffs (|cx| > 0.16) and trouser ankles (cy < -0.42), leaving collar & torso hem open
    if (maxR < 0.115 && (Math.abs(cx) > 0.16 || cy < -0.42)) {
      const capIdx = posList.length / 3;
      // Offset cap slightly toward torso interior so cuff lip still shows depth
      posList.push(cx * 0.96, cy, cz);
      const refV = loop[0];
      for (let k = 0; k < 4; k += 1) {
        skinIdxList.push(skinIdxAttr.array[refV * 4 + k]);
        skinWgtList.push(skinWgtAttr.array[refV * 4 + k]);
      }
      for (let i = 0; i < loop.length; i += 1) {
        const a = loop[i];
        const b = loop[(i + 1) % loop.length];
        idxList.push(a, b, capIdx);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(posList, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIdxList, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWgtList, 4));
  if (idxList.length) geo.setIndex(idxList);
  return geo;
}

export function attachBodyOccluder(root, skinnedMesh) {
  const geo = buildInsetBodyGeometry(skinnedMesh);
  if (!geo || !skinnedMesh.skeleton) return null;

  const material = new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: true,
    side: THREE.DoubleSide,
  });

  const occMesh = new THREE.SkinnedMesh(geo, material);
  occMesh.name = 'body-cavity-occluder';
  occMesh.renderOrder = 0;
  occMesh.frustumCulled = false;
  occMesh.bind(skinnedMesh.skeleton, skinnedMesh.bindMatrix);
  root.add(occMesh);

  return {
    mesh: occMesh,
    dispose() {
      root.remove(occMesh);
      geo.dispose();
      material.dispose();
    },
  };
}
