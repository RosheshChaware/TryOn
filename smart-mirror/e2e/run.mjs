#!/usr/bin/env node
/**
 * One-command browser E2E (Windows / macOS / Linux):
 *   1. smoke.mjs    — UI flows, camera lifecycle & 3D canvas mounting
 *   2. layout.mjs   — mirror framing at several screen sizes & camera aspect ratios
 *   3. pose.mjs     — local MediaPipe PoseLandmarker guidance using a photo fixture
 *   4. tryon-3d.mjs — local Three.js/WebGL 3D garment alignment & pixel rendering
 *
 * Uses spare ports (API 4100, UI 5174) so it does not clash with `npm run dev`.
 * Processes are spawned without a shell so they are cleaned up on every OS.
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const API_PORT = 4100;
const UI_PORT = 5174;
const UI = `http://127.0.0.1:${UI_PORT}`;
const shots = path.join(root, 'e2e', 'screenshots');
mkdirSync(shots, { recursive: true });

const children = new Set();
function start(name, args, cwd, env = {}) {
  const child = spawn(process.execPath, args, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  child.stdout.on('data', (d) => (log += d));
  child.stderr.on('data', (d) => (log += d));
  child.log = () => log;
  child.name = name;
  children.add(child);
  child.on('exit', () => children.delete(child));
  return child;
}
const stop = async (child) => {
  if (!child || child.exitCode !== null) return;
  const done = new Promise((r) => child.once('exit', r));
  child.kill();
  await done;
};
const cleanup = () => children.forEach((c) => c.kill());
process.on('exit', cleanup);
process.on('SIGINT', () => process.exit(130));

async function waitFor(url, timeoutMs = 30_000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

const backendEnv = (extra) => ({
  PORT: String(API_PORT),
  NODE_ENV: 'development',
  ALLOWED_ORIGINS: `http://127.0.0.1:${UI_PORT},http://localhost:${UI_PORT}`,
  ...extra,
});
const startBackend = (extra = {}) => start('api', ['src/server.js'], path.join(root, 'backend'), backendEnv(extra));

const run = (script, args = []) =>
  new Promise((resolve) => {
    const c = spawn(process.execPath, [path.join(root, 'e2e', script), ...args], {
      cwd: root,
      env: { ...process.env, BASE_URL: UI },
      stdio: 'inherit',
    });
    c.on('exit', (code) => resolve(code === 0));
  });

// Body-detection model files are copied from node_modules (normally by `predev`).
await new Promise((resolve, reject) => {
  const c = spawn(process.execPath, [path.join(root, 'frontend/scripts/copy-mediapipe.mjs')], { stdio: 'inherit' });
  c.on('exit', (code) => (code === 0 ? resolve() : reject(new Error('copy-mediapipe failed'))));
});

let api = startBackend();
const web = start(
  'web',
  [path.join(root, 'frontend/node_modules/vite/bin/vite.js'), '--port', String(UI_PORT), '--strictPort', '--host', '127.0.0.1', '--bypass-lock'],
  path.join(root, 'frontend'),
  { VITE_API_PROXY_TARGET: `http://127.0.0.1:${API_PORT}`, VITE_IDLE_TIMEOUT_MS: '30000', VITE_IDLE_WARNING_MS: '10000' },
);

let passed = false;
try {
  await waitFor(`http://127.0.0.1:${API_PORT}/api/health`);
  await waitFor(UI);

  console.log('\n=== 1/4  UI flows (local 3D engine ready) ===');
  const smoke = await run('smoke.mjs', [shots]);

  console.log('\n=== 2/4  Mirror framing: screen sizes x camera aspect ratios ===');
  const layout = await run('layout.mjs', [shots]);

  console.log('\n=== 3/4  Body detection (MediaPipe Pose, local) with a real photo as camera ===');
  const pose = await run('pose.mjs', [shots]);

  console.log('\n=== 4/4  Local 3D Virtual Try-On (Three.js/WebGL + MediaPipe) ===');
  const tryon3d = await run('tryon-3d.mjs', [shots]);

  passed = smoke && layout && pose && tryon3d;
  console.log(`\nE2E ${passed ? 'PASSED' : 'FAILED'} — screenshots in e2e/screenshots/`);
} catch (e) {
  console.error(e.message);
  for (const c of [api, web]) console.error(`--- ${c.name} log ---\n${c.log().slice(-2000)}`);
} finally {
  await Promise.all([stop(api), stop(web)]);
}
process.exit(passed ? 0 : 1);
