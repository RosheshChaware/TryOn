#!/usr/bin/env node
/**
 * Generate tailored SkinnedMesh GLB starter assets into backend/public/models/
 * for every product in catalogue.json that does not already specify a custom
 * artist-authored GLB, and update tryOn.model3d cleanly.
 *
 * Usage: npm run models:generate --prefix backend [-- --force]
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildGarmentSpec } from '../../frontend/src/services/tryon3d/garmentSpec.js';
import { buildGarmentGlb } from './lib/glb-builder.mjs';
import { inspectModelFile, modelUrl } from './lib/product-models.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cataloguePath = path.join(root, 'src/data/catalogue.json');
const modelsDir = path.join(root, 'public/models');
const force = process.argv.includes('--force');

const catalogue = JSON.parse(await readFile(cataloguePath, 'utf8'));
await mkdir(modelsDir, { recursive: true });

for (const product of catalogue.products) {
  const dest = path.join(modelsDir, `${product.id}.glb`);
  if (!force && product.tryOn?.model3d && product.tryOn.model3d !== modelUrl(product.id)) {
    continue;
  }
  const spec = buildGarmentSpec(product);
  const refUrl = product.tryOn?.referenceImage;
  const referenceImagePath =
    refUrl && refUrl.startsWith('/media/') ? path.join(root, 'public', refUrl.replace(/^\/media\//, '')) : null;
  const glb = await buildGarmentGlb(spec, { referenceImagePath });
  await writeFile(dest, glb);
  const info = await inspectModelFile(dest);
  product.tryOn.model3d = modelUrl(product.id);
  console.log(`generated ${product.id}.glb  ${info.triangleCount} tris  ${info.boneNames.length} bones  ${Math.round(info.bytes / 1024)} KB`);
}

await writeFile(cataloguePath, `${JSON.stringify(catalogue, null, 2)}\n`);
console.log(`Updated ${catalogue.products.length} products in src/data/catalogue.json.`);
