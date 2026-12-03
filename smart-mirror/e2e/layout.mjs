#!/usr/bin/env node
/**
 * Mirror framing across screen sizes and camera aspect ratios (real Chromium,
 * synthetic camera). Verifies the whole camera frame is visible (object-fit
 * contain, nothing cropped), a blurred fill sits behind it, the framing guide
 * stays inside the visible picture, and nothing overflows horizontally.
 *
 * Run via `npm run e2e` (or BASE_URL=http://127.0.0.1:5173 node e2e/layout.mjs).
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
    results.push(['FAIL', name, e.message.split('\n')[0]]);
  }
};
const assert = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

const VIEWPORTS = [
  { name: '1080x1920 portrait 43-55"', width: 1080, height: 1920 },
  { name: '768x1366 small portrait', width: 768, height: 1366 },
  { name: '1920x1080 landscape', width: 1920, height: 1080 },
  { name: '1366x768 small landscape', width: 1366, height: 768 },
];
const CAMERAS = [
  { name: '16:9', width: 1280, height: 720 },
  { name: '4:3', width: 640, height: 480 },
  { name: '1:1', width: 720, height: 720 },
  { name: '9:16 (rotated camera)', width: 720, height: 1280 },
];

const browser = await launchChromium({
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
});
const consoleErrors = [];

for (const vp of VIEWPORTS) {
  for (const cam of CAMERAS) {
    // Only screenshot the default camera for every screen, plus all cameras on the main portrait screen.
    const shoot = cam.name === '16:9' || vp.width === 1080;
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, permissions: ['camera'], deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
    page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
    // Force the synthetic camera to this aspect ratio.
    await page.addInitScript(({ width, height }) => {
      const orig = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = (c) =>
        orig({ ...c, video: { ...(typeof c.video === 'object' ? c.video : {}), width: { exact: width }, height: { exact: height } } });
    }, cam);
    await page.goto(BASE);

    await check(`${vp.name} · camera ${cam.name}: whole frame visible, guide inside`, async () => {
      await page.getByRole('button', { name: /tap to start/i }).click();
      await page.getByText('Live camera', { exact: true }).waitFor({ timeout: 8000 });
      await page.waitForFunction(() => document.querySelector('video[aria-label="Live camera"]')?.videoWidth > 0);
      await page.waitForTimeout(400);

      const m = await page.evaluate(() => {
        const stage = document.querySelector('section[aria-label="Live mirror"]');
        const v = stage.querySelector('video[aria-label="Live camera"]');
        const backdrop = stage.querySelector('video[aria-hidden="true"]');
        const guide = stage.querySelector('[data-testid="framing-guide"]');
        const r = (el) => el && el.getBoundingClientRect().toJSON();
        return {
          fit: stage.dataset.fit,
          objectFit: getComputedStyle(v).objectFit,
          vw: v.videoWidth,
          vh: v.videoHeight,
          box: r(v),
          stage: r(stage),
          backdrop: Boolean(backdrop && backdrop.srcObject),
          guide: r(guide),
          overflowX: document.documentElement.scrollWidth > window.innerWidth,
        };
      });

      assert(m.vw === cam.width && m.vh === cam.height, `camera is ${m.vw}x${m.vh}, expected ${cam.width}x${cam.height}`);
      assert(m.fit === 'contain' && m.objectFit === 'contain', `fit=${m.fit} object-fit=${m.objectFit}`);
      assert(m.backdrop, 'blurred background fill missing');
      assert(!m.overflowX, 'horizontal overflow');
      // Rendered picture rect for object-fit: contain inside the video element box.
      const s = Math.min(m.box.width / m.vw, m.box.height / m.vh);
      const pic = { x: m.box.x + (m.box.width - m.vw * s) / 2, y: m.box.y + (m.box.height - m.vh * s) / 2, w: m.vw * s, h: m.vh * s };
      const inside = (a, b) => a.x >= b.x - 1 && a.y >= b.y - 1 && a.x + a.w <= b.x + b.w + 1 && a.y + a.h <= b.y + b.h + 1;
      assert(inside(pic, { x: m.stage.x, y: m.stage.y, w: m.stage.width, h: m.stage.height }), 'picture exceeds the stage (cropped)');
      assert(pic.w >= m.stage.width - 2 || pic.h >= m.stage.height - 2, 'picture does not use the available stage size');
      assert(m.guide, 'framing guide missing');
      assert(inside({ x: m.guide.x, y: m.guide.y, w: m.guide.width, h: m.guide.height }, pic), 'framing guide extends outside the visible picture');

      if (shoot) {
        const file = `layout-${vp.width}x${vp.height}-cam-${cam.width}x${cam.height}.png`;
        await page.screenshot({ path: path.join(OUT, file) });
      }
    });
    await ctx.close();
  }
}

await browser.close();

const realErrors = consoleErrors.filter((t) => !/Failed to load resource.*(404|503)/.test(t));
results.push([realErrors.length ? 'FAIL' : 'PASS', 'no console errors', realErrors.slice(0, 3).join(' | ')]);
for (const [s, n, d] of results) console.log(`${s}  ${n}${d ? `  — ${d}` : ''}`);
const failed = results.filter((r) => r[0] === 'FAIL').length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
