/**
 * GLB / glTF 3D garment asset inspection, validation, export and catalogue audit.
 * Shared by staff asset CLI tools (`models:import`, `models:check`) and backend tests.
 */
import { access, copyFile, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';

export const GLB_MAGIC = 0x46546c67; // "glTF"
export const GLB_JSON_CHUNK = 0x4e4f534a; // "JSON"
export const MAX_MODEL_BYTES = 15 * 1024 * 1024; // 15 MB kiosk asset budget

export const REQUIRED_TOP_BONES = ['Root', 'Hips', 'Spine', 'Chest', 'Neck', 'ShoulderL', 'ElbowL', 'ShoulderR', 'ElbowR'];
export const REQUIRED_BOTTOM_BONES = ['Root', 'Hips', 'HipL', 'KneeL', 'AnkleL', 'HipR', 'KneeR', 'AnkleR'];

const exists = (p) => access(p).then(() => true, () => false);

/** Parse header, JSON chunk, mesh count, triangle count, skin/bone metadata from a .glb or .gltf file. */
export async function inspectModelFile(filePath) {
  const buf = await readFile(filePath);
  const ext = path.extname(filePath).toLowerCase();

  let json;
  let format;
  if (ext === '.glb' || (buf.length >= 12 && buf.readUInt32LE(0) === GLB_MAGIC)) {
    format = 'glb';
    if (buf.length < 20) throw new Error('GLB file is truncated (< 20 bytes)');
    const magic = buf.readUInt32LE(0);
    const version = buf.readUInt32LE(4);
    if (magic !== GLB_MAGIC || version !== 2) {
      throw new Error(`Unsupported GLB header (magic=${magic}, version=${version})`);
    }
    const jsonLen = buf.readUInt32LE(12);
    const jsonType = buf.readUInt32LE(16);
    if (jsonType !== GLB_JSON_CHUNK || 20 + jsonLen > buf.length) {
      throw new Error('GLB JSON chunk is missing or malformed');
    }
    json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  } else if (ext === '.gltf') {
    format = 'gltf';
    json = JSON.parse(buf.toString('utf8'));
  } else {
    throw new Error(`Unsupported model extension "${ext || 'none'}" (use .glb or .gltf)`);
  }

  const meshes = Array.isArray(json.meshes) ? json.meshes : [];
  const skins = Array.isArray(json.skins) ? json.skins : [];
  const nodes = Array.isArray(json.nodes) ? json.nodes : [];
  const accessors = Array.isArray(json.accessors) ? json.accessors : [];
  const materials = Array.isArray(json.materials) ? json.materials : [];
  const textures = Array.isArray(json.textures) ? json.textures : [];
  const generator = json.asset?.generator ?? null;

  let triangleCount = 0;
  for (const mesh of meshes) {
    for (const prim of mesh.primitives ?? []) {
      if (prim.indices !== undefined && accessors[prim.indices]) {
        triangleCount += Math.floor((accessors[prim.indices].count ?? 0) / 3);
      } else if (prim.attributes?.POSITION !== undefined && accessors[prim.attributes.POSITION]) {
        triangleCount += Math.floor((accessors[prim.attributes.POSITION].count ?? 0) / 3);
      }
    }
  }

  const boneNames = [];
  for (const skin of skins) {
    for (const nodeIdx of skin.joints ?? []) {
      const name = nodes[nodeIdx]?.name;
      if (name) boneNames.push(name);
    }
  }

  const hasNormalMaps = materials.some((m) => Boolean(m.normalTexture));
  const hasSheen = materials.some((m) => Boolean(m.extensions?.KHR_materials_sheen));

  return {
    format,
    bytes: buf.length,
    version: json.asset?.version ?? null,
    generator,
    meshCount: meshes.length,
    skinCount: skins.length,
    materialCount: materials.length,
    textureCount: textures.length,
    triangleCount,
    boneNames: [...new Set(boneNames)],
    hasNormalMaps,
    hasSheen,
  };
}

/** Validate parsed model metadata for kiosk runtime readiness. */
export function validateModelAsset(info) {
  const errors = [];
  const warnings = [];
  if (!['glb', 'gltf'].includes(info.format)) {
    errors.push(`unsupported model format "${info.format}" (expected .glb or .gltf)`);
  }
  if (info.bytes > MAX_MODEL_BYTES) {
    errors.push(`model is ${(info.bytes / 1024 / 1024).toFixed(1)} MB; limit is ${MAX_MODEL_BYTES / 1024 / 1024} MB`);
  }
  if (info.meshCount < 1) {
    errors.push('model contains no meshes');
  }
  if (info.triangleCount < 100) {
    warnings.push(`low triangle count (${info.triangleCount}); garment may look blocky`);
  }
  if (info.skinCount < 1 || info.boneNames.length === 0) {
    warnings.push('model has no skeletal skin; body articulation will fall back to rigid placement');
  }
  if (!info.hasNormalMaps) {
    warnings.push('model has no normal maps for fabric weave / seams');
  }
  return { ok: errors.length === 0, errors, warnings };
}

export const modelUrl = (id) => `/media/models/${id}.glb`;

/** Validate and install a .glb/.gltf model file into `outDir/<id>.glb`. */
export async function exportProductModel(inputPath, outDir, id) {
  const info = await inspectModelFile(inputPath);
  const check = validateModelAsset(info);
  if (!check.ok) {
    const err = new Error(`Model rejected: ${check.errors.join('; ')}`);
    err.check = check;
    throw err;
  }
  if (info.format !== 'glb') {
    throw new Error('Only self-contained binary .glb files are supported for direct kiosk import (export binary .glb from Blender/Clo3D)');
  }
  await mkdir(outDir, { recursive: true });
  const destPath = path.join(outDir, `${id}.glb`);
  if (path.resolve(inputPath) !== path.resolve(destPath)) {
    await copyFile(inputPath, destPath);
  }
  return { path: destPath, info, warnings: check.warnings };
}

/** Audit every product's `tryOn.model3d` file in a catalogue root directory. */
export async function auditCatalogueModels(root) {
  const catalogue = JSON.parse(await readFile(path.join(root, 'src/data/catalogue.json'), 'utf8'));
  const products = [];

  for (const p of catalogue.products) {
    const entry = { id: p.id, errors: [], warnings: [], model: null };
    const url = p.tryOn?.model3d;
    if (!url) {
      entry.errors.push('missing tryOn.model3d path');
      products.push(entry);
      continue;
    }
    if (url.startsWith('/media/')) {
      const file = path.join(root, 'public', url.replace(/^\/media\//, ''));
      if (!(await exists(file))) {
        entry.errors.push(`3D model file missing: ${url}`);
      } else {
        try {
          const info = await inspectModelFile(file);
          const check = validateModelAsset(info);
          entry.model = info;
          entry.errors.push(...check.errors);
          entry.warnings.push(...check.warnings);
        } catch (err) {
          entry.errors.push(err.message);
        }
      }
    }
    products.push(entry);
  }

  return {
    products,
    withModel3d: products.filter((r) => r.model).length,
    errorCount: products.reduce((n, r) => n + r.errors.length, 0),
  };
}
