#!/usr/bin/env node
/**
 * Generates stylised SVG garment illustrations for the SAMPLE catalogue.
 *
 * These are catalogue-card artwork only. They are deliberately NOT used as
 * try-on reference images (Decart expects real garment photos: JPEG/PNG/WebP,
 * >=512px, plain background). Replace them with real product photography —
 * set `image` and `tryOn.referenceImage` in src/data/catalogue.json.
 *
 *   node scripts/generate-product-art.mjs
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'public/products');

const PALETTE = {
  White: '#ecebe6', Olive: '#6b6f3f', Navy: '#1f2b4a', Ecru: '#e9e1cf', 'Sky Blue': '#a9c4de',
  Sand: '#cdb894', Red: '#9e2b2b', Black: '#1d1d1f', Indigo: '#28365c', 'Light Blue': '#8fa9c6',
  Khaki: '#b9a57e', Charcoal: '#3d3f44', 'Mid Blue': '#4f6f99', Brown: '#5a3524',
  'Heather Grey': '#9a9b9e', Cream: '#ece3d0', Maroon: '#5e1a26', Teal: '#1f5a5c',
};

// Silhouettes on a 400x500 canvas.
const SHAPES = {
  tee: 'M150 92 Q200 122 250 92 L322 118 L362 196 L314 214 L298 182 L300 420 Q200 432 100 420 L102 182 L86 214 L38 196 L78 118 Z',
  longsleeve: 'M150 86 L250 86 L326 112 L360 382 L318 390 L300 196 L302 432 Q200 442 98 432 L100 196 L82 390 L40 382 L74 112 Z',
  pants: 'M122 72 L278 72 L302 452 L216 452 L200 176 L184 452 L98 452 Z',
  kurta: 'M156 70 L244 70 L322 98 L356 362 L316 370 L296 186 L316 472 Q200 484 84 472 L104 186 L84 370 L44 362 L78 98 Z',
  vest: 'M150 80 L182 80 L200 140 L218 80 L250 80 L296 112 L284 200 L302 430 Q200 442 98 430 L116 200 L104 112 Z',
};

const CATEGORY_SHAPE = {
  't-shirts': 'tee', shirts: 'longsleeve', jeans: 'pants', trousers: 'pants',
  jackets: 'longsleeve', hoodies: 'longsleeve', 'traditional-wear': 'kurta',
};

const detailFor = (p, ink) => {
  const s = `stroke="${ink}" stroke-opacity="0.35" fill="none" stroke-width="2"`;
  switch (p.category) {
    case 't-shirts':
      return `<path d="M168 100 Q200 128 232 100" ${s}/>`;
    case 'shirts':
      return `<path d="M160 86 L200 124 L240 86" ${s}/><path d="M200 124 L200 432" ${s}/>` +
        [160, 210, 260, 310, 360].map((y) => `<circle cx="207" cy="${y}" r="3" fill="${ink}" fill-opacity="0.4"/>`).join('');
    case 'jeans':
    case 'trousers':
      return `<path d="M122 96 L278 96" ${s}/><path d="M140 100 Q160 140 178 104" ${s}/><path d="M260 100 Q240 140 222 104" ${s}/><path d="M200 96 L200 176" ${s}/>` +
        (p.category === 'jeans' ? `<path d="M110 200 L118 448 M290 200 L282 448" stroke="#d9a650" stroke-opacity="0.45" stroke-width="1.5" stroke-dasharray="4 4"/>` : '') +
        (p.id.startsWith('cargo') ? `<rect x="106" y="236" width="44" height="58" rx="5" ${s}/><rect x="250" y="236" width="44" height="58" rx="5" ${s}/>` : '');
    case 'jackets':
      return `<path d="M200 96 L200 436" ${s}/><path d="M150 86 L176 150 L200 110 L224 150 L250 86" ${s}/>` +
        `<path d="M98 410 L302 410" ${s}/>`;
    case 'hoodies':
      return `<path d="M150 86 Q130 30 200 22 Q270 30 250 86 Q200 112 150 86 Z" fill="${ink}" fill-opacity="0.12"/>` +
        `<path d="M150 86 Q130 30 200 22 Q270 30 250 86" ${s}/>` +
        (p.id.startsWith('zip') ? `<path d="M200 106 L200 436" ${s}/>` : `<path d="M140 300 L260 300 L278 380 L122 380 Z" ${s}/>`) +
        `<path d="M188 100 L186 160 M212 100 L214 160" ${s}/>`;
    case 'traditional-wear':
      return p.id.startsWith('nehru')
        ? `<path d="M200 140 L200 436" ${s}/>` + [180, 230, 280, 330, 380].map((y) => `<circle cx="207" cy="${y}" r="3.5" fill="#d4b062" fill-opacity="0.9"/>`).join('') +
          `<path d="M128 300 L162 296 M238 296 L272 300" ${s}/>`
        : `<path d="M180 70 Q200 80 220 70 L220 78 Q200 88 180 78 Z" fill="${ink}" fill-opacity="0.2"/><path d="M200 82 L200 190" ${s}/>` +
          [110, 140, 170].map((y) => `<circle cx="206" cy="${y}" r="3" fill="${p.colors[0] === 'Maroon' ? '#d4b062' : ink}" fill-opacity="0.6"/>`).join('') +
          (p.colors[0] === 'White' ? [[160, 150], [240, 150], [170, 210], [230, 210], [200, 250]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="7" ${s}/>`).join('') : '');
    default:
      return '';
  }
};

function svgFor(p) {
  const base = PALETTE[p.colors[0]] ?? '#888';
  const second = PALETTE[p.colors[1]];
  const shapeKey = p.id.startsWith('nehru') ? 'vest' : CATEGORY_SHAPE[p.category];
  const d = SHAPES[shapeKey];
  const light = ['#ecebe6', '#e9e1cf', '#ece3d0', '#a9c4de', '#cdb894', '#b9a57e'].includes(base);
  const ink = light ? '#1b1b1d' : '#f4f1ea';

  let pattern = '';
  let fill = base;
  if (p.tags.includes('stripes') && second) {
    pattern = `<pattern id="pt" width="400" height="28" patternUnits="userSpaceOnUse"><rect width="400" height="28" fill="${second}"/><rect width="400" height="11" fill="${base}"/></pattern>`;
    fill = 'url(#pt)';
  } else if (p.tags.includes('check') && second) {
    pattern = `<pattern id="pt" width="56" height="56" patternUnits="userSpaceOnUse"><rect width="56" height="56" fill="${base}"/><rect width="28" height="56" fill="${second}" fill-opacity="0.55"/><rect width="56" height="28" fill="${second}" fill-opacity="0.55"/></pattern>`;
    fill = 'url(#pt)';
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 500" role="img" aria-label="${p.name} illustration">
<defs>
${pattern}
<linearGradient id="shade" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.18"/><stop offset="0.55" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.28"/></linearGradient>
<filter id="sh" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="14" stdDeviation="14" flood-color="#000" flood-opacity="0.35"/></filter>
</defs>
<g filter="url(#sh)"><path d="${d}" fill="${fill}"/></g>
<path d="${d}" fill="url(#shade)"/>
${detailFor(p, ink)}
</svg>
`;
}

const catalogue = JSON.parse(await readFile(path.join(root, 'src/data/catalogue.json'), 'utf8'));
await mkdir(outDir, { recursive: true });
// Only products that still use an illustration (no real photo yet).
const illustrated = catalogue.products.filter((p) => p.image?.endsWith('.svg'));
for (const p of illustrated) {
  await writeFile(path.join(outDir, `${p.id}.svg`), svgFor(p));
}
console.log(`Generated ${illustrated.length} illustrations in ${path.relative(process.cwd(), outDir)}`);
