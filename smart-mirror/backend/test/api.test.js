import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { loadConfig } from '../src/config/env.js';
import { createApp } from '../src/app.js';
import { createJsonProductRepository } from '../src/repositories/jsonProductRepository.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const CATALOGUE = path.join(here, '../src/data/catalogue.json');
const ORIGIN = 'http://localhost:5173';

const baseEnv = { NODE_ENV: 'test', ALLOWED_ORIGINS: ORIGIN };

async function buildApp(envOverrides = {}) {
  const config = loadConfig({ ...baseEnv, ...envOverrides });
  const productRepository = await createJsonProductRepository(CATALOGUE);
  return createApp({ config, productRepository });
}

describe('system endpoints', () => {
  let app;
  before(async () => { app = await buildApp(); });

  test('GET /api/health returns ok', async () => {
    const res = await request(app).get('/api/health').expect(200);
    assert.equal(res.body.status, 'ok');
  });

  test('GET /api/config reports local 3D try-on engine and local-only privacy', async () => {
    const res = await request(app).get('/api/config').expect(200);
    assert.equal(res.body.tryOn.engine, 'local-3d');
    assert.equal(res.body.tryOn.configured, true);
    assert.equal(res.body.tryOn.offline, true);
    assert.equal(res.body.privacy.recordsVideo, false);
    assert.equal(res.body.privacy.cloudProcessing, false);
    assert.ok(!JSON.stringify(res.body).toLowerCase().includes('decart'));
    assert.ok(!JSON.stringify(res.body).toLowerCase().includes('apikey'));
  });

  test('invalid env fails fast', () => {
    assert.throws(() => loadConfig({ ...baseEnv, PORT: '99999' }), /PORT/);
  });

  test('unknown route and removed /api/ai/token -> 404 JSON', async () => {
    const res = await request(app).get('/api/nope').expect(404);
    assert.equal(res.body.error.code, 'NOT_FOUND');
    await request(app).post('/api/ai/token').set('Origin', ORIGIN).expect(404);
  });

  test('security headers are set', async () => {
    const res = await request(app).get('/api/health');
    assert.equal(res.headers['x-powered-by'], undefined);
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
  });
});

describe('catalogue endpoints', () => {
  let app;
  before(async () => { app = await buildApp(); });

  test('GET /api/categories lists the 7 categories with counts', async () => {
    const res = await request(app).get('/api/categories').expect(200);
    assert.deepEqual(
      res.body.items.map((c) => c.slug),
      ['t-shirts', 'shirts', 'jeans', 'trousers', 'jackets', 'hoodies', 'traditional-wear'],
    );
    assert.ok(res.body.items.every((c) => c.count > 0));
  });

  test('GET /api/products returns all products', async () => {
    const res = await request(app).get('/api/products').expect(200);
    assert.equal(res.body.total, 23);
    assert.ok(res.body.items[0].tryOn.prompt);
  });

  test('filter by category', async () => {
    const res = await request(app).get('/api/products?category=jeans').expect(200);
    assert.equal(res.body.total, 3);
    assert.ok(res.body.items.every((p) => p.category === 'jeans'));
  });

  test('search is case/accent-insensitive and multi-term', async () => {
    const res = await request(app).get('/api/products?q=NAVY%20hoodie').expect(200);
    assert.deepEqual(res.body.items.map((p) => p.id), ['pullover-hoodie-navy']);
  });

  test('pagination', async () => {
    const res = await request(app).get('/api/products?limit=5&offset=20').expect(200);
    assert.equal(res.body.items.length, 3);
  });

  test('rejects invalid query params', async () => {
    await request(app).get('/api/products?limit=0').expect(400);
    await request(app).get('/api/products?category=../etc').expect(400);
    const res = await request(app).get('/api/products?evil=1').expect(400);
    assert.equal(res.body.error.code, 'BAD_REQUEST');
  });

  test('GET /api/products/:id', async () => {
    const res = await request(app).get('/api/products/chino-stone').expect(200);
    assert.equal(res.body.name, 'Straight Chino');
    assert.equal(res.body.tryOn.referenceImage, '/media/products/chino-stone-ref.jpg');
    await request(app).get('/api/products/does-not-exist').expect(404);
    await request(app).get('/api/products/BAD%20ID!').expect(400);
  });

  test('product images are served', async () => {
    const photo = await request(app).get('/media/products/chino-stone.webp').expect(200);
    assert.match(photo.headers['content-type'], /image\/webp/);
    const ref = await request(app).get('/media/products/chino-stone-ref.jpg').expect(200);
    assert.match(ref.headers['content-type'], /image\/jpeg/);
    const glb = await request(app).get('/media/models/cotton-shirt-white.glb').expect(200);
    assert.match(glb.headers['content-type'], /gltf-binary/);
    assert.ok(Number(glb.headers['content-length']) > 10000);
    const art = await request(app).get('/media/products/nehru-jacket-teal.svg').expect(200);
    assert.match(art.headers['content-type'], /svg/);
    const traversal = await request(app).get('/media/../src/config/env.js');
    assert.ok([403, 404].includes(traversal.status), `traversal returned ${traversal.status}`);
    assert.ok(!traversal.text.includes('loadConfig'));
    await request(app).get('/media/products/missing.svg').expect(404);
  });
});

describe('single-process kiosk mode (SERVE_FRONTEND=true)', () => {
  test('sends a strictly local CSP with no external hosts', async () => {
    const app = await buildApp({ SERVE_FRONTEND: 'true' });
    const csp = (await request(app).get('/api/health')).headers['content-security-policy'];
    assert.match(csp, /connect-src 'self' blob:/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.doesNotMatch(csp, /upgrade-insecure-requests/);
    assert.doesNotMatch(csp, /connect-src[^;]*\b(https:|wss:|http:)/);
    // Scripts from self only; WebAssembly allowed for local body detection, no eval.
    assert.match(csp, /script-src 'self' 'wasm-unsafe-eval'(;|$)/);
    assert.doesNotMatch(csp, /'unsafe-eval'/);
  });
});

describe('catalogue validation', () => {
  test('rejects malformed catalogue files', async () => {
    const { writeFile, mkdtemp } = await import('node:fs/promises');
    const os = await import('node:os');
    const dir = await mkdtemp(path.join(os.tmpdir(), 'cat-'));
    const file = path.join(dir, 'bad.json');
    await writeFile(file, JSON.stringify({
      categories: [{ slug: 'shirts', label: 'Shirts' }],
      products: [{ id: 'x', name: 'X', category: 'socks', price: { amount: 1, currency: 'INR' }, tryOn: { prompt: 'Substitute the top' } }],
    }));
    await assert.rejects(createJsonProductRepository(file), /unknown category/);
  });
});

describe('config', () => {
  test('default host is 127.0.0.1 and can be overridden', () => {
    assert.equal(loadConfig(baseEnv).host, '127.0.0.1');
    assert.equal(loadConfig({ ...baseEnv, HOST: '0.0.0.0' }).host, '0.0.0.0');
    assert.throws(() => loadConfig({ ...baseEnv, HOST: '   ' }), /HOST/);
  });

  test('kiosk mode auto-allows its own origin', () => {
    const cfg = loadConfig({ ...baseEnv, SERVE_FRONTEND: 'true', PORT: '4000' });
    assert.ok(cfg.allowedOrigins.includes('http://localhost:4000'));
    assert.ok(cfg.allowedOrigins.includes(ORIGIN));
    assert.ok(!loadConfig(baseEnv).allowedOrigins.includes('http://localhost:4000'));
  });
});
