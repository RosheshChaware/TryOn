#!/usr/bin/env node
/**
 * End-to-end kiosk smoke test with Chromium's synthetic camera.
 *
 * Prereqs: backend on :4000 and frontend dev server on :5173, started with
 *   VITE_IDLE_TIMEOUT_MS=30000 VITE_IDLE_WARNING_MS=10000 (to test idle quickly)
 * Run:     node e2e/smoke.mjs [screenshotDir]
 * Requires Playwright + Chrome/Edge or bundled Chromium.
 *
 * Verifies local 3D engine readiness, camera lifecycle, reconnect, idle timeout,
 * and UI flows (paired with pose.mjs / tryon-3d.mjs for photo-based 3D try-on).
 */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { launchChromium } from './launchBrowser.mjs';

const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:5173';
const OUT = process.argv[2] ?? 'e2e/screenshots';
await mkdir(OUT, { recursive: true });

const results = [];
const check = async (name, fn) => {
  try {
    await fn();
    results.push(['PASS', name]);
  } catch (e) {
    results.push(['FAIL', name, e.message.replace(/\s+/g, ' ').slice(0, 180)]);
  }
};
const assert = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

// Record every stream the app opens so we can verify cleanup.
const trackStreams = () => {
  window.__streams = [];
  const orig = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async (c) => {
    const s = await orig(c);
    window.__streams.push(s);
    return s;
  };
};
const liveTracks = (page) =>
  page.evaluate(() => window.__streams.flatMap((s) => s.getTracks()).filter((t) => t.readyState === 'live').length);

const browser = await launchChromium({
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
});

const consoleErrors = [];
const newPage = async (viewport, init) => {
  const ctx = await browser.newContext({ viewport, permissions: ['camera'], deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
  await page.addInitScript(init ?? trackStreams);
  return page;
};

// ---------------------------------------------------------------- portrait
const page = await newPage({ width: 1080, height: 1920 });
await page.goto(BASE);

await check('idle screen renders with camera OFF', async () => {
  await page.getByRole('button', { name: /tap to start/i }).waitFor();
  assert((await page.evaluate(() => window.__streams.length)) === 0, 'camera opened on idle screen');
  await page.waitForTimeout(900); // entrance animation
  await page.screenshot({ path: path.join(OUT, '01-idle-portrait.png') });
});

await check('tap starts session + live camera', async () => {
  await page.getByRole('button', { name: /tap to start/i }).click();
  await page.getByText('Live camera', { exact: true }).waitFor({ timeout: 8000 });
  await page.waitForFunction(() => document.querySelector('video[aria-label="Live camera"]')?.videoWidth > 0, null, { timeout: 12000 });
  const w = await page.locator('video[aria-label="Live camera"]').evaluate((v) => v.videoWidth);
  assert(w > 0, 'video has no frames');
  assert((await liveTracks(page)) === 1, 'expected exactly one live track');
});

await check('requests model-native 1280x720 camera', async () => {
  const s = await page.evaluate(() => window.__streams[0].getVideoTracks()[0].getSettings());
  assert(s.width === 1280 && s.height === 720, `got ${s.width}x${s.height}`);
});

await check('local 3D engine is ready (no cloud/AI video)', async () => {
  await page.getByText('3D Ready', { exact: true }).waitFor();
  assert((await page.locator('video[aria-label="AI virtual try-on"]').count()) === 0, 'AI video element present');
  assert((await page.getByTestId('tryon-3d-canvas').count()) === 0, '3D canvas mounted without selection');
});

await check('catalogue loads 23 products', async () => {
  await page.getByText('23 pieces').waitFor();
  await page.waitForTimeout(800); // let card animations settle
  await page.screenshot({ path: path.join(OUT, '02-session-portrait.png') });
});

await check('category filter (Jeans → 3)', async () => {
  await page.getByRole('navigation', { name: /categories/i }).getByRole('button', { name: /^Jeans/ }).click();
  await page.getByText('3 pieces').waitFor();
  await page.getByRole('heading', { name: 'Jeans' }).waitFor();
  await page.getByRole('navigation', { name: /categories/i }).getByRole('button', { name: /^All/ }).click();
  await page.getByText('23 pieces').waitFor();
});

await check('search (navy hoodie → 1) and empty state', async () => {
  const box = page.getByRole('searchbox', { name: /search products/i });
  await box.fill('navy hoodie');
  await page.getByText('1 piece', { exact: true }).waitFor();
  await box.fill('zzzz');
  await page.getByText(/Nothing matches/).waitFor();
  await page.getByRole('button', { name: 'Show everything' }).click();
  await page.getByText('23 pieces').waitFor();
});

await check('select garment mounts 3D canvas + shows detail + selected state', async () => {
  const card = page.getByRole('button', { name: /Faux Leather Bomber/ });
  await card.click();
  assert((await card.getAttribute('aria-pressed')) === 'true', 'card not selected');
  await page.getByTestId('tryon-3d-canvas').waitFor({ timeout: 10000 });
  await page.getByTestId('tryon-3d-badge').waitFor({ timeout: 10000 });
  const box = await page.getByTestId('tryon-3d-canvas').boundingBox();
  assert(box && box.width > 0 && box.height > 0, '3D canvas has zero size');
  await page.getByRole('region', { name: 'Selected garment' }).getByText(/Showing 3D garment on the mirror/).waitFor({ timeout: 10000 });
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(OUT, '03-selected-portrait.png') });
});

await check('Reset Try-On clears selection and unmounts 3D canvas', async () => {
  await page.getByRole('button', { name: 'Reset Try-On' }).click();
  assert((await page.getByRole('region', { name: 'Selected garment' }).count()) === 0, 'detail still shown');
  assert(await page.getByRole('button', { name: 'Reset Try-On' }).isDisabled(), 'reset should be disabled');
  await page.waitForFunction(() => !document.querySelector('[data-testid="tryon-3d-canvas"]'));
});

await check('camera off releases tracks; on restarts', async () => {
  await page.getByRole('button', { name: 'Camera off', exact: true }).click();
  await page.getByText('Camera is off').waitFor();
  assert((await liveTracks(page)) === 0, 'tracks still live after camera off');
  await page.getByRole('button', { name: 'Camera on', exact: true }).click();
  await page.getByText('Live camera', { exact: true }).waitFor();
  assert((await liveTracks(page)) === 1, 'expected one live track');
});

await check('restart camera keeps exactly one live track', async () => {
  await page.getByRole('button', { name: 'Restart camera' }).click();
  await page.getByText('Live camera', { exact: true }).waitFor();
  await page.waitForTimeout(300);
  assert((await liveTracks(page)) === 1, `live tracks: ${await liveTracks(page)}`);
});

await check('camera disconnect is detected and recoverable', async () => {
  await page.evaluate(() => {
    const t = window.__streams.at(-1).getVideoTracks()[0];
    t.stop();
    t.dispatchEvent(new Event('ended'));
  });
  await page.getByText('Camera disconnected').waitFor();
  await page.screenshot({ path: path.join(OUT, '04-camera-disconnected.png') });
  await page.getByRole('button', { name: 'Retry' }).click();
  await page.getByText('Live camera', { exact: true }).waitFor();
});

await check('camera reconnects automatically after unplug and replug', async () => {
  await page.evaluate(() => {
    window.__origGetUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('Device unplugged', 'NotFoundError'));
    const t = window.__streams.at(-1).getVideoTracks()[0];
    t.stop();
    t.dispatchEvent(new Event('ended'));
  });
  await page.getByText('Camera disconnected').waitFor();
  await page.getByText('Reconnecting camera…').waitFor();
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = window.__origGetUserMedia;
    navigator.mediaDevices.dispatchEvent(new Event('devicechange'));
  });
  await page.getByText('Live camera', { exact: true }).waitFor({ timeout: 8000 });
  assert((await liveTracks(page)) === 1, 'expected exactly one live track after auto-reconnect');
});

await check('End Session returns home and releases camera', async () => {
  await page.getByRole('button', { name: /End Session/ }).click();
  await page.getByRole('button', { name: /tap to start/i }).waitFor();
  assert((await liveTracks(page)) === 0, 'camera still live after end');
});

await check('idle timeout: warning, then auto-end', async () => {
  await page.getByRole('button', { name: /tap to start/i }).click();
  await page.getByText('Live camera', { exact: true }).waitFor();
  await page.getByRole('alertdialog').waitFor({ timeout: 30000 });
  await page.screenshot({ path: path.join(OUT, '05-idle-warning.png') });
  await page.getByRole('button', { name: /still here/i }).click();
  assert((await page.getByRole('alertdialog').count()) === 0, 'warning not dismissed');
  await page.getByRole('alertdialog').waitFor({ timeout: 30000 });
  await page.getByRole('button', { name: /tap to start/i }).waitFor({ timeout: 15000 });
  assert((await liveTracks(page)) === 0, 'camera still live after idle end');
});

// --------------------------------------------------------------- landscape
const land = await newPage({ width: 1920, height: 1080 });
await land.goto(BASE);
await check('landscape layout renders side by side', async () => {
  await land.getByRole('button', { name: /tap to start/i }).click();
  await land.getByText('Live camera', { exact: true }).waitFor();
  await land.getByText('23 pieces').waitFor();
  await land.waitForTimeout(800);
  const m = await land.getByRole('region', { name: 'Live mirror' }).boundingBox();
  const c = await land.getByRole('region', { name: 'Clothing catalogue' }).boundingBox();
  assert(c.x > m.x + m.width - 1, 'catalogue is not to the right of the mirror');
  await land.screenshot({ path: path.join(OUT, '06-session-landscape.png') });
});

await check('no horizontal overflow at 1080x1920 / 1920x1080', async () => {
  for (const p of [page, land]) {
    const over = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    assert(!over, 'horizontal overflow');
  }
});

// ------------------------------------------------------------ camera denied
const denied = await newPage({ width: 1080, height: 1920 }, () => {
  navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));
});
await denied.goto(BASE);
await check('permission denied state', async () => {
  await denied.getByRole('button', { name: /tap to start/i }).click();
  await denied.getByText('Camera access is blocked').waitFor();
  await denied.screenshot({ path: path.join(OUT, '07-camera-denied.png') });
});

const noCam = await newPage({ width: 1080, height: 1920 }, () => {
  navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('Requested device not found', 'NotFoundError'));
});
await noCam.goto(BASE);
await check('no camera state', async () => {
  await noCam.getByRole('button', { name: /tap to start/i }).click();
  await noCam.getByText('No camera found').waitFor();
});

await browser.close();

const ignorable = (t) => /Failed to load resource.*(404|503)/.test(t);
const realErrors = consoleErrors.filter((t) => !ignorable(t));
results.push([realErrors.length ? 'FAIL' : 'PASS', 'no console errors', realErrors.slice(0, 3).join(' | ')]);

for (const [s, n, d] of results) console.log(`${s}  ${n}${d ? `  — ${d}` : ''}`);
const failed = results.filter((r) => r[0] === 'FAIL').length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
