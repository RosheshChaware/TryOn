#!/usr/bin/env node
/**
 * Audit every product's 3D GLB/GLTF garment asset in src/data/catalogue.json.
 * Usage: npm run models:check --prefix backend
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditCatalogueModels } from './lib/product-models.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const report = await auditCatalogueModels(root);

for (const p of report.products) {
  const tag = p.errors.length ? 'fail' : p.warnings.length ? 'warn' : 'ok  ';
  const stats = p.model
    ? `${p.model.triangleCount} tris · ${p.model.boneNames.length} bones · ${Math.round(p.model.bytes / 1024)} KB`
    : 'missing';
  console.log(`[${tag}] ${p.id}  ${stats}`);
  for (const e of p.errors) console.log(`        ERROR: ${e}`);
  for (const w of p.warnings) console.log(`        warning: ${w}`);
}

console.log(`\n${report.products.length} products, ${report.withModel3d} with valid 3D GLB assets, ${report.errorCount} error(s).`);
process.exit(report.errorCount ? 1 : 0);
