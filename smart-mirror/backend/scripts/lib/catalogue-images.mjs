/**
 * Audit of the catalogue's image files (used by check-product-images.mjs and tests).
 */
import { readFile, access } from 'node:fs/promises';
import path from 'node:path';
import { inspectImage, validateGarmentImage } from './product-images.mjs';

const mediaToFile = (root, url) => path.join(root, 'public', url.replace(/^\/media\//, ''));
const exists = (p) => access(p).then(() => true, () => false);

export async function auditCatalogueImages(root) {
  const catalogue = JSON.parse(await readFile(path.join(root, 'src/data/catalogue.json'), 'utf8'));
  const products = [];

  for (const p of catalogue.products) {
    const r = { id: p.id, errors: [], warnings: [], reference: null };

    if (p.image?.startsWith('/media/') && !(await exists(mediaToFile(root, p.image)))) {
      r.errors.push(`display image missing: ${p.image}`);
    }

    const ref = p.tryOn.referenceImage;
    if (!ref) {
      r.warnings.push('no reference image; try-on uses the text prompt only');
    } else if (/\.svg$/i.test(ref)) {
      r.errors.push('reference image is an SVG illustration; use a real garment photo');
    } else if (ref.startsWith('/media/')) {
      const file = mediaToFile(root, ref);
      if (!(await exists(file))) {
        r.errors.push(`reference image missing: ${ref}`);
      } else {
        const info = await inspectImage(file);
        const check = validateGarmentImage(info);
        r.reference = { width: info.width, height: info.height, format: info.format };
        r.errors.push(...check.errors);
        r.warnings.push(...check.warnings);
      }
    }
    products.push(r);
  }

  return {
    products,
    withReference: products.filter((r) => r.reference).length,
    errorCount: products.reduce((n, r) => n + r.errors.length, 0),
  };
}
