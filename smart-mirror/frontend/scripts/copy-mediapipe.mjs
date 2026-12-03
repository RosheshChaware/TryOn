#!/usr/bin/env node
/**
 * Copies the @mediapipe/tasks-vision WASM runtime from node_modules into
 * public/mediapipe/wasm and verifies the vendored PoseLandmarker model file
 * (SHA-256) so body detection runs fully offline from the kiosk's own server.
 * Runs automatically before `dev` and `build`.
 * Cross-platform (Windows/macOS/Linux): pure Node, no shell commands.
 */
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const wasmSrc = path.dirname(require.resolve('@mediapipe/tasks-vision/vision_wasm_internal.js'));
const wasmDest = path.join(here, '..', 'public', 'mediapipe', 'wasm');
const legacyPoseDest = path.join(here, '..', 'public', 'mediapipe', 'pose');

export const WASM_FILES = [
  'vision_wasm_internal.js',
  'vision_wasm_internal.wasm',
  'vision_wasm_module_internal.js',
  'vision_wasm_module_internal.wasm',
];

export const MODEL_FILE = path.join(here, '..', 'public', 'models', 'pose_landmarker_lite.task');
export const MODEL_SHA256 = '59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a';

// Remove legacy @mediapipe/pose copied files so production builds do not ship unused assets.
await rm(legacyPoseDest, { recursive: true, force: true });

await mkdir(wasmDest, { recursive: true });
let copied = 0;
for (const f of WASM_FILES) {
  const from = path.join(wasmSrc, f);
  const to = path.join(wasmDest, f);
  const [a, b] = await Promise.all([stat(from), stat(to).catch(() => null)]);
  if (b && b.size === a.size && b.mtimeMs >= a.mtimeMs) continue;
  await copyFile(from, to);
  copied += 1;
}

const modelBytes = await readFile(MODEL_FILE).catch(() => null);
if (!modelBytes) {
  throw new Error(`Missing PoseLandmarker model at ${MODEL_FILE}`);
}
const digest = createHash('sha256').update(modelBytes).digest('hex');
if (digest !== MODEL_SHA256) {
  throw new Error(`PoseLandmarker model SHA-256 mismatch: expected ${MODEL_SHA256}, got ${digest}`);
}

console.log(
  `[mediapipe] tasks-vision wasm ready in public/mediapipe/wasm (${copied} copied, ${WASM_FILES.length - copied} up to date); model sha256 verified`,
);
