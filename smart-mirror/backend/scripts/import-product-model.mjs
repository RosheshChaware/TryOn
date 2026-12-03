#!/usr/bin/env node
/**
 * Staff 3D asset import tool: validate and register a tailored .glb garment
 * asset (from Blender, Marvelous Designer, Clo3D or generated base rigs).
 *
 *   npm run models:import --prefix backend -- <file.glb> <product-id> [--update-catalogue]
 */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { exportProductModel, modelUrl } from './lib/product-models.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('--')));
const [modelPath, id] = args.filter((a) => !a.startsWith('--'));

if (!modelPath || !id) {
  console.error('Usage: npm run models:import --prefix backend -- <file.glb> <product-id> [--update-catalogue]');
  process.exit(2);
}
if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) {
  console.error(`Product id "${id}" must be a kebab-case slug, e.g. cotton-shirt-white`);
  process.exit(2);
}

const cataloguePath = path.join(root, 'src/data/catalogue.json');
const catalogue = JSON.parse(await readFile(cataloguePath, 'utf8'));
const product = catalogue.products.find((p) => p.id === id);
if (flags.has('--update-catalogue') && !product) {
  console.error(`No product with id "${id}" in src/data/catalogue.json. Add the product first.`);
  process.exit(1);
}

try {
  const out = await exportProductModel(path.resolve(modelPath), path.join(root, 'public/models'), id);
  for (const w of out.warnings) console.warn(`warning: ${w}`);
  console.log(
    `model     ${path.relative(process.cwd(), out.path)}  ${out.info.triangleCount} tris  ${out.info.boneNames.length} bones  ${Math.round(out.info.bytes / 1024)} KB`,
  );

  if (flags.has('--update-catalogue')) {
    product.tryOn.model3d = modelUrl(id);
    await writeFile(cataloguePath, `${JSON.stringify(catalogue, null, 2)}\n`);
    console.log(`updated   src/data/catalogue.json (${id}: tryOn.model3d)`);
  } else {
    console.log(`\nSet in src/data/catalogue.json for "${id}":\n  "model3d": "${modelUrl(id)}"`);
  }
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
