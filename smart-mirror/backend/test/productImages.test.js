import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, cp, mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import {
  inspectImage,
  validateGarmentImage,
  exportProductImages,
} from '../scripts/lib/product-images.mjs';
import { auditCatalogueImages } from '../scripts/lib/catalogue-images.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** A garment-like dark block centred on a background. */
const garment = (w, h, { bg = '#ffffff', format = 'png' } = {}) =>
  sharp({ create: { width: w, height: h, channels: 3, background: bg } })
    .composite([{
      input: { create: { width: Math.round(w / 2), height: Math.round(h / 2), channels: 3, background: '#203050' } },
      gravity: 'centre',
    }])
    [format]()
    .toBuffer();

const noisy = async (w, h) => {
  const px = Buffer.alloc(w * h * 3);
  for (let i = 0; i < px.length; i += 1) px[i] = (i * 7919) % 256;
  return sharp(px, { raw: { width: w, height: h, channels: 3 } }).jpeg().toBuffer();
};

describe('garment image validation', () => {
  test('accepts a large photo on white', async () => {
    const info = await inspectImage(await garment(768, 1024));
    assert.equal(info.format, 'png');
    assert.deepEqual([info.width, info.height], [768, 1024]);
    const res = validateGarmentImage(info);
    assert.equal(res.ok, true);
    assert.deepEqual(res.warnings, []);
  });

  test('rejects images under 512px unless upscaling is allowed', async () => {
    const info = await inspectImage(await garment(400, 533));
    const strict = validateGarmentImage(info);
    assert.equal(strict.ok, false);
    assert.match(strict.errors[0], /at least 512px/);
    const loose = validateGarmentImage(info, { allowUpscale: true });
    assert.equal(loose.ok, true);
    assert.match(loose.warnings[0], /upscaled/);
  });

  test('rejects unsupported formats', () => {
    const res = validateGarmentImage({ format: 'gif', width: 800, height: 800 });
    assert.equal(res.ok, false);
    assert.match(res.errors[0], /JPEG, PNG or WebP/);
  });

  test('warns about dark or busy backgrounds', async () => {
    const dark = validateGarmentImage(await inspectImage(await garment(600, 800, { bg: '#303030' })));
    assert.equal(dark.ok, true);
    assert.match(dark.warnings.join(), /plain\/white/);
    const busy = validateGarmentImage(await inspectImage(await noisy(600, 800)));
    assert.match(busy.warnings.join(), /plain\/white/);
  });
});

describe('exportProductImages', () => {
  let dir;
  before(async () => { dir = await mkdtemp(path.join(os.tmpdir(), 'sm-img-')); });
  after(async () => { await rm(dir, { recursive: true, force: true }); });

  test('writes a WebP display image and a >=512px JPEG reference', async () => {
    const out = await exportProductImages(await garment(900, 1200), dir, 'test-shirt');
    const display = await sharp(out.display.path).metadata();
    const ref = await sharp(out.reference.path).metadata();
    assert.equal(display.format, 'webp');
    assert.ok(display.width <= 600 && display.height <= 800);
    assert.equal(ref.format, 'jpeg');
    assert.deepEqual([ref.width, ref.height], [900, 1200]);
    assert.ok(path.basename(out.reference.path) === 'test-shirt-ref.jpg');
  });

  test('upscales a small photo only with allowUpscale', async () => {
    const small = await garment(400, 533);
    await assert.rejects(exportProductImages(small, dir, 'small'), /at least 512px/);
    const out = await exportProductImages(small, dir, 'small', { allowUpscale: true });
    assert.equal(out.reference.width, 512);
    assert.ok(out.warnings.some((w) => /upscaled/.test(w)));
  });

  test('flattens transparency onto white', async () => {
    const transparent = await sharp({ create: { width: 600, height: 600, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
    const out = await exportProductImages(transparent, dir, 'clear');
    const { data } = await sharp(out.reference.path).raw().toBuffer({ resolveWithObject: true });
    assert.ok(data[0] > 245 && data[1] > 245 && data[2] > 245);
  });
});

describe('catalogue image audit', () => {
  test('the shipped catalogue has no image errors and 20 real-photo references', async () => {
    const report = await auditCatalogueImages(root);
    assert.equal(report.errorCount, 0, JSON.stringify(report.products.filter((p) => p.errors.length)));
    assert.equal(report.withReference, 20);
    for (const p of report.products.filter((r) => r.reference)) {
      assert.ok(Math.min(p.reference.width, p.reference.height) >= 512, p.id);
      assert.deepEqual(p.warnings, [], `${p.id}: ${p.warnings}`);
    }
  });

  test('every reference image is a photo, never an SVG illustration', async () => {
    const cat = JSON.parse(await readFile(path.join(root, 'src/data/catalogue.json'), 'utf8'));
    for (const p of cat.products) {
      if (p.tryOn.referenceImage) assert.doesNotMatch(p.tryOn.referenceImage, /\.svg$/i, p.id);
      if (p.image?.endsWith('.svg')) assert.equal(p.tryOn.referenceImage, null, `${p.id} has art but a reference`);
    }
  });

  test('flags missing files and SVG references', async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'sm-cat-'));
    try {
      await mkdir(path.join(tmp, 'src/data'), { recursive: true });
      await mkdir(path.join(tmp, 'public/products'), { recursive: true });
      await cp(path.join(root, 'public/products/nehru-jacket-teal.svg'), path.join(tmp, 'public/products/a.svg'));
      await writeFile(path.join(tmp, 'src/data/catalogue.json'), JSON.stringify({
        categories: [{ slug: 'x', label: 'X' }],
        products: [
          { id: 'a', image: '/media/products/a.svg', tryOn: { prompt: 'p', referenceImage: '/media/products/a.svg' } },
          { id: 'b', image: '/media/products/b.webp', tryOn: { prompt: 'p', referenceImage: '/media/products/b-ref.jpg' } },
        ],
      }));
      const report = await auditCatalogueImages(tmp);
      assert.match(report.products[0].errors.join(), /SVG illustration/);
      assert.match(report.products[1].errors.join(), /display image missing/);
      assert.match(report.products[1].errors.join(), /reference image missing/);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });
});
