#!/usr/bin/env node
/**
 * Staff tool: audit every catalogue image.
 *
 *   npm run images:check --prefix backend
 *
 * Errors (exit 1): a referenced file is missing; a reference image is not
 * JPEG/PNG/WebP, is smaller than 512px, or is an SVG illustration.
 * Warnings: background may not be plain; product has no reference image
 * (it will be tried on from its text prompt alone).
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditCatalogueImages } from './lib/catalogue-images.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const report = await auditCatalogueImages(root);

for (const r of report.products) {
  const tag = r.errors.length ? 'FAIL' : r.warnings.length ? 'warn' : ' ok ';
  console.log(`[${tag}] ${r.id}${r.reference ? `  ref ${r.reference.width}x${r.reference.height}` : '  (no reference image)'}`);
  for (const e of r.errors) console.log(`        error: ${e}`);
  for (const w of r.warnings) console.log(`        warning: ${w}`);
}
console.log(`\n${report.products.length} products, ${report.withReference} with AI reference images, ${report.errorCount} error(s).`);
process.exit(report.errorCount ? 1 : 0);
