import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildGarmentSpec, resolveColorHex } from './garmentSpec.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const catalogue = JSON.parse(
  readFileSync(path.resolve(here, '../../../../backend/src/data/catalogue.json'), 'utf8'),
);

describe('garmentSpec', () => {
  test('maps every product in catalogue.json to a valid 3D garment specification', () => {
    expect(catalogue.products).toHaveLength(23);
    for (const product of catalogue.products) {
      const spec = buildGarmentSpec(product);
      expect(spec).not.toBeNull();
      expect(['top', 'bottom']).toContain(spec.slot);
      expect(spec.primaryColor).toMatch(/^#[0-9a-f]{6}$/i);
      expect(spec.lengthFactor).toBeGreaterThanOrEqual(1);
      expect(spec.ease).toBeGreaterThan(1);
    }
  });

  test('differentiates silhouettes, fabrics, sleeves, and details by category', () => {
    const byId = Object.fromEntries(catalogue.products.map((p) => [p.id, p]));

    const tee = buildGarmentSpec(byId['essential-crew-tee-red']);
    expect(tee.slot).toBe('top');
    expect(tee.sleeveRatio).toBeCloseTo(0.38, 2);
    expect(tee.collarStyle).toBe('crew');

    const bomber = buildGarmentSpec(byId['bomber-jacket-black']);
    expect(bomber.fabric).toBe('leather');
    expect(bomber.hasZip).toBe(true);
    expect(bomber.sleeveRatio).toBeGreaterThan(0.9);

    const hoodie = buildGarmentSpec(byId['pullover-hoodie-navy']);
    expect(hoodie.hasHood).toBe(true);
    expect(hoodie.fabric).toBe('fleece');

    const kurta = buildGarmentSpec(byId['cotton-kurta-white']);
    expect(kurta.silhouette).toBe('kurta');
    expect(kurta.lengthFactor).toBeGreaterThan(1.3);

    const nehru = buildGarmentSpec(byId['nehru-jacket-teal']);
    expect(nehru.silhouette).toBe('vest');
    expect(nehru.sleeveRatio).toBe(0);

    const jeans = buildGarmentSpec(byId['slim-jeans-indigo']);
    expect(jeans.slot).toBe('bottom');
    expect(jeans.fabric).toBe('denim');

    const polo = buildGarmentSpec(byId['polo-shirt-red']);
    expect(polo.silhouette).toBe('polo');
    expect(polo.collarStyle).toBe('collar');
    expect(polo.sleeveRatio).toBeCloseTo(0.38, 2);
    expect(polo.hasButtons).toBe(true);
    expect(polo.buttonCount).toBe(3);
    expect(polo.hasChestPocket).toBe(true);

    const whiteShirt = buildGarmentSpec(byId['cotton-shirt-white']);
    expect(whiteShirt.silhouette).toBe('shirt');
    expect(whiteShirt.primaryColor).toBe('#eceee9');
    expect(whiteShirt.buttonColor).toBe('#1a1b1e');
    expect(whiteShirt.hasChestPocket).toBe(true);
    expect(whiteShirt.sleeveRatio).toBeGreaterThan(0.9);
  });

  test('resolveColorHex resolves exact, partial, and fallback colors', () => {
    expect(resolveColorHex('Sky Blue')).toBe('#7db4e0');
    expect(resolveColorHex('Deep Charcoal')).toBe('#3c4047');
    expect(resolveColorHex('UnknownColor', '#112233')).toBe('#112233');
  });
});
