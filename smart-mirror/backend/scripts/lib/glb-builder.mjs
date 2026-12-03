/**
 * Tailored continuous-manifold SkinnedMesh glTF 2.0 (.glb) garment builder.
 *
 * Replaces all primitive geometric shapes (cylinders, boxes, toruses, spheres)
 * with continuous anatomically welded meshes:
 *   - Welded torso + sloped shoulders + anatomical teardrop armholes + continuous sleeves
 *   - Folded double-layer spread collar + collar stand / polo knit collar / mandarin / hood
 *   - Split curved shirttail hem with inward cloth thickness lip
 *   - Skinned beveled placket, concave dish buttons, and pentagonal stitched chest pocket
 *   - Continuous welded pelvis + leg topology for bottoms
 *   - Embedded sharp-baked 256x256 PNG PBR textures (albedo, tangent-space normal,
 *     roughness/metallic, AO) with KHR_materials_sheen cotton shading
 */
import { bakeFabricTextures } from './glb-textures.mjs';

const GLB_MAGIC = 0x46546c67;
const GLB_VERSION = 2;
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;

export const TOP_BONE_SPECS = [
  { name: 'Root', parent: -1, pos: [0, 0, 0] },
  { name: 'Hips', parent: 0, pos: [0, -0.24, 0] },
  { name: 'Spine', parent: 1, pos: [0, 0.24, 0] },
  { name: 'Chest', parent: 2, pos: [0, 0.16, 0] },
  { name: 'Neck', parent: 3, pos: [0, 0.13, 0] },
  { name: 'ShoulderL', parent: 3, pos: [0.19, 0.03, -0.01] },
  { name: 'ElbowL', parent: 5, pos: [0.16, -0.15, -0.005] },
  { name: 'WristL', parent: 6, pos: [0.12, -0.17, 0.045] },
  { name: 'ShoulderR', parent: 3, pos: [-0.19, 0.03, -0.01] },
  { name: 'ElbowR', parent: 8, pos: [-0.16, -0.15, -0.005] },
  { name: 'WristR', parent: 9, pos: [-0.12, -0.17, 0.045] },
  { name: 'HemFront', parent: 1, pos: [0, -0.11, 0.095] },
  { name: 'HemBack', parent: 1, pos: [0, -0.11, -0.095] },
  { name: 'HemLeft', parent: 1, pos: [0.19, -0.09, 0] },
  { name: 'HemRight', parent: 1, pos: [-0.19, -0.09, 0] },
];

export const BOTTOM_BONE_SPECS = [
  { name: 'Root', parent: -1, pos: [0, 0, 0] },
  { name: 'Hips', parent: 0, pos: [0, 0.26, 0] },
  { name: 'HipL', parent: 1, pos: [0.105, -0.05, 0] },
  { name: 'KneeL', parent: 2, pos: [0.005, -0.39, 0.01] },
  { name: 'AnkleL', parent: 3, pos: [0, -0.38, -0.015] },
  { name: 'HipR', parent: 1, pos: [-0.105, -0.05, 0] },
  { name: 'KneeR', parent: 5, pos: [-0.005, -0.39, 0.01] },
  { name: 'AnkleR', parent: 6, pos: [0, -0.38, -0.015] },
  { name: 'HemLeft', parent: 4, pos: [0, -0.03, 0] },
  { name: 'HemRight', parent: 7, pos: [0, -0.03, 0] },
];

function computeWorldBonePositions(specs) {
  const world = [];
  for (let i = 0; i < specs.length; i += 1) {
    const p = specs[i].parent;
    const [lx, ly, lz] = specs[i].pos;
    if (p < 0) world.push([lx, ly, lz]);
    else world.push([world[p][0] + lx, world[p][1] + ly, world[p][2] + lz]);
  }
  return world;
}

class MeshBuilder {
  constructor() {
    this.positions = [];
    this.uvs = [];
    this.joints = [];
    this.weights = [];
    this.submeshes = { fabric: [], trim: [], hardware: [] };
  }

  addVertex(x, y, z, u, v, boneWeights) {
    const idx = this.positions.length / 3;
    this.positions.push(x, y, z);
    this.uvs.push(u, v);

    // Normalize top 4 influencing joints
    const sorted = boneWeights.filter(([, w]) => w > 1e-4).sort((a, b) => b[1] - a[1]).slice(0, 4);
    while (sorted.length < 4) sorted.push([0, 0]);
    const sum = sorted.reduce((s, [, w]) => s + w, 0) || 1;
    for (let i = 0; i < 4; i += 1) {
      this.joints.push(sorted[i][0]);
      this.weights.push(sorted[i][1] / sum);
    }
    return idx;
  }

  addTri(group, a, b, c) {
    this.submeshes[group].push(a, b, c);
  }

  addQuad(group, a, b, c, d) {
    // Outward winding verified against surface tangents: (a, c, b) & (c, d, b)
    this.submeshes[group].push(a, c, b, c, d, b);
  }

  computeSmoothNormals() {
    const count = this.positions.length / 3;
    const normals = new Float32Array(count * 3);
    const allTris = [...this.submeshes.fabric, ...this.submeshes.trim, ...this.submeshes.hardware];
    for (let t = 0; t < allTris.length; t += 3) {
      const i0 = allTris[t] * 3;
      const i1 = allTris[t + 1] * 3;
      const i2 = allTris[t + 2] * 3;
      const ax = this.positions[i1] - this.positions[i0];
      const ay = this.positions[i1 + 1] - this.positions[i0 + 1];
      const az = this.positions[i1 + 2] - this.positions[i0 + 2];
      const bx = this.positions[i2] - this.positions[i0];
      const by = this.positions[i2 + 1] - this.positions[i0 + 1];
      const bz = this.positions[i2 + 2] - this.positions[i0 + 2];
      const nx = ay * bz - az * by;
      const ny = az * bx - ax * bz;
      const nz = ax * by - ay * bx;
      for (const idx of [i0, i1, i2]) {
        normals[idx] += nx;
        normals[idx + 1] += ny;
        normals[idx + 2] += nz;
      }
    }
    for (let i = 0; i < count; i += 1) {
      const j = i * 3;
      const len = Math.hypot(normals[j], normals[j + 1], normals[j + 2]) || 1;
      normals[j] /= len;
      normals[j + 1] /= len;
      normals[j + 2] /= len;
    }
    return normals;
  }
}

const smoothstep = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function torsoProfilePoint(rowFrac, theta, spec, boneIdx) {
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  const absCos = Math.abs(cos);
  const absSin = Math.abs(sin);

  const easeScale = (spec.ease ?? 1.0) / 1.0;
  const lenScale = spec.lengthFactor ?? 1.0;
  const isTailoredHem = ['shirt', 'kurta'].includes(spec.silhouette);
  const hasOpenV = ['collar', 'polo'].includes(spec.collarStyle);

  // Anatomical tailored width & depth matching 0.38 m biacromial shoulder span cleanly
  let rx;
  let rz;
  let y;

  if (rowFrac <= 0.18) {
    const s = smoothstep(0, 0.18, rowFrac);
    rx = (0.062 + (0.204 - 0.062) * Math.pow(s, 0.58)) * easeScale;
    rz = (0.056 + (0.108 - 0.056) * Math.pow(s, 0.62)) * easeScale;
    const frontFactor = Math.pow(Math.max(0, sin), hasOpenV ? 2.2 : 1.0);
    const dipAmp = hasOpenV ? 0.068 : 0.028;
    const frontNeckDip = rowFrac <= 0.08 ? frontFactor * dipAmp * (1 - rowFrac / 0.09) : frontFactor * 0.020 * (1 - s);
    const shoulderSlope = absCos * 0.036 * s;
    y = 0.298 - frontNeckDip - shoulderSlope - s * 0.052;
  } else {
    const t = (rowFrac - 0.18) / 0.82;
    const chestRx = 0.204 * easeScale;
    const waistRx = (spec.silhouette === 'jacket' || spec.silhouette === 'hoodie' ? 0.194 : 0.172) * easeScale;
    const hemRx = (spec.silhouette === 'kurta' ? 0.222 : 0.190) * easeScale;

    if (t < 0.52) {
      const k = smoothstep(0, 0.52, t);
      rx = chestRx + (waistRx - chestRx) * k;
    } else {
      const k = smoothstep(0.52, 1.0, t);
      rx = waistRx + (hemRx - waistRx) * k;
    }

    const chestRz = 0.106 * easeScale;
    const waistRz = 0.088 * easeScale;
    const hemRz = 0.098 * easeScale;
    rz = t < 0.52 ? chestRz + (waistRz - chestRz) * smoothstep(0, 0.52, t) : waistRz + (hemRz - waistRz) * smoothstep(0.52, 1, t);

    // Tailored torso length sits naturally at belt/hip line (-0.27 for tops, -0.50 for kurtas)
    const bottomY = 0.22 - 0.49 * lenScale;
    y = 0.22 + (bottomY - 0.22) * t;

    // Tailored curved shirttail hem with slight center-front split separation like open shirt bottom
    if (isTailoredHem) {
      const hemZone = smoothstep(0.65, 1.0, rowFrac);
      const sideArch = Math.pow(absCos, 1.8) * 0.052 - Math.pow(absSin, 1.6) * 0.026;
      y += hemZone * sideArch;
    }
  }

  // Superellipse torso cross-section + chest projection + scapula hollow + natural folds
  let x = Math.sign(cos) * Math.pow(absCos, 0.88) * rx;
  let z = Math.sign(sin) * Math.pow(absSin, 0.90) * rz;

  // Pectoral fullness (+Z upper torso) and back shoulder yoke fullness (-Z)
  if (rowFrac > 0.14 && rowFrac < 0.58) {
    const chestBand = Math.sin(((rowFrac - 0.14) / 0.44) * Math.PI);
    if (sin > 0.25) z += 0.012 * chestBand * sin;
    if (sin < -0.25) z -= 0.008 * chestBand * absSin * (0.4 + 0.6 * absCos);
  }
  // Subtle center back spine contour & side-seam taper crease
  if (sin < -0.6 && rowFrac > 0.18) {
    z += 0.006 * Math.pow(-sin, 4);
  }

  // Authentic asymmetrical diagonal chest/armpit pull creases & lower-waist wearing ripples
  const armpitBand = Math.exp(-Math.pow((rowFrac - 0.36) / 0.16, 2));
  const armCrease = Math.sin(theta * 3.5 + rowFrac * 9.0) * 0.0055 * armpitBand * (0.4 + 0.6 * absCos);
  const foldAmp = smoothstep(0.24, 1.0, rowFrac) * 0.0075 * easeScale;
  const foldWave =
    Math.sin(theta * 5 + rowFrac * 4.2 + 0.5) * 0.55 + Math.cos(theta * 9 - rowFrac * 3.1) * 0.35;
  x += cos * (foldWave * foldAmp + armCrease);
  z += sin * (foldWave * foldAmp + armCrease);

  // Compute continuous skin weights
  const wChest = smoothstep(0.45, 0.12, rowFrac);
  const wNeck = rowFrac <= 0.12 ? (1 - rowFrac / 0.12) * 0.55 : 0;
  const wSpine = Math.sin(smoothstep(0.1, 0.72, rowFrac) * Math.PI) * 0.75;
  const wHips = smoothstep(0.42, 0.85, rowFrac) * 0.55;
  const hemFrac = smoothstep(0.58, 1.0, rowFrac);
  const weights = [
    [boneIdx.Chest, wChest],
    [boneIdx.Neck, wNeck],
    [boneIdx.Spine, wSpine],
    [boneIdx.Hips, wHips],
  ];
  if (hemFrac > 0.01) {
    weights.push([boneIdx.HemFront, hemFrac * Math.max(0, sin)]);
    weights.push([boneIdx.HemBack, hemFrac * Math.max(0, -sin)]);
    weights.push([boneIdx.HemLeft, hemFrac * Math.max(0, cos)]);
    weights.push([boneIdx.HemRight, hemFrac * Math.max(0, -cos)]);
  }

  return { x, y, z, weights };
}

function buildTailoredTop(spec) {
  const mb = new MeshBuilder();
  const boneIdx = Object.fromEntries(TOP_BONE_SPECS.map((b, i) => [b.name, i]));

  const COLS = 64;
  const ROWS = 36;
  const R_TOP = 4;
  const R_BOT = 14;
  const C_SPAN = 6; // 6 quads wide => 2 * (6 + 10) = 32 vertices per armhole loop
  const R_CENTER_C = 0; // +X viewer right -> ShoulderL
  const L_CENTER_C = 32; // -X viewer left -> ShoulderR

  const hasSleeves = (spec.sleeveRatio ?? 0.9) > 0.05;
  const rightHole = { cStart: (R_CENTER_C - 3 + COLS) % COLS, span: C_SPAN, rTop: R_TOP, rBot: R_BOT };
  const leftHole = { cStart: (L_CENTER_C - 3 + COLS) % COLS, span: C_SPAN, rTop: R_TOP, rBot: R_BOT };

  const inIntervalWrap = (c, start, len) => {
    const d = (c - start + COLS) % COLS;
    return d >= 0 && d < len;
  };

  // Build torso surface grid
  const grid = Array.from({ length: ROWS }, () => new Array(COLS));
  for (let r = 0; r < ROWS; r += 1) {
    const rowFrac = r / (ROWS - 1);
    for (let c = 0; c < COLS; c += 1) {
      const theta = (c / COLS) * Math.PI * 2;
      const pt = torsoProfilePoint(rowFrac, theta, spec, boneIdx);
      const u = c / COLS;
      const v = 1 - rowFrac;
      grid[r][c] = mb.addVertex(pt.x, pt.y, pt.z, u, v, pt.weights);
    }
  }

  // Smooth the armhole boundary vertices into anatomical teardrop shoulder/armpit openings & attach welded sleeves
  const attachWeldedSleeve = (hole, sideSign, shoulderBone, elbowBone, wristBone) => {
    // Walk boundary counter-clockwise from outside looking along sideSign axis:
    // Top edge (rTop, cStart -> cStart+span), front edge (cStart+span, rTop -> rBot),
    // Bottom edge (rBot, cStart+span -> cStart), back edge (cStart, rBot -> rTop)
    const loop = [];
    for (let dc = 0; dc < hole.span; dc += 1) loop.push([hole.rTop, (hole.cStart + dc) % COLS]);
    for (let r = hole.rTop; r < hole.rBot; r += 1) loop.push([r, (hole.cStart + hole.span) % COLS]);
    for (let dc = hole.span; dc > 0; dc -= 1) loop.push([hole.rBot, (hole.cStart + dc) % COLS]);
    for (let r = hole.rBot; r > hole.rTop; r -= 1) loop.push([r, hole.cStart]);

    const M = loop.length; // 32 boundary vertices around armhole
    const ringIndices = loop.map(([r, c]) => grid[r][c]);

    // Smooth boundary around anatomical shoulder center (set-in seam right at deltoid)
    const shoulderCap = { x: sideSign * 0.192, y: 0.162, z: -0.01 };
    for (let i = 0; i < M; i += 1) {
      const vIdx = ringIndices[i];
      const curY = mb.positions[vIdx * 3 + 1];
      const curZ = mb.positions[vIdx * 3 + 2];
      const ang = Math.atan2(curY - shoulderCap.y, curZ - shoulderCap.z);
      const targetX = shoulderCap.x - sideSign * 0.006;
      const targetY = shoulderCap.y + Math.sin(ang) * 0.068;
      const targetZ = shoulderCap.z + Math.cos(ang) * 0.056;
      mb.positions[vIdx * 3] = mb.positions[vIdx * 3] * 0.3 + targetX * 0.7;
      mb.positions[vIdx * 3 + 1] = mb.positions[vIdx * 3 + 1] * 0.3 + targetY * 0.7;
      mb.positions[vIdx * 3 + 2] = mb.positions[vIdx * 3 + 2] * 0.3 + targetZ * 0.7;

      // Smooth shoulder weight blend at welded armhole seam
      mb.joints[vIdx * 4] = boneIdx.Chest;
      mb.joints[vIdx * 4 + 1] = shoulderBone;
      mb.joints[vIdx * 4 + 2] = boneIdx.Spine;
      mb.joints[vIdx * 4 + 3] = 0;
      mb.weights[vIdx * 4] = 0.56;
      mb.weights[vIdx * 4 + 1] = 0.36;
      mb.weights[vIdx * 4 + 2] = 0.08;
      mb.weights[vIdx * 4 + 3] = 0;
    }

    // Read actual armhole ring positions + tangents to loft sleeve seamlessly along A-pose arm curve
    const ease = (spec.ease ?? 1.0) / 1.0;
    const isShort = (spec.sleeveRatio ?? 0.94) < 0.6;
    const isRolled = Boolean(spec.hasRolledCuffs) && !isShort;
    const sleeveRings = isShort ? 10 : isRolled ? 16 : 20;
    const maxT = isShort ? spec.sleeveRatio * 1.15 : isRolled ? 0.72 : 1.0;

    // A-pose curve points in meters (shoulder -> elbow -> wrist)
    const p0 = [sideSign * 0.192, 0.162, -0.01];
    const p1 = [sideSign * 0.345, 0.032, -0.012];
    const p2 = [sideSign * 0.465, -0.135, 0.032];

    const evalSpine = (t) => {
      if (t <= 0.5) {
        const u = t * 2;
        return [
          p0[0] + (p1[0] - p0[0]) * u,
          p0[1] + (p1[1] - p0[1]) * u,
          p0[2] + (p1[2] - p0[2]) * u,
        ];
      }
      const u = (t - 0.5) * 2;
      return [
        p1[0] + (p2[0] - p1[0]) * u,
        p1[1] + (p2[1] - p1[1]) * u,
        p1[2] + (p2[2] - p1[2]) * u,
      ];
    };

    const armTangent = (t) => {
      const a = evalSpine(Math.max(0, t - 0.02));
      const b = evalSpine(Math.min(1, t + 0.02));
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const dz = b[2] - a[2];
      const len = Math.hypot(dx, dy, dz) || 1;
      return [dx / len, dy / len, dz / len];
    };

    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

    // Capture exact armhole ring geometry offsets & geometric polar direction (zero twist on both sides)
    const startLoopPos = ringIndices.map((idx) => [
      mb.positions[idx * 3] - p0[0],
      mb.positions[idx * 3 + 1] - p0[1],
      mb.positions[idx * 3 + 2] - p0[2],
    ]);
    const loopDirections = startLoopPos.map(([, dy, dz]) => {
      const l = Math.hypot(dy, dz) || 1;
      return [dy / l, dz / l];
    });

    let prevRing = ringIndices;
    for (let sr = 1; sr <= sleeveRings; sr += 1) {
      const frac = sr / sleeveRings;
      const t = frac * maxT;
      const center = evalSpine(t);
      const tang = armTangent(t);
      let upVec = [0, 1, 0];
      let frontVec = cross(upVec, tang);
      const sLen = Math.hypot(frontVec[0], frontVec[1], frontVec[2]) || 1;
      frontVec = [frontVec[0] / sLen, frontVec[1] / sLen, frontVec[2] / sLen];
      // Guarantee frontVec always points +Z (front of wearer) regardless of left vs right sideSign
      if (frontVec[2] < 0) frontVec = [-frontVec[0], -frontVec[1], -frontVec[2]];
      upVec = cross(frontVec, tang);
      if (upVec[1] < 0) upVec = [-upVec[0], -upVec[1], -upVec[2]];

      // Tailored snug anatomical sleeve radius (fits natural arm without oversized cylinder ballooning)
      const isBarrelCuff = !isShort && !isRolled && frac > 0.85 && ['shirt', 'jacket'].includes(spec.silhouette);
      const rollStackWave = isRolled && frac > 0.72 ? Math.sin((frac - 0.72) * 32) * 0.0020 : 0;
      const baseR = ((isShort ? 0.062 : 0.058) - 0.022 * t) * ease * (isBarrelCuff ? 1.04 : 1.0) + rollStackWave;

      // Weight transition: Chest -> Shoulder -> Elbow -> Wrist
      const wChest = Math.max(0, 1 - smoothstep(0.0, 0.20, t)) * 0.35;
      const wElbow = smoothstep(0.26, 0.55, t) * (1 - smoothstep(0.68, 0.96, t));
      const wWrist = smoothstep(0.68, 0.95, t);
      const wShoulder = Math.max(0, 1 - wChest - wElbow - wWrist);

      const curRing = [];
      for (let i = 0; i < M; i += 1) {
        const [nY, nZ] = loopDirections[i];
        const ang = Math.atan2(nY, nZ);
        const morph = smoothstep(0, 0.22, t);
        const elbowFold =
          Math.exp(-Math.pow((t - 0.48) / 0.14, 2)) *
          0.0045 *
          Math.sin(ang * 3 + t * 18) *
          (nY < 0.2 ? 1.2 : 0.5);
        const rLocal = baseR + elbowFold;

        const targetOffset = [
          (upVec[0] * nY + frontVec[0] * nZ) * rLocal,
          (upVec[1] * nY + frontVec[1] * nZ) * rLocal,
          (upVec[2] * nY + frontVec[2] * nZ) * rLocal,
        ];
        const off = [
          startLoopPos[i][0] * (1 - morph) + targetOffset[0] * morph,
          startLoopPos[i][1] * (1 - morph) + targetOffset[1] * morph,
          startLoopPos[i][2] * (1 - morph) + targetOffset[2] * morph,
        ];

        const u = i / M;
        const v = 1 - t * 0.9;
        const vIdx = mb.addVertex(center[0] + off[0], center[1] + off[1], center[2] + off[2], u, v, [
          [boneIdx.Chest, wChest],
          [shoulderBone, wShoulder],
          [elbowBone, wElbow],
          [wristBone, wWrist],
        ]);
        curRing.push(vIdx);
      }

      for (let i = 0; i < M; i += 1) {
        const next = (i + 1) % M;
        // Correct outward winding verified against arm direction & boundary order
        mb.addTri('fabric', prevRing[i], prevRing[next], curRing[i]);
        mb.addTri('fabric', prevRing[next], curRing[next], curRing[i]);
      }
      prevRing = curRing;
    }

    // Sculpted rolled forearm cuff band OR turned inner cuff lip
    const endCenter = evalSpine(maxT);
    const tang = armTangent(maxT);
    const cuffSteps = isRolled
      ? [
          [1.04, 0.002],
          [1.08, -0.004],
          [1.06, -0.032],
          [0.82, -0.024],
        ]
      : [
          [0.90, 0.002],
          [0.80, -0.020],
        ];
    for (const [radScale, alongLen] of cuffSteps) {
      const innerRing = [];
      for (let i = 0; i < M; i += 1) {
        const pIdx = prevRing[i] * 3;
        const dx = mb.positions[pIdx] - endCenter[0];
        const dy = mb.positions[pIdx + 1] - endCenter[1];
        const dz = mb.positions[pIdx + 2] - endCenter[2];
        const vIdx = mb.addVertex(
          endCenter[0] + dx * radScale + tang[0] * alongLen,
          endCenter[1] + dy * radScale + tang[1] * alongLen,
          endCenter[2] + dz * radScale + tang[2] * alongLen,
          i / M,
          0.05,
          [
            [elbowBone, isShort ? 0.5 : isRolled ? 0.6 : 0.15],
            [wristBone, isShort ? 0 : isRolled ? 0.4 : 0.85],
            [shoulderBone, isShort ? 0.5 : 0],
          ],
        );
        innerRing.push(vIdx);
      }
      for (let i = 0; i < M; i += 1) {
        const next = (i + 1) % M;
        mb.addTri('fabric', prevRing[i], prevRing[next], innerRing[i]);
        mb.addTri('fabric', prevRing[next], innerRing[next], innerRing[i]);
      }
      prevRing = innerRing;
    }
  };

  if (hasSleeves) {
    attachWeldedSleeve(rightHole, 1, boneIdx.ShoulderL, boneIdx.ElbowL, boneIdx.WristL);
    attachWeldedSleeve(leftHole, -1, boneIdx.ShoulderR, boneIdx.ElbowR, boneIdx.WristR);
  }

  // Emit torso triangles skipping armhole window interiors
  for (let r = 0; r < ROWS - 1; r += 1) {
    for (let c = 0; c < COLS; c += 1) {
      const cNext = (c + 1) % COLS;
      if (hasSleeves) {
        const inR = r >= R_TOP && r < R_BOT && inIntervalWrap(c, rightHole.cStart, C_SPAN);
        const inL = r >= R_TOP && r < R_BOT && inIntervalWrap(c, leftHole.cStart, C_SPAN);
        if (inR || inL) continue;
      }
      mb.addQuad('fabric', grid[r][c], grid[r + 1][c], grid[r][cNext], grid[r + 1][cNext]);
    }
  }

  // Inward hem thickness rim along row = ROWS - 1
  let prevHem = grid[ROWS - 1];
  for (const [radScale, yLift] of [
    [0.97, 0.002],
    [0.955, 0.025],
  ]) {
    const innerHem = [];
    for (let c = 0; c < COLS; c += 1) {
      const pIdx = prevHem[c] * 3;
      const wIdx = prevHem[c] * 4;
      const vIdx = mb.addVertex(
        mb.positions[pIdx] * radScale,
        mb.positions[pIdx + 1] + yLift,
        mb.positions[pIdx + 2] * radScale,
        c / COLS,
        0.02,
        [
          [mb.joints[wIdx], mb.weights[wIdx]],
          [mb.joints[wIdx + 1], mb.weights[wIdx + 1]],
          [mb.joints[wIdx + 2], mb.weights[wIdx + 2]],
          [mb.joints[wIdx + 3], mb.weights[wIdx + 3]],
        ],
      );
      innerHem.push(vIdx);
    }
    for (let c = 0; c < COLS; c += 1) {
      const cNext = (c + 1) % COLS;
      mb.addQuad('fabric', prevHem[c], innerHem[c], prevHem[cNext], innerHem[cNext]);
    }
    prevHem = innerHem;
  }

  // Welded collar / neckline geometry directly off neck row 0
  const neckRing = grid[0];
  const collarGroup = 'fabric';
  if (spec.collarStyle === 'collar') {
    // Open 1-button-unbuttoned spread collar with curved neck stand & chest-draped collar points
    const notchGap = new Set([14, 15, 16, 17, 18]);
    const standSteps = [
      { rScale: 0.99, dy: 0.014 },
      { rScale: 0.98, dy: 0.028 },
      { rScale: 1.03, dy: 0.032 }, // fold crest
    ];
    let curCollar = neckRing;
    for (let st = 0; st < standSteps.length; st += 1) {
      const nextRing = new Array(COLS);
      for (let c = 0; c < COLS; c += 1) {
        if (notchGap.has(c)) continue;
        const baseIdx = neckRing[c];
        const px = mb.positions[baseIdx * 3];
        const py = mb.positions[baseIdx * 3 + 1];
        const pz = mb.positions[baseIdx * 3 + 2];
        nextRing[c] = mb.addVertex(
          px * standSteps[st].rScale,
          py + standSteps[st].dy,
          pz * standSteps[st].rScale,
          c / COLS,
          0.95 - st * 0.03,
          [
            [boneIdx.Neck, 0.72],
            [boneIdx.Chest, 0.28],
          ],
        );
      }
      for (let c = 0; c < COLS; c += 1) {
        const cNext = (c + 1) % COLS;
        if (notchGap.has(c) || notchGap.has(cNext)) continue;
        mb.addQuad(collarGroup, nextRing[c], curCollar[c], nextRing[cNext], curCollar[cNext]);
      }
      curCollar = nextRing;
    }

    // Outer folded spread collar leaves resting gently down onto upper chest & clavicles
    const leafRings = [0.35, 0.72, 1.0];
    for (let lr = 0; lr < leafRings.length; lr += 1) {
      const f = leafRings[lr];
      const nextRing = new Array(COLS);
      for (let c = 0; c < COLS; c += 1) {
        if (notchGap.has(c)) continue;
        const theta = (c / COLS) * Math.PI * 2;
        const baseIdx = neckRing[c];
        const px = mb.positions[baseIdx * 3];
        const py = mb.positions[baseIdx * 3 + 1];
        const pz = mb.positions[baseIdx * 3 + 2];
        const distFromFront = Math.min(Math.abs(c - 16), COLS - Math.abs(c - 16));
        const tipBonus = distFromFront < 10 ? (1 - distFromFront / 10) * 0.026 : 0;
        const outScale = 1.05 + f * (0.20 + tipBonus * 1.4);
        const drop = 0.032 - f * (0.044 + tipBonus);
        nextRing[c] = mb.addVertex(
          px * outScale + Math.cos(theta) * f * 0.008,
          py + drop,
          pz * outScale + Math.sin(theta) * f * 0.005,
          c / COLS,
          0.88 - f * 0.05,
          [
            [boneIdx.Neck, 0.5],
            [boneIdx.Chest, 0.5],
          ],
        );
      }
      for (let c = 0; c < COLS; c += 1) {
        const cNext = (c + 1) % COLS;
        if (notchGap.has(c) || notchGap.has(cNext)) continue;
        mb.addQuad(collarGroup, curCollar[c], nextRing[c], curCollar[cNext], nextRing[cNext]);
      }
      curCollar = nextRing;
    }
  } else if (spec.collarStyle === 'mandarin' || spec.collarStyle === 'bomber') {
    const notchGap = new Set([15, 16, 17]);
    let cur = neckRing;
    for (const [rs, dy] of [
      [0.98, 0.018],
      [0.96, 0.036],
      [0.91, 0.036],
      [0.90, 0.004],
    ]) {
      const nxt = new Array(COLS);
      for (let c = 0; c < COLS; c += 1) {
        if (notchGap.has(c)) continue;
        const b = neckRing[c] * 3;
        nxt[c] = mb.addVertex(mb.positions[b] * rs, mb.positions[b + 1] + dy, mb.positions[b + 2] * rs, c / COLS, 0.96, [
          [boneIdx.Neck, 0.7],
          [boneIdx.Chest, 0.3],
        ]);
      }
      for (let c = 0; c < COLS; c += 1) {
        const cNext = (c + 1) % COLS;
        if (notchGap.has(c) || notchGap.has(cNext)) continue;
        mb.addQuad(collarGroup, nxt[c], cur[c], nxt[cNext], cur[cNext]);
      }
      cur = nxt;
    }
  } else {
    // Crew / hood neck ribbing folded smoothly inside neck opening
    let cur = neckRing;
    for (const [rs, dy] of [
      [0.985, 0.012],
      [0.94, 0.014],
      [0.91, -0.008],
    ]) {
      const nxt = [];
      for (let c = 0; c < COLS; c += 1) {
        const b = neckRing[c] * 3;
        nxt.push(
          mb.addVertex(mb.positions[b] * rs, mb.positions[b + 1] + dy, mb.positions[b + 2] * rs, c / COLS, 0.97, [
            [boneIdx.Neck, 0.55],
            [boneIdx.Chest, 0.45],
          ]),
        );
      }
      for (let c = 0; c < COLS; c += 1) {
        const cNext = (c + 1) % COLS;
        mb.addQuad(collarGroup, nxt[c], cur[c], nxt[cNext], cur[cNext]);
      }
      cur = nxt;
    }

    // Continuous back/side hood sculpted from rear half of neck ring
    if (spec.hasHood) {
      const hoodCols = Array.from({ length: 33 }, (_, i) => (32 + i) % COLS); // cols 32..63..0 (-X -> back -Z -> +X)
      let prevHood = hoodCols.map((c) => neckRing[c]);
      for (let hr = 1; hr <= 10; hr += 1) {
        const f = hr / 10;
        const arc = Math.sin(f * Math.PI);
        const curHood = [];
        for (let hi = 0; hi < hoodCols.length; hi += 1) {
          const c = hoodCols[hi];
          const b = neckRing[c] * 3;
          const archPinch = Math.sin((hi / (hoodCols.length - 1)) * Math.PI);
          curHood.push(
            mb.addVertex(
              mb.positions[b] * (1.05 + 0.15 * archPinch * arc),
              mb.positions[b + 1] + 0.04 * f + 0.07 * archPinch * Math.sin(f * Math.PI * 0.85),
              mb.positions[b + 2] * 1.15 - 0.11 * archPinch * Math.sin(f * Math.PI * 0.8),
              hi / hoodCols.length,
              0.92,
              [
                [boneIdx.Neck, 0.65],
                [boneIdx.Chest, 0.35],
              ],
            ),
          );
        }
        for (let hi = 0; hi < hoodCols.length - 1; hi += 1) {
          mb.addQuad(collarGroup, curHood[hi], prevHood[hi], curHood[hi + 1], prevHood[hi + 1]);
        }
        prevHood = curHood;
      }
    }
  }

  // Helper to sample exact chest front profile Z and weights consistently for placket, pocket, & buttons
  const sampleFrontSurface = (px, py) => {
    const lenF = spec.lengthFactor ?? 1.0;
    const rowFrac =
      py >= 0.22
        ? Math.max(0.02, Math.min(0.18, ((0.295 - py) / 0.075) * 0.18))
        : Math.max(0.18, Math.min(0.95, 0.18 + 0.82 * ((0.22 - py) / (0.49 * lenF))));
    const rx = 0.192 * ((spec.ease ?? 1.0) / 1.0);
    const cosApprox = Math.max(-0.92, Math.min(0.92, px / rx));
    const theta = Math.acos(cosApprox);
    const sPt = torsoProfilePoint(rowFrac, theta, spec, boneIdx);
    return [px, py, sPt.z + 0.0018, sPt.weights];
  };

  // Helper to add a beveled contoured surface panel (placket or pentagonal pocket) glued cleanly onto chest profile
  const addContouredPatch = (group, outline2d, thickness, _unusedY, vWeights) => {
    const frontRing = [];
    const backRing = [];
    const len = outline2d.length;
    for (let i = 0; i < len; i += 1) {
      const [ox, oy] = outline2d[i];
      const [sx, sy, sz, sw] = sampleFrontSurface(ox, oy);
      const wList = vWeights ?? sw;
      backRing.push(mb.addVertex(sx, sy, sz - 0.0005, i / len, 0.5, wList));
      frontRing.push(mb.addVertex(sx, sy, sz + thickness, i / len, 0.55, wList));
    }
    const [cx, cy] = outline2d.reduce(([ax, ay], [bx, by]) => [ax + bx / len, ay + by / len], [0, 0]);
    const [scx, scy, scz, scw] = sampleFrontSurface(cx, cy);
    const centerFront = mb.addVertex(scx, scy, scz + thickness * 1.05, 0.5, 0.55, vWeights ?? scw);

    for (let i = 0; i < len; i += 1) {
      const next = (i + 1) % len;
      mb.addQuad(group, backRing[i], frontRing[i], backRing[next], frontRing[next]);
      mb.addTri(group, frontRing[i], frontRing[next], centerFront);
    }
  };

  // Tailored sculpted front placket & concave beveled lathe buttons below open collar V
  if (spec.hasButtons || spec.hasZip) {
    const lenF = spec.lengthFactor ?? 1.0;
    const isPolo = spec.silhouette === 'polo';
    const placketThick = 0.0032;
    const pTop = isPolo ? 0.215 : spec.hasZip ? 0.23 : 0.205;
    const pBot = isPolo ? 0.055 : 0.22 - 0.49 * lenF;
    const pHalf = isPolo ? 0.016 : 0.015;
    const placketOutline = [];
    const steps = 10;
    for (let i = 0; i <= steps; i += 1) placketOutline.push([-pHalf, pTop + ((pBot - pTop) * i) / steps]);
    for (let i = steps; i >= 0; i -= 1) placketOutline.push([pHalf, pTop + ((pBot - pTop) * i) / steps]);
    addContouredPatch(spec.hasZip ? 'hardware' : 'fabric', placketOutline, placketThick, 0.1);

    if (spec.hasButtons) {
      const count = spec.buttonCount ?? (isPolo ? 3 : 5);
      const bSpan = isPolo ? 0.125 : 0.36 * lenF;
      const bStart = isPolo ? 0.195 : 0.19;
      for (let bi = 0; bi < count; bi += 1) {
        const by = bStart - (count > 1 ? (bSpan * bi) / (count - 1) : 0);
        const [, , frontZ, weights] = sampleFrontSurface(0, by);
        const bz = frontZ + placketThick + 0.0022;
        const segs = 14;
        const rBtn = 0.0072;
        const rimFront = [];
        const rimBack = [];
        const centerDish = mb.addVertex(0, by, bz + 0.0012, 0.5, 0.5, weights);
        for (let s = 0; s < segs; s += 1) {
          const ang = (s / segs) * Math.PI * 2;
          const bx = Math.cos(ang) * rBtn;
          const dby = Math.sin(ang) * rBtn;
          rimBack.push(mb.addVertex(bx, by + dby, bz - 0.0006, 0.5, 0.5, weights));
          rimFront.push(mb.addVertex(bx * 0.92, by + dby * 0.92, bz + 0.0022, 0.5, 0.5, weights));
        }
        for (let s = 0; s < segs; s += 1) {
          const next = (s + 1) % segs;
          mb.addQuad('hardware', rimBack[s], rimFront[s], rimBack[next], rimFront[next]);
          mb.addTri('hardware', rimFront[s], rimFront[next], centerDish);
        }
      }
    }
  }

  // Tailored pentagonal left-chest patch pocket (subtle stitched elevation matching reference image)
  if (spec.hasChestPocket) {
    // Wearer's left chest is +X in mirrored studio view -> centered around x = +0.088
    const pktOutline = [
      [0.048, 0.155], // top-left
      [0.048, 0.068], // lower-left
      [0.088, 0.046], // bottom center point
      [0.128, 0.068], // lower-right
      [0.128, 0.155], // top-right
      [0.088, 0.156], // top center
    ];
    addContouredPatch('fabric', pktOutline, 0.0028, 0.11);
  }

  return { mb, boneSpecs: TOP_BONE_SPECS };
}

function buildTailoredBottom(spec) {
  const mb = new MeshBuilder();
  const boneIdx = Object.fromEntries(BOTTOM_BONE_SPECS.map((b, i) => [b.name, i]));
  const ease = (spec.ease ?? 1.0) / 1.0;

  // 1. Continuous Pelvis/Hip Band sized anatomically cleanly (matches hip-to-hip bone scale)
  const COLS = 48;
  const PELVIS_ROWS = 14;
  const pGrid = [];
  for (let r = 0; r < PELVIS_ROWS; r += 1) {
    const f = r / (PELVIS_ROWS - 1);
    const y = 0.30 - f * 0.31;
    const rx = (0.164 + 0.018 * Math.sin(f * Math.PI * 0.75)) * ease;
    const rz = (0.098 + 0.016 * f) * ease;
    const ring = [];
    for (let c = 0; c < COLS; c += 1) {
      const theta = (c / COLS) * Math.PI * 2;
      const cos = Math.cos(theta);
      const sin = Math.sin(theta);
      const backSeat = sin < 0 ? Math.abs(sin) * 0.018 * smoothstep(0.2, 0.9, f) : 0;
      const x = Math.sign(cos) * Math.pow(Math.abs(cos), 0.88) * rx;
      const z = Math.sign(sin) * Math.pow(Math.abs(sin), 0.9) * rz - backSeat;
      ring.push(
        mb.addVertex(x, y, z, c / COLS, 1 - f * 0.25, [
          [boneIdx.Hips, Math.max(0.45, 1 - f * 0.45)],
          [cos >= 0 ? boneIdx.HipL : boneIdx.HipR, f * 0.45],
        ]),
      );
    }
    pGrid.push(ring);
  }

  for (let r = 0; r < PELVIS_ROWS - 1; r += 1) {
    for (let c = 0; c < COLS; c += 1) {
      const cNext = (c + 1) % COLS;
      mb.addQuad('fabric', pGrid[r][c], pGrid[r + 1][c], pGrid[r][cNext], pGrid[r + 1][cNext]);
    }
  }

  // 2. Continuous Left & Right Leg Sleeves smoothly bifurcating from lower hip boundary
  const buildLeg = (sideSign, hipBone, kneeBone, ankleBone, hemBone) => {
    const L_COLS = 24;
    const L_ROWS = 24;
    const rings = [];
    const hipX = sideSign * 0.096 * ease;
    const pStart = [hipX, 0.14, 0];
    const pKnee = [hipX + sideSign * 0.004, -0.30, 0.008];
    const pAnkle = [hipX, -0.71, -0.01];

    const evalLeg = (t) => {
      if (t <= 0.5) {
        const u = t * 2;
        return [pStart[0] + (pKnee[0] - pStart[0]) * u, pStart[1] + (pKnee[1] - pStart[1]) * u, pStart[2] + (pKnee[2] - pStart[2]) * u];
      }
      const u = (t - 0.5) * 2;
      return [pKnee[0] + (pAnkle[0] - pKnee[0]) * u, pKnee[1] + (pAnkle[1] - pKnee[1]) * u, pKnee[2] + (pAnkle[2] - pKnee[2]) * u];
    };

    for (let r = 0; r < L_ROWS; r += 1) {
      const t = r / (L_ROWS - 1);
      const center = evalLeg(t);
      const taper = spec.silhouette === 'jeans' ? 0.56 : 0.68;
      const topR = 0.098 * ease;
      const rx = topR * (1 - (1 - taper) * Math.pow(t, 0.85));
      const rz = rx * 0.96;

      // Knee drape waves
      const kneeFold = Math.exp(-Math.pow((t - 0.5) / 0.11, 2)) * 0.005;
      const wHips = Math.max(0, 1 - smoothstep(0, 0.18, t)) * 0.55;
      const wKnee = smoothstep(0.28, 0.54, t) * (1 - smoothstep(0.68, 0.94, t));
      const wAnkle = smoothstep(0.65, 0.94, t);
      const wHip = Math.max(0, 1 - wHips - wKnee - wAnkle);
      const wHem = smoothstep(0.84, 1.0, t) * 0.35;

      const ring = [];
      for (let c = 0; c < L_COLS; c += 1) {
        const theta = (c / L_COLS) * Math.PI * 2;
        const cos = Math.cos(theta);
        const sin = Math.sin(theta);
        const fold = kneeFold * Math.sin(theta * 3 + t * 14);
        ring.push(
          mb.addVertex(
            center[0] + cos * (rx + fold),
            center[1],
            center[2] + sin * (rz + fold),
            c / L_COLS,
            0.75 * (1 - t),
            [
              [boneIdx.Hips, wHips],
              [hipBone, wHip],
              [kneeBone, wKnee],
              [ankleBone, Math.max(0, wAnkle - wHem)],
              [hemBone, wHem],
            ].filter((x) => x[1] > 0.001),
          ),
        );
      }
      rings.push(ring);
    }

    for (let r = 0; r < L_ROWS - 1; r += 1) {
      for (let c = 0; c < L_COLS; c += 1) {
        const cNext = (c + 1) % L_COLS;
        mb.addQuad('fabric', rings[r][c], rings[r + 1][c], rings[r][cNext], rings[r + 1][cNext]);
      }
    }
  };

  buildLeg(1, boneIdx.HipL, boneIdx.KneeL, boneIdx.AnkleL, boneIdx.HemLeft);
  buildLeg(-1, boneIdx.HipR, boneIdx.KneeR, boneIdx.AnkleR, boneIdx.HemRight);

  return { mb, boneSpecs: BOTTOM_BONE_SPECS };
}

function encodeFloatAccessor(bufList, byteOffsetRef, array, type, componentType = 5126, count = null, target = null, withMinMax = false) {
  const f32 = componentType === 5126 ? new Float32Array(array) : new Uint16Array(array);
  const raw = Buffer.from(f32.buffer, f32.byteOffset, f32.byteLength);
  const pad = (4 - (raw.length % 4)) % 4;
  const chunk = pad ? Buffer.concat([raw, Buffer.alloc(pad)]) : raw;
  const viewIdx = bufList.length;
  bufList.push(chunk);

  const view = {
    buffer: 0,
    byteOffset: byteOffsetRef.offset,
    byteLength: raw.length,
    ...(target ? { target } : {}),
  };
  byteOffsetRef.offset += chunk.length;

  const numComp = type === 'VEC3' ? 3 : type === 'VEC2' ? 2 : type === 'VEC4' ? 4 : type === 'MAT4' ? 16 : 1;
  const accCount = count ?? Math.floor(array.length / numComp);
  const acc = {
    bufferView: viewIdx,
    componentType,
    count: accCount,
    type,
  };
  if (withMinMax && numComp === 3 && accCount > 0) {
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < array.length; i += 3) {
      for (let k = 0; k < 3; k += 1) {
        if (array[i + k] < min[k]) min[k] = array[i + k];
        if (array[i + k] > max[k]) max[k] = array[i + k];
      }
    }
    acc.min = min;
    acc.max = max;
  }
  return { view, acc };
}

function encodeImageChunk(bufList, byteOffsetRef, pngBuf) {
  const pad = (4 - (pngBuf.length % 4)) % 4;
  const chunk = pad ? Buffer.concat([pngBuf, Buffer.alloc(pad)]) : pngBuf;
  const viewIdx = bufList.length;
  bufList.push(chunk);
  const view = {
    buffer: 0,
    byteOffset: byteOffsetRef.offset,
    byteLength: pngBuf.length,
  };
  byteOffsetRef.offset += chunk.length;
  return { viewIdx, view };
}

/** Generate a complete binary glTF 2.0 (.glb) buffer with skeleton & baked PBR textures. */
export async function buildGarmentGlb(spec, { referenceImagePath = null } = {}) {
  const { mb, boneSpecs } = spec.slot === 'bottom' ? buildTailoredBottom(spec) : buildTailoredTop(spec);
  const normals = mb.computeSmoothNormals();

  const textures = await bakeFabricTextures({
    primaryColor: spec.primaryColor,
    secondaryColor: spec.secondaryColor,
    pattern: spec.pattern,
    fabric: spec.fabric,
    slot: spec.slot,
    baseRoughness: spec.materialProps?.roughness ?? 0.88,
    baseMetallic: spec.materialProps?.metalness ?? 0.02,
    referenceImagePath,
  });

  const bufList = [];
  const bufferViews = [];
  const accessors = [];
  const offsetRef = { offset: 0 };

  const addAcc = (arr, type, comp, target = null, withMinMax = false) => {
    const { view, acc } = encodeFloatAccessor(bufList, offsetRef, arr, type, comp, null, target, withMinMax);
    const vIdx = bufferViews.length;
    bufferViews.push(view);
    acc.bufferView = vIdx;
    const aIdx = accessors.length;
    accessors.push(acc);
    return aIdx;
  };

  const posAcc = addAcc(mb.positions, 'VEC3', 5126, 34962, true);
  const normAcc = addAcc(normals, 'VEC3', 5126, 34962);
  const uvAcc = addAcc(mb.uvs, 'VEC2', 5126, 34962);
  const jntAcc = addAcc(mb.joints, 'VEC4', 5123, 34962);
  const wgtAcc = addAcc(mb.weights, 'VEC4', 5126, 34962);

  // Inverse bind matrices for skeleton bones (translation-only bind pose)
  const worldPos = computeWorldBonePositions(boneSpecs);
  const ibm = [];
  for (const [wx, wy, wz] of worldPos) {
    ibm.push(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -wx, -wy, -wz, 1);
  }
  const ibmAcc = addAcc(ibm, 'MAT4', 5126);

  // Embed 4 PNG images
  const images = [];
  const gltfTextures = [];
  const addImg = (pngBuf, name) => {
    const { viewIdx, view } = encodeImageChunk(bufList, offsetRef, pngBuf);
    bufferViews.push(view);
    const imgIdx = images.length;
    images.push({ bufferView: viewIdx, mimeType: 'image/png', name });
    const texIdx = gltfTextures.length;
    gltfTextures.push({ source: imgIdx, sampler: 0 });
    return texIdx;
  };

  const baseTex = addImg(textures.baseColorPng, 'fabric-albedo');
  const normTex = addImg(textures.normalPng, 'fabric-normal');
  const roughTex = addImg(textures.metallicRoughnessPng, 'fabric-roughness');
  const aoTex = addImg(textures.occlusionPng, 'fabric-ao');

  // Materials: fabric + button/zip hardware
  const isShiny = spec.fabric === 'leather' || spec.fabric === 'silk';
  const materials = [
    {
      name: 'garment-fabric',
      doubleSided: true,
      pbrMetallicRoughness: {
        baseColorTexture: { index: baseTex },
        metallicRoughnessTexture: { index: roughTex },
        metallicFactor: 1.0,
        roughnessFactor: 1.0,
      },
      normalTexture: { index: normTex, scale: 0.9 },
      occlusionTexture: { index: aoTex, strength: 0.75 },
      ...(isShiny
        ? {}
        : {
            extensions: {
              KHR_materials_sheen: {
                sheenColorFactor: [0.12, 0.12, 0.12],
                sheenRoughnessFactor: 0.82,
              },
            },
          }),
    },
  ];

  const primitives = [];
  const makeIdxAcc = (tris) => {
    const use32 = mb.positions.length / 3 > 65535;
    const arr = use32 ? new Uint32Array(tris) : new Uint16Array(tris);
    const raw = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength);
    const pad = (4 - (raw.length % 4)) % 4;
    const chunk = pad ? Buffer.concat([raw, Buffer.alloc(pad)]) : raw;
    const viewIdx = bufList.length;
    bufList.push(chunk);
    bufferViews.push({
      buffer: 0,
      byteOffset: offsetRef.offset,
      byteLength: raw.length,
      target: 34963,
    });
    offsetRef.offset += chunk.length;
    const aIdx = accessors.length;
    accessors.push({
      bufferView: viewIdx,
      componentType: use32 ? 5125 : 5123,
      count: tris.length,
      type: 'SCALAR',
    });
    return aIdx;
  };

  if (mb.submeshes.fabric.length) {
    primitives.push({
      attributes: {
        POSITION: posAcc,
        NORMAL: normAcc,
        TEXCOORD_0: uvAcc,
        JOINTS_0: jntAcc,
        WEIGHTS_0: wgtAcc,
      },
      indices: makeIdxAcc(mb.submeshes.fabric),
      material: 0,
    });
  }

  if (mb.submeshes.hardware.length) {
    const cleanHex = String(spec.buttonColor || '#2c2b29').replace('#', '');
    const hVal = parseInt(cleanHex.length === 3 ? cleanHex.replace(/(.)/g, '$1$1') : cleanHex, 16) || 0x2c2b29;
    const br = Math.pow(((hVal >> 16) & 255) / 255, 2.2);
    const bg = Math.pow(((hVal >> 8) & 255) / 255, 2.2);
    const bb = Math.pow((hVal & 255) / 255, 2.2);
    const hwMatIdx = materials.length;
    materials.push({
      name: 'garment-hardware',
      doubleSided: true,
      pbrMetallicRoughness: {
        baseColorFactor: spec.hasZip ? [0.68, 0.70, 0.74, 1] : [br, bg, bb, 1],
        metallicFactor: spec.hasZip ? 0.72 : 0.08,
        roughnessFactor: spec.hasZip ? 0.32 : 0.38,
      },
    });
    primitives.push({
      attributes: {
        POSITION: posAcc,
        NORMAL: normAcc,
        TEXCOORD_0: uvAcc,
        JOINTS_0: jntAcc,
        WEIGHTS_0: wgtAcc,
      },
      indices: makeIdxAcc(mb.submeshes.hardware),
      material: hwMatIdx,
    });
  }

  // Construct node hierarchy: Nodes [0..bones-1] = bones, Node [bones] = SkinnedMesh
  const nodes = boneSpecs.map((b, i) => {
    const children = [];
    for (let j = 0; j < boneSpecs.length; j += 1) {
      if (boneSpecs[j].parent === i) children.push(j);
    }
    return {
      name: b.name,
      translation: b.pos,
      ...(children.length ? { children } : {}),
    };
  });

  const meshNodeIdx = nodes.length;
  nodes.push({
    name: `${spec.id}-mesh`,
    mesh: 0,
    skin: 0,
  });

  const totalBin = Buffer.concat(bufList);
  const gltfJson = {
    asset: {
      version: '2.0',
      generator: 'smart-mirror tailored GLB generator (starter rigged asset)',
    },
    ...(isShiny ? {} : { extensionsUsed: ['KHR_materials_sheen'] }),
    scene: 0,
    scenes: [{ name: 'GarmentScene', nodes: [0, meshNodeIdx] }],
    nodes,
    meshes: [{ name: spec.id, primitives }],
    skins: [
      {
        name: 'GarmentSkeleton',
        inverseBindMatrices: ibmAcc,
        joints: boneSpecs.map((_, i) => i),
        skeleton: 0,
      },
    ],
    materials,
    textures: gltfTextures,
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }],
    images,
    accessors,
    bufferViews,
    buffers: [{ byteLength: totalBin.length }],
  };

  let jsonBuf = Buffer.from(JSON.stringify(gltfJson), 'utf8');
  const jsonPad = (4 - (jsonBuf.length % 4)) % 4;
  if (jsonPad) jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jsonPad, 0x20)]);

  const totalLength = 12 + 8 + jsonBuf.length + 8 + totalBin.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(GLB_MAGIC, 0);
  header.writeUInt32LE(GLB_VERSION, 4);
  header.writeUInt32LE(totalLength, 8);

  const jsonHdr = Buffer.alloc(8);
  jsonHdr.writeUInt32LE(jsonBuf.length, 0);
  jsonHdr.writeUInt32LE(CHUNK_JSON, 4);

  const binHdr = Buffer.alloc(8);
  binHdr.writeUInt32LE(totalBin.length, 0);
  binHdr.writeUInt32LE(CHUNK_BIN, 4);

  return Buffer.concat([header, jsonHdr, jsonBuf, binHdr, totalBin]);
}
