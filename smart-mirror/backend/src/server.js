import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { loadConfig } from './config/env.js';
import { existsSync } from 'node:fs';
import { createApp, FRONTEND_DIST } from './app.js';
import { createJsonProductRepository } from './repositories/jsonProductRepository.js';

const here = path.dirname(fileURLToPath(import.meta.url));

// Load backend/.env regardless of the current directory (works on every OS / Node version).
dotenv.config({ path: path.join(here, '../.env'), quiet: true });

// `npm run start:kiosk` passes --kiosk: serve the built UI from this server.
if (process.argv.includes('--kiosk')) process.env.SERVE_FRONTEND = 'true';

async function main() {
  const config = loadConfig();
  if (config.serveFrontend && !existsSync(FRONTEND_DIST)) {
    console.warn('[smart-mirror] SERVE_FRONTEND is on but frontend/dist is missing — run `npm run build` first.');
  }
  const productRepository = await createJsonProductRepository(path.join(here, 'data/catalogue.json'));

  const app = createApp({ config, productRepository });
  const server = app.listen(config.port, config.host, () => {
    const urlHost = config.host === '127.0.0.1' || config.host === '0.0.0.0' ? 'localhost' : config.host;
    console.log(`[smart-mirror] API listening on http://${urlHost}:${config.port} (host ${config.host})`);
    if (config.serveFrontend) console.log(`[smart-mirror] Kiosk UI: http://${urlHost}:${config.port}`);
    console.log('[smart-mirror] Try-on engine: local 3D (Three.js + MediaPipe Pose & Segmentation, offline)');
  });

  const shutdown = (signal) => {
    console.log(`[smart-mirror] ${signal} received, shutting down`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 5000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error(err.message ?? err);
  process.exit(1);
});
