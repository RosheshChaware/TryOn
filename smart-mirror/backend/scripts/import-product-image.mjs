#!/usr/bin/env node
/**
 * Staff tool: add a real garment photo to a catalogue product.
 *
 *   npm run images:import --prefix backend -- <photo> <product-id> [--update-catalogue] [--allow-upscale]
 *
 * Checks the photo (JPEG/PNG/WebP, >=512px short side, plain-background
 * heuristic) and writes into backend/public/products/:
 *   <product-id>.webp      catalogue display image (fits 600x800)
 *   <product-id>-ref.jpg   AI try-on reference image (sent to Decart)
 * With --update-catalogue it also sets `image` and `tryOn.referenceImage`
 * for that product in src/data/catalogue.json.
 *
 * Use a photo of the clean garment on its own (no model, no hanger clutter),
 * on a white or plain background, and that you have the rights to use.
 */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { exportProductImages, displayUrl, referenceUrl } from './lib/product-images.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('--')));
const [photo, id] = args.filter((a) => !a.startsWith('--'));

if (!photo || !id) {
  console.error('Usage: npm run images:import --prefix backend -- <photo> <product-id> [--update-catalogue] [--allow-upscale]');
  process.exit(2);
}
if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) {
  console.error(`Product id "${id}" must be a kebab-case slug, e.g. linen-kurta-sage`);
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
  const out = await exportProductImages(path.resolve(photo), path.join(root, 'public/products'), id, {
    allowUpscale: flags.has('--allow-upscale'),
  });
  for (const w of out.warnings) console.warn(`warning: ${w}`);
  console.log(`display   ${path.relative(process.cwd(), out.display.path)}  ${out.display.width}x${out.display.height}  ${Math.round(out.display.bytes / 1024)} KB`);
  console.log(`reference ${path.relative(process.cwd(), out.reference.path)}  ${out.reference.width}x${out.reference.height}  ${Math.round(out.reference.bytes / 1024)} KB`);

  if (flags.has('--update-catalogue')) {
    product.image = displayUrl(id);
    product.tryOn.referenceImage = referenceUrl(id);
    await writeFile(cataloguePath, `${JSON.stringify(catalogue, null, 2)}\n`);
    console.log(`updated   src/data/catalogue.json (${id}: image + tryOn.referenceImage)`);
  } else {
    console.log(`\nSet these in src/data/catalogue.json for "${id}":\n  "image": "${displayUrl(id)}"\n  "referenceImage": "${referenceUrl(id)}"`);
  }
  console.log('Also check the product name, colours and tryOn.prompt describe this exact garment.');
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
