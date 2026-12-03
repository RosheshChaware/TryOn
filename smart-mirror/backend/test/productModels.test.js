import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  inspectModelFile,
  validateModelAsset,
  exportProductModel,
  auditCatalogueModels,
  REQUIRED_TOP_BONES,
  REQUIRED_BOTTOM_BONES,
} from '../scripts/lib/product-models.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('3D garment GLB model validation and audit', () => {
  test('every product in shipped catalogue has a valid rigged GLB asset with normal maps', async () => {
    const report = await auditCatalogueModels(root);
    assert.equal(report.errorCount, 0, JSON.stringify(report.products.filter((p) => p.errors.length)));
    assert.equal(report.withModel3d, report.products.length);

    const catalogue = JSON.parse(await readFile(path.join(root, 'src/data/catalogue.json'), 'utf8'));
    const byId = Object.fromEntries(catalogue.products.map((p) => [p.id, p]));

    for (const entry of report.products) {
      assert.deepEqual(entry.warnings, [], `${entry.id}: ${entry.warnings}`);
      assert.equal(entry.model.format, 'glb');
      assert.ok(entry.model.triangleCount >= 1000, `${entry.id} too few tris`);
      assert.ok(entry.model.hasNormalMaps, `${entry.id} missing normal maps`);
      const isBottom = ['jeans', 'trousers'].includes(byId[entry.id].category);
      const required = isBottom ? REQUIRED_BOTTOM_BONES : REQUIRED_TOP_BONES;
      for (const bone of required) {
        assert.ok(entry.model.boneNames.includes(bone), `${entry.id} missing bone ${bone}`);
      }
    }
  });

  test('rejects invalid or truncated GLB files', async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'sm-glb-'));
    try {
      const badFile = path.join(tmp, 'bad.glb');
      await writeFile(badFile, Buffer.from('not-a-valid-glb-file-content'));
      await assert.rejects(inspectModelFile(badFile), /Unsupported GLB header|truncated/);

      const tinyGlb = path.join(tmp, 'empty.gltf');
      await writeFile(tinyGlb, JSON.stringify({ asset: { version: '2.0' }, meshes: [] }));
      const check = validateModelAsset(await inspectModelFile(tinyGlb));
      assert.equal(check.ok, false);
      assert.match(check.errors.join(), /no meshes/);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  test('exportProductModel copies valid GLB files cleanly', async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'sm-mod-'));
    try {
      const src = path.join(root, 'public/models/cotton-shirt-white.glb');
      const out = await exportProductModel(src, tmp, 'imported-shirt');
      assert.equal(path.basename(out.path), 'imported-shirt.glb');
      assert.ok(out.info.triangleCount > 5000);
      assert.deepEqual(out.warnings, []);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  test('auditCatalogueModels reports missing 3D model files', async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), 'sm-miss-'));
    try {
      await mkdir(path.join(tmp, 'src/data'), { recursive: true });
      await mkdir(path.join(tmp, 'public/models'), { recursive: true });
      await writeFile(
        path.join(tmp, 'src/data/catalogue.json'),
        JSON.stringify({
          products: [{ id: 'ghost', tryOn: { prompt: 'x', model3d: '/media/models/missing.glb' } }],
        }),
      );
      const report = await auditCatalogueModels(tmp);
      assert.equal(report.errorCount, 1);
      assert.match(report.products[0].errors[0], /3D model file missing/);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });
});
