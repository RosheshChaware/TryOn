/**
 * Product photo checks and export, shared by the staff CLI scripts and tests.
 *
 * Decart's realtime try-on documentation asks for garment reference images
 * that are JPEG/PNG/WebP, at least 512x512, showing the clean garment on a
 * white or plain background. These helpers enforce the first two and warn
 * about the third (a heuristic, not a guarantee).
 */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

export const ACCEPTED_FORMATS = ['jpeg', 'png', 'webp'];
export const MIN_REFERENCE_SIDE = 512;
export const DISPLAY_BOX = { width: 600, height: 800 };
export const REFERENCE_MAX_SIDE = 1536;

// Border ring of a 64x64 thumbnail: luminance mean below / spread above these
// values suggests a cluttered or dark background.
const PLAIN_MIN_MEAN = 200;
const PLAIN_MAX_STD = 20;

/** Read format, size and border statistics of an image file or buffer. */
export async function inspectImage(input) {
  const meta = await sharp(input).metadata();
  const { data, info } = await sharp(input)
    .flatten({ background: '#ffffff' })
    .resize(64, 64, { fit: 'fill' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const ring = 4;
  const lum = [];
  for (let y = 0; y < info.height; y += 1) {
    for (let x = 0; x < info.width; x += 1) {
      if (x >= ring && x < info.width - ring && y >= ring && y < info.height - ring) continue;
      const i = (y * info.width + x) * info.channels;
      lum.push(0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]);
    }
  }
  const mean = lum.reduce((a, b) => a + b, 0) / lum.length;
  const std = Math.sqrt(lum.reduce((a, b) => a + (b - mean) ** 2, 0) / lum.length);

  return {
    format: meta.format,
    width: meta.width,
    height: meta.height,
    border: { mean: Math.round(mean), std: Math.round(std * 10) / 10 },
  };
}

/**
 * Pure check of an inspectImage() result.
 * @returns {{ ok: boolean, errors: string[], warnings: string[] }}
 */
export function validateGarmentImage(info, { allowUpscale = false } = {}) {
  const errors = [];
  const warnings = [];
  if (!ACCEPTED_FORMATS.includes(info.format)) {
    errors.push(`format "${info.format}" is not supported (use JPEG, PNG or WebP)`);
  }
  const shortSide = Math.min(info.width, info.height);
  if (shortSide < MIN_REFERENCE_SIDE) {
    const msg = `image is ${info.width}x${info.height}; the AI reference needs at least ${MIN_REFERENCE_SIDE}px on the short side`;
    if (allowUpscale) warnings.push(`${msg} (it will be upscaled, which can look soft; a larger original is better)`);
    else errors.push(`${msg} (use a larger photo, or pass --allow-upscale)`);
  }
  if (info.border && (info.border.mean < PLAIN_MIN_MEAN || info.border.std > PLAIN_MAX_STD)) {
    warnings.push(
      `background does not look plain/white (edge brightness ${info.border.mean}, variation ${info.border.std}); ` +
        'Decart recommends the clean garment on a white or plain background',
    );
  }
  return { ok: errors.length === 0, errors, warnings };
}

/**
 * Write <id>.webp (catalogue display) and <id>-ref.jpg (AI reference) to outDir.
 * Transparent areas become white. Returns the written files with sizes.
 */
export async function exportProductImages(input, outDir, id, { allowUpscale = false } = {}) {
  const info = await inspectImage(input);
  const check = validateGarmentImage(info, { allowUpscale });
  if (!check.ok) {
    const err = new Error(`Image rejected: ${check.errors.join('; ')}`);
    err.check = check;
    throw err;
  }
  await mkdir(outDir, { recursive: true });

  const displayPath = path.join(outDir, `${id}.webp`);
  const display = await sharp(input)
    .rotate()
    .flatten({ background: '#ffffff' })
    .resize({ ...DISPLAY_BOX, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 82, effort: 5 })
    .toFile(displayPath);

  const shortSide = Math.min(info.width, info.height);
  const longSide = Math.max(info.width, info.height);
  let scale = 1;
  if (shortSide < MIN_REFERENCE_SIDE) scale = MIN_REFERENCE_SIDE / shortSide;
  if (longSide * scale > REFERENCE_MAX_SIDE) scale = REFERENCE_MAX_SIDE / longSide;
  const refPath = path.join(outDir, `${id}-ref.jpg`);
  const reference = await sharp(input)
    .rotate()
    .flatten({ background: '#ffffff' })
    .resize(Math.round(info.width * scale), Math.round(info.height * scale), { kernel: 'lanczos3' })
    .jpeg({ quality: 90, mozjpeg: true })
    .toFile(refPath);

  return {
    warnings: check.warnings,
    display: { path: displayPath, width: display.width, height: display.height, bytes: display.size },
    reference: { path: refPath, width: reference.width, height: reference.height, bytes: reference.size },
  };
}

/** URL helpers matching how the API serves backend/public at /media. */
export const displayUrl = (id) => `/media/products/${id}.webp`;
export const referenceUrl = (id) => `/media/products/${id}-ref.jpg`;
