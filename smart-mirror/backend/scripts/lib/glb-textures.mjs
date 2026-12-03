/**
 * PBR texture baker for tailored 3D garment GLB assets using sharp.
 * Samples authentic fabric swatches from the product's actual studio reference
 * photograph (`<id>-ref.jpg`) when present so tartan plaid, denim wash, knit
 * pique, cotton poplin, and faux leather match the original store item, paired
 * with fine micro-weave tangent-space normal maps and subtle seam AO (no waffle bumps).
 */
import { access } from 'node:fs/promises';
import sharp from 'sharp';

const TEX_SIZE = 256;
const exists = (p) => access(p).then(() => true, () => false);
const clampByte = (v) => Math.max(0, Math.min(255, Math.round(v)));

function hexToRgb(hex) {
  const clean = String(hex || '#eceee9').replace('#', '');
  const full = clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean.padEnd(6, '0');
  const num = parseInt(full, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function weaveHeight(x, y, fabric) {
  if (fabric === 'leather') {
    const n = Math.sin(x * 0.55 + Math.cos(y * 0.49) * 1.6) * Math.cos(y * 0.59 + Math.sin(x * 0.41) * 1.5);
    return 0.5 + 0.14 * n;
  }
  if (fabric === 'fleece') {
    const n = Math.sin(x * 0.8 + y * 0.5) * Math.cos(x * 0.6 - y * 0.9);
    return 0.5 + 0.15 * n;
  }
  if (fabric === 'denim') {
    const diag = (x + y * 0.85) * 1.15;
    const twill = Math.sin(diag * 1.4) * 0.4 + Math.sin(x * 1.8) * 0.18;
    return 0.5 + 0.22 * twill;
  }
  const warp = Math.sin(x * 2.094);
  const weft = Math.sin(y * 2.094);
  return 0.5 + 0.14 * (warp * 0.5 + weft * 0.5);
}

/** Organic asymmetrical tailoring tension folds & stitched seams (never regular grid bumps). */
function seamAndFoldChannel(u, v, slot) {
  let seam = 0;
  let fold = 0;
  if (slot === 'top') {
    const yokeDist = Math.abs(v - 0.78);
    if (yokeDist < 0.008) seam -= (1 - yokeDist / 0.008) * 0.48;
    const sideDist = Math.min(u, Math.abs(u - 0.5), 1 - u);
    if (sideDist < 0.006) seam -= (1 - sideDist / 0.006) * 0.38;
    if (v > 0.025 && v < 0.038) seam -= 0.34;

    // Soft natural diagonal tension creases radiating lightly from armholes toward lower ribcage
    const chestWeight = Math.exp(-Math.pow((v - 0.56) / 0.24, 2));
    const frontCrease = Math.sin((u - 0.25) * 11 + v * 4.5) * 0.24 + Math.cos((u - 0.25) * 17 - v * 3.1) * 0.14;
    fold += chestWeight * frontCrease * 0.65;

    // Horizontal subtle waist/placket tension crease & hem drape wave
    const waistBand = Math.exp(-Math.pow((v - 0.28) / 0.16, 2));
    fold += waistBand * Math.sin(v * 34 + Math.cos(u * 12) * 1.4) * 0.24;
    const hemFade = Math.max(0, 1 - v / 0.35);
    fold += hemFade * Math.sin(u * Math.PI * 8 + v * 2.5) * 0.26;
  } else {
    const sideDist = Math.min(Math.abs(u - 0.25), Math.abs(u - 0.75));
    if (sideDist < 0.006) seam -= (1 - sideDist / 0.006) * 0.34;
    const kneeWeight = Math.exp(-Math.pow((v - 0.48) / 0.16, 2));
    fold += kneeWeight * Math.sin(v * 28 + u * 6) * 0.24;
  }
  return { seam, fold };
}

/**
 * Sample a seamless 2x2 mirror-tiled fabric swatch from non-background regions of
 * `<id>-ref.jpg` (avoiding center placket buttons, zippers, and between-leg background gaps).
 */
async function sampleOriginalSwatch(referenceImagePath, targetSize, { primaryColor, pattern, slot }) {
  if (!referenceImagePath || !(await exists(referenceImagePath))) return null;
  const meta = await sharp(referenceImagePath).metadata();
  if (!meta.width || !meta.height) return null;

  const pRgb = hexToRgb(primaryColor);
  const pLum = (0.299 * pRgb[0] + 0.587 * pRgb[1] + 0.114 * pRgb[2]) / 255;
  const isWhiteTarget = pLum > 0.72;
  const tile = Math.floor(targetSize / 2);

  // Sample chest/thigh cloth zones explicitly off the center line (where buttons, zippers, or leg gaps sit)
  const candidates =
    slot === 'bottom'
      ? [
          [0.35, 0.34],
          [0.65, 0.34],
          [0.36, 0.50],
          [0.64, 0.50],
          [0.34, 0.24],
          [0.66, 0.24],
        ]
      : [
          [0.32, 0.42],
          [0.68, 0.42],
          [0.33, 0.58],
          [0.67, 0.58],
          [0.35, 0.33],
          [0.65, 0.33],
        ];

  const cropW = Math.max(32, Math.min(meta.width, Math.round(meta.width * 0.16)));
  const cropH = Math.max(32, Math.min(meta.height, Math.round(meta.height * 0.16)));

  let bestTile = null;
  let bestScore = Infinity;

  for (const [cx, cy] of candidates) {
    const left = Math.max(0, Math.min(meta.width - cropW, Math.round(meta.width * cx - cropW / 2)));
    const top = Math.max(0, Math.min(meta.height - cropH, Math.round(meta.height * cy - cropH / 2)));

    const rawTile = await sharp(referenceImagePath)
      .extract({ left, top, width: cropW, height: cropH })
      .resize(tile, tile, { fit: 'fill', kernel: 'lanczos3' })
      .removeAlpha()
      .raw()
      .toBuffer();

    const nPx = tile * tile;
    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    let bgLeak = 0;

    for (let i = 0; i < rawTile.length; i += 3) {
      const r = rawTile[i];
      const g = rawTile[i + 1];
      const b = rawTile[i + 2];
      rSum += r;
      gSum += g;
      bSum += b;
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      if (!isWhiteTarget && lum > 0.92) bgLeak += 1;
    }
    const rAvg = rSum / nPx;
    const gAvg = gSum / nPx;
    const bAvg = bSum / nPx;

    let outlierCount = 0;
    for (let i = 0; i < rawTile.length; i += 3) {
      const d = Math.hypot(rawTile[i] - rAvg, rawTile[i + 1] - gAvg, rawTile[i + 2] - bAvg);
      if (d > 68) outlierCount += 1;
    }

    const colorDist = Math.hypot(rAvg - pRgb[0], gAvg - pRgb[1], bAvg - pRgb[2]);
    const bgPenalty = (bgLeak / nPx) * 600;
    const outlierPenalty = pattern === 'solid' ? (outlierCount / nPx) * 220 : 0;
    const score = colorDist + bgPenalty + outlierPenalty;

    if (score < bestScore) {
      bestScore = score;
      bestTile = { rawTile, rAvg, gAvg, bAvg };
    }
  }

  if (!bestTile) return null;
  const { rawTile, rAvg, gAvg, bAvg } = bestTile;

  // Despike stray button/glint artifacts on solid garments & balance white/dark chroma cleanly
  const out = Buffer.alloc(targetSize * targetSize * 3);
  const blendFactor = pattern !== 'solid' ? 0.08 : !isWhiteTarget && pLum < 0.28 ? 0.54 : 0.36;
  const capWhite = isWhiteTarget ? 242 : 244;

  for (let y = 0; y < targetSize; y += 1) {
    const sy = y < tile ? y : targetSize - 1 - y;
    for (let x = 0; x < targetSize; x += 1) {
      const sx = x < tile ? x : targetSize - 1 - x;
      const srcIdx = (sy * tile + sx) * 3;
      const dstIdx = (y * targetSize + x) * 3;
      let r = rawTile[srcIdx];
      let g = rawTile[srcIdx + 1];
      let b = rawTile[srcIdx + 2];

      if (pattern === 'solid' && Math.hypot(r - rAvg, g - gAvg, b - bAvg) > 60) {
        r = rAvg;
        g = gAvg;
        b = bAvg;
      }

      r = Math.min(capWhite, r * (1 - blendFactor) + pRgb[0] * blendFactor);
      g = Math.min(capWhite, g * (1 - blendFactor) + pRgb[1] * blendFactor);
      b = Math.min(capWhite, b * (1 - blendFactor) + pRgb[2] * blendFactor);

      out[dstIdx] = clampByte(r);
      out[dstIdx + 1] = clampByte(g);
      out[dstIdx + 2] = clampByte(b);
    }
  }
  return out;
}

export async function bakeFabricTextures({
  primaryColor = '#eceee9',
  secondaryColor = '#eceee9',
  pattern = 'solid',
  fabric = 'cotton',
  slot = 'top',
  baseRoughness = 0.88,
  baseMetallic = 0.02,
  referenceImagePath = null,
} = {}) {
  const N = TEX_SIZE;
  const pRgb = hexToRgb(primaryColor);
  const sRgb = hexToRgb(secondaryColor);
  const pLum = (0.299 * pRgb[0] + 0.587 * pRgb[1] + 0.114 * pRgb[2]) / 255;

  const photoSwatch = await sampleOriginalSwatch(referenceImagePath, N, { primaryColor, pattern, slot });

  const albedo = Buffer.alloc(N * N * 3);
  const heightField = new Float32Array(N * N);
  const roughMeta = Buffer.alloc(N * N * 3);
  const ao = Buffer.alloc(N * N * 3);

  for (let y = 0; y < N; y += 1) {
    const v = 1 - y / (N - 1);
    for (let x = 0; x < N; x += 1) {
      const u = x / (N - 1);
      const w = weaveHeight(x, y, fabric);
      const { seam, fold } = seamAndFoldChannel(u, v, slot);
      heightField[y * N + x] = w * 0.45 + seam * 0.35 + fold * 0.35;

      const idx = (y * N + x) * 3;
      let r;
      let g;
      let b;
      if (photoSwatch) {
        r = photoSwatch[idx];
        g = photoSwatch[idx + 1];
        b = photoSwatch[idx + 2];
      } else {
        [r, g, b] = pRgb;
        if (pattern === 'striped') {
          if (((y >> 4) & 1) === 1) [r, g, b] = sRgb;
        } else if (pattern === 'check') {
          const barX = x % 32 < 9;
          const barY = y % 32 < 9;
          if (barX && barY) {
            r = (pRgb[0] + sRgb[0]) * 0.5;
            g = (pRgb[1] + sRgb[1]) * 0.5;
            b = (pRgb[2] + sRgb[2]) * 0.5;
          } else if (barX || barY) {
            [r, g, b] = sRgb;
          }
        }
        if (pLum > 0.72) {
          r = Math.min(242, r);
          g = Math.min(243, g);
          b = Math.min(245, b);
        }
      }

      const shade = 0.97 + (w - 0.5) * 0.07 + seam * 0.09 + fold * 0.12;
      albedo[idx] = clampByte(r * shade);
      albedo[idx + 1] = clampByte(g * shade);
      albedo[idx + 2] = clampByte(b * shade);

      const roughVar = baseRoughness + (0.5 - w) * 0.08 + (fabric === 'leather' ? 0.08 : 0);
      roughMeta[idx] = 255;
      roughMeta[idx + 1] = clampByte(Math.max(0.28, Math.min(0.98, roughVar)) * 255);
      roughMeta[idx + 2] = clampByte(baseMetallic * 255);

      // Collar base shadow, underarm side contour, and crease occlusion for dimensional fabric shading
      const collarShadow = slot === 'top' && v > 0.85 ? 0.76 + ((1 - v) / 0.15) * 0.20 : 0.96;
      const sideRibDist = slot === 'top' ? Math.min(u, Math.abs(u - 0.5), 1 - u) : 0.5;
      const ribShade = sideRibDist < 0.14 ? (1 - sideRibDist / 0.14) * 0.12 : 0;
      const aoVal = Math.max(0.58, Math.min(1.0, collarShadow - ribShade + seam * 0.18 + fold * 0.24));
      const aoByte = clampByte(aoVal * 255);
      ao[idx] = aoByte;
      ao[idx + 1] = aoByte;
      ao[idx + 2] = aoByte;
    }
  }

  const normal = Buffer.alloc(N * N * 3);
  const strength = fabric === 'leather' ? 0.85 : fabric === 'denim' ? 1.15 : 1.05;
  for (let y = 0; y < N; y += 1) {
    const ym = (y - 1 + N) % N;
    const yp = (y + 1) % N;
    for (let x = 0; x < N; x += 1) {
      const xm = (x - 1 + N) % N;
      const xp = (x + 1) % N;
      const dx = (heightField[y * N + xp] - heightField[y * N + xm]) * strength;
      const dy = (heightField[yp * N + x] - heightField[ym * N + x]) * strength;
      const nx = -dx;
      const ny = dy;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      const idx = (y * N + x) * 3;
      normal[idx] = clampByte((nx * invLen * 0.5 + 0.5) * 255);
      normal[idx + 1] = clampByte((ny * invLen * 0.5 + 0.5) * 255);
      normal[idx + 2] = clampByte((nz * invLen * 0.5 + 0.5) * 255);
    }
  }

  const [baseColorPng, normalPng, metallicRoughnessPng, occlusionPng] = await Promise.all([
    sharp(albedo, { raw: { width: N, height: N, channels: 3 } }).png({ compressionLevel: 9 }).toBuffer(),
    sharp(normal, { raw: { width: N, height: N, channels: 3 } }).png({ compressionLevel: 9 }).toBuffer(),
    sharp(roughMeta, { raw: { width: N, height: N, channels: 3 } }).png({ compressionLevel: 9 }).toBuffer(),
    sharp(ao, { raw: { width: N, height: N, channels: 3 } }).png({ compressionLevel: 9 }).toBuffer(),
  ]);

  return { baseColorPng, normalPng, metallicRoughnessPng, occlusionPng };
}
