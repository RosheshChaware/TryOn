#!/usr/bin/env node
/**
 * Real body detection in real Chromium: a photo of a person is fed in as the
 * camera (Chromium's --use-file-for-fake-video-capture), MediaPipe Pose runs
 * locally in the page, and we check the guidance shown on screen.
 *
 * Fixture: pose.jpg from the TensorFlow.js models repository (Apache-2.0):
 *   https://github.com/tensorflow/tfjs-models/blob/master/pose-detection/test_data/pose.jpg
 * It is downloaded once into e2e/.cache (not shipped with the app). If it
 * can't be downloaded (offline), this suite reports SKIPPED rather than pass.
 */
import { mkdir, writeFile, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChromium } from './launchBrowser.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:5173';
const OUT = process.argv[2] ?? path.join(here, 'screenshots');
const CACHE = path.join(here, '.cache');
const FIXTURE_URL = 'https://raw.githubusercontent.com/tensorflow/tfjs-models/master/pose-detection/test_data/pose.jpg';
const W = 1280;
const H = 720;
await mkdir(OUT, { recursive: true });
await mkdir(CACHE, { recursive: true });

const results = [];
const check = async (name, fn) => {
  try {
    await fn();
    results.push(['PASS', name]);
  } catch (e) {
    results.push(['FAIL', name, e.message.split('\n')[0]]);
  }
};
const assert = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
const exists = (p) => access(p).then(() => true, () => false);

// ---------------------------------------------------------------- fixture
const localFixture = path.join(here, 'fixtures', 'pose.jpg');
const cachedFixture = path.join(CACHE, 'pose.jpg');
let jpg = (await exists(localFixture)) ? localFixture : cachedFixture;
if (!(await exists(jpg))) {
  try {
    const res = await fetch(FIXTURE_URL, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    await writeFile(cachedFixture, Buffer.from(await res.arrayBuffer()));
    jpg = cachedFixture;
  } catch (e) {
    console.log(`SKIPPED  body detection E2E: could not download the test photo (${e.message}).`);
    process.exit(0);
  }
}

// Scenes: where the 1000x667 photo is drawn on the 1280x720 "camera" frame.
// The person stands at roughly x 245–755, y 235–640 in the photo.
const SCENES = [
  { id: 'good', expect: 'good', draw: { sx: 0, sy: 0, sw: 1000, sh: 667, dx: 126, dy: 18, dw: 1027, dh: 684 } },
  // Head to mid-thigh fills the frame: feet out of view → too close.
  { id: 'too-close', expect: 'step-back', draw: { sx: 190, sy: 215, sw: 620, sh: 349, dx: 0, dy: 0, dw: W, dh: H } },
  // Person far left of the raw camera image = right side of the mirrored screen.
  { id: 'off-centre', expect: 'move-left', draw: { sx: 0, sy: 0, sw: 1000, sh: 667, dx: -330, dy: 18, dw: 1027, dh: 684 } },
  // Only sky and sea.
  { id: 'empty', expect: 'no-person', draw: { sx: 600, sy: 0, sw: 400, sh: 225, dx: 0, dy: 0, dw: W, dh: H } },
];

// Render scenes to raw I420 frames with the browser's canvas, then write .y4m files.
const helper = await launchChromium();
const hp = await helper.newPage();
const dataUrl = `data:image/jpeg;base64,${(await import('node:fs')).readFileSync(jpg).toString('base64')}`;
for (const scene of SCENES) {
  scene.file = path.join(CACHE, `pose-${scene.id}.y4m`);
  if (await exists(scene.file)) continue;
  const yuv = await hp.evaluate(
    async ({ src, d, W, H }) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const c = new OffscreenCanvas(W, H);
      const g = c.getContext('2d');
      g.fillStyle = '#c9b48f'; // sand
      g.fillRect(0, 0, W, H);
      g.drawImage(img, d.sx, d.sy, d.sw, d.sh, d.dx, d.dy, d.dw, d.dh);
      const px = g.getImageData(0, 0, W, H).data;
      const Y = new Uint8Array(W * H);
      const U = new Uint8Array((W / 2) * (H / 2));
      const V = new Uint8Array((W / 2) * (H / 2));
      for (let y = 0; y < H; y += 1) {
        for (let x = 0; x < W; x += 1) {
          const i = (y * W + x) * 4;
          const [r, gg, b] = [px[i], px[i + 1], px[i + 2]];
          Y[y * W + x] = Math.max(0, Math.min(255, 0.299 * r + 0.587 * gg + 0.114 * b));
          if (y % 2 === 0 && x % 2 === 0) {
            const j = (y / 2) * (W / 2) + x / 2;
            U[j] = Math.max(0, Math.min(255, 128 - 0.168736 * r - 0.331264 * gg + 0.5 * b));
            V[j] = Math.max(0, Math.min(255, 128 + 0.5 * r - 0.418688 * gg - 0.081312 * b));
          }
        }
      }
      const all = new Uint8Array(Y.length + U.length + V.length);
      all.set(Y);
      all.set(U, Y.length);
      all.set(V, Y.length + U.length);
      let s = '';
      for (let k = 0; k < all.length; k += 0x8000) s += String.fromCharCode(...all.subarray(k, k + 0x8000));
      return btoa(s);
    },
    { src: dataUrl, d: scene.draw, W, H },
  );
  const frame = Buffer.from(yuv, 'base64');
  const header = Buffer.from(`YUV4MPEG2 W${W} H${H} F30:1 Ip A1:1 C420jpeg\n`);
  const tag = Buffer.from('FRAME\n');
  await writeFile(scene.file, Buffer.concat([header, tag, frame, tag, frame]));
}
await helper.close();

// ---------------------------------------------------------------- scenes
for (const scene of SCENES) {
  const browser = await launchChromium({
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-video-capture=${scene.file}`,
      '--autoplay-policy=no-user-gesture-required',
    ],
  });
  const ctx = await browser.newContext({ viewport: { width: 1080, height: 1920 }, permissions: ['camera'], deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const foreign = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (!['127.0.0.1', 'localhost'].includes(u.hostname) && !u.protocol.startsWith('data') && !u.protocol.startsWith('blob')) foreign.push(r.url());
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto(BASE);
  await check(`photo "${scene.id}" → guidance "${scene.expect}"`, async () => {
    await page.getByRole('button', { name: /tap to start/i }).click();
    await page.getByText('Live camera', { exact: true }).waitFor({ timeout: 10000 });
    await page.waitForSelector('section[data-body-detection="active"]', { timeout: 30000 });
    const chip = page.getByTestId('body-guidance');
    await page.waitForFunction(
      (want) => document.querySelector('[data-testid="body-guidance"]')?.dataset.state === want,
      scene.expect,
      { timeout: 20000 },
    ).catch(async () => {
      const got = (await chip.count()) ? await chip.getAttribute('data-state') : 'none';
      throw new Error(`expected ${scene.expect}, got ${got}`);
    });
    const tone = await page.getByTestId('framing-guide').getAttribute('data-tone');
    assert(tone === (scene.expect === 'good' ? 'good' : 'warn'), `framing guide tone ${tone}`);
    await page.screenshot({ path: path.join(OUT, `pose-${scene.id}.png`) });
  });
  await check(`photo "${scene.id}": detection ran locally (no external requests, no errors)`, async () => {
    assert(foreign.length === 0, `external requests: ${foreign.slice(0, 3).join(', ')}`);
    assert(errors.length === 0, errors[0]);
  });
  if (scene.id === 'good') {
    await check('photo "good" with 35 s idle → no warning (presence keeps session alive)', async () => {
      await page.waitForTimeout(35_000);
      assert((await page.getByRole('alertdialog').count()) === 0, 'idle warning appeared while person present');
      await page.getByText('Live camera', { exact: true }).waitFor();
    });
  }
  if (scene.id === 'empty') {
    await check('photo "empty" → idle warning appears when no person is present', async () => {
      await page.getByRole('alertdialog').waitFor({ timeout: 30_000 });
    });
  }
  await browser.close();
}

// ---------------------------------------------------------------- fallback
{
  const browser = await launchChromium({
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
  });
  const page = await (await browser.newContext({ viewport: { width: 1080, height: 1920 }, permissions: ['camera'] })).newPage();
  await page.route(/\/(mediapipe|models)\//, (r) => r.abort());
  await page.goto(BASE);
  await check('model files missing → static guide, no guidance chip, camera keeps working', async () => {
    await page.getByRole('button', { name: /tap to start/i }).click();
    await page.getByText('Live camera', { exact: true }).waitFor({ timeout: 20000 }).catch(async (e) => {
      const txt = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 220)).catch(() => '');
      throw new Error(`${e.message.split('\n')[0]} [body: ${txt}]`);
    });
    await page.waitForSelector('section[data-body-detection="unavailable"]', { timeout: 25000 });
    assert((await page.getByTestId('body-guidance').count()) === 0, 'guidance chip shown without detection');
    assert((await page.getByTestId('framing-guide').getAttribute('data-tone')) === 'neutral', 'guide not neutral');
    await page.waitForFunction(() => document.querySelector('video[aria-label="Live camera"]')?.videoWidth > 0, null, { timeout: 5000 });
    const w = await page.locator('video[aria-label="Live camera"]').evaluate((v) => v.videoWidth);
    assert(w > 0, 'camera stopped');
  });
  await browser.close();
}

for (const [s, n, d] of results) console.log(`${s}  ${n}${d ? `  — ${d}` : ''}`);
const failed = results.filter((r) => r[0] === 'FAIL').length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
