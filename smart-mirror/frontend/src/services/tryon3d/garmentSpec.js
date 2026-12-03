/**
 * Maps catalogue products into structured 3D garment specifications consumed by
 * `garmentBuilder.js`. Works with all existing catalogue categories and allows
 * optional explicit `model3d` metadata for future custom meshes.
 */

const COLOR_MAP = {
  red: '#c62828',
  scarlet: '#c62828',
  olive: '#556b2f',
  mocha: '#7c5c48',
  ecru: '#e8dec8',
  'sky blue': '#7db4e0',
  'pearl grey': '#d8dce0',
  green: '#2e6b4f',
  indigo: '#273c68',
  'light blue': '#7ba5cf',
  'washed black': '#2b2d30',
  black: '#1d1e21',
  stone: '#c9bfa9',
  'light grey': '#b9bec4',
  navy: '#1e2c4a',
  charcoal: '#3c4047',
  'charcoal grey': '#454a52',
  white: '#eceee9',
  maroon: '#6e1d2a',
  teal: '#1b6b6b',
};

const FABRIC_PRESETS = {
  cotton: { roughness: 0.88, metalness: 0.02 },
  denim: { roughness: 0.82, metalness: 0.04 },
  leather: { roughness: 0.34, metalness: 0.12 },
  fleece: { roughness: 0.94, metalness: 0.01 },
  silk: { roughness: 0.38, metalness: 0.14 },
  chino: { roughness: 0.78, metalness: 0.02 },
};

export function resolveColorHex(name, fallback = '#6b7280') {
  if (!name) return fallback;
  const key = String(name).trim().toLowerCase();
  if (COLOR_MAP[key]) return COLOR_MAP[key];
  for (const [token, hex] of Object.entries(COLOR_MAP)) {
    if (key.includes(token)) return hex;
  }
  return fallback;
}

/**
 * Convert a catalogue product object into a 3D garment specification.
 * @param {object} product
 */
export function buildGarmentSpec(product) {
  if (!product) return null;
  const cat = String(product.category ?? '').toLowerCase();
  const id = String(product.id ?? '').toLowerCase();
  const tags = Array.isArray(product.tags) ? product.tags.map((t) => String(t).toLowerCase()) : [];
  const colors = Array.isArray(product.colors) ? product.colors : [];

  const primaryColor = resolveColorHex(colors[0], '#5a6470');
  const secondaryColor = resolveColorHex(colors[1], primaryColor);

  let pattern = 'solid';
  if (tags.includes('stripes')) pattern = 'striped';
  else if (tags.includes('check')) pattern = 'check';
  else if (id.includes('contrast') || colors.length > 1) pattern = 'contrast-trim';

  let fabric = 'cotton';
  if (tags.includes('denim') || cat === 'jeans') fabric = 'denim';
  else if (tags.includes('leather-look') || id.includes('bomber')) fabric = 'leather';
  else if (tags.includes('fleece') || cat === 'hoodies') fabric = 'fleece';
  else if (tags.includes('silk')) fabric = 'silk';
  else if (cat === 'trousers') fabric = 'chino';

  const isBottom = cat === 'jeans' || cat === 'trousers';
  const isPolo = tags.includes('polo') || id.includes('polo');
  const isKurta = cat === 'traditional-wear' && (tags.includes('kurta') || id.includes('kurta'));
  const isNehru = cat === 'traditional-wear' && !isKurta;

  let silhouette = 'tee';
  if (isPolo) silhouette = 'polo';
  else if (cat === 'shirts') silhouette = 'shirt';
  else if (cat === 'jackets') silhouette = 'jacket';
  else if (cat === 'hoodies') silhouette = 'hoodie';
  else if (isKurta) silhouette = 'kurta';
  else if (isNehru) silhouette = 'vest';
  else if (cat === 'jeans') silhouette = 'jeans';
  else if (cat === 'trousers') silhouette = tags.includes('utility') || id.includes('jogger') ? 'jogger' : 'trousers';

  const slot = isBottom ? 'bottom' : 'top';
  const sleeveRatio =
    isBottom || isNehru ? 0 : cat === 't-shirts' || isPolo || tags.includes('short-sleeve') ? 0.38 : 0.94;
  const desc = String(product.description ?? '').toLowerCase();
  const hasRolledCuffs = sleeveRatio > 0.7 && (tags.includes('rolled') || desc.includes('rolled'));
  const lengthFactor = isKurta ? 1.46 : isNehru ? 1.12 : cat === 'jackets' || cat === 'hoodies' ? 1.06 : 1.0;
  const ease =
    tags.includes('oversized')
      ? 1.08
      : cat === 'jackets' || cat === 'hoodies'
        ? 1.07
        : isKurta || isNehru
          ? 1.04
          : cat === 'jeans' && (id.includes('skinny') || tags.includes('stretch'))
            ? 1.01
            : 1.02;

  return {
    id: product.id,
    name: product.name,
    modelUrl: product.tryOn?.model3d ?? `/media/models/${product.id}.glb`,
    slot,
    silhouette,
    primaryColor,
    secondaryColor,
    pattern,
    fabric,
    materialProps: FABRIC_PRESETS[fabric] ?? FABRIC_PRESETS.cotton,
    sleeveRatio,
    hasRolledCuffs,
    lengthFactor,
    ease,
    collarStyle:
      cat === 'hoodies'
        ? 'hood'
        : isKurta || isNehru
          ? 'mandarin'
          : cat === 'shirts' || isPolo
            ? 'collar'
            : cat === 'jackets'
              ? 'bomber'
              : 'crew',
    hasHood: cat === 'hoodies',
    hasButtons: cat === 'shirts' || isPolo || isNehru || isKurta,
    buttonCount: isPolo ? 3 : silhouette === 'kurta' ? 4 : 5,
    buttonColor: tags.includes('contrast-buttons') ? '#1a1b1e' : isPolo ? primaryColor : '#3b352d',
    hasZip: cat === 'jackets' || tags.includes('zip') || id.includes('zip'),
    hasPockets: cat === 'jackets' || cat === 'hoodies' || isBottom,
    hasChestPocket: isPolo || tags.includes('pocket'),
  };
}
