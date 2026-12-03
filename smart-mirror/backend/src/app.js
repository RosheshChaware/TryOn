/**
 * Express application factory. Dependencies are injected so tests can supply
 * their own repository without touching disk/network.
 */
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { createApiRouter } from './routes/index.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const PUBLIC_DIR = path.resolve(here, '../public');
export const FRONTEND_DIST = path.resolve(here, '../../frontend/dist');

export function createApp({ config, productRepository }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 'loopback');

  app.use(
    helmet({
      // Local-only CSP: no external cloud APIs or WebRTC servers required.
      contentSecurityPolicy: config.serveFrontend
        ? {
            directives: {
              defaultSrc: ["'self'"],
              connectSrc: ["'self'", 'blob:'],
              scriptSrc: ["'self'", "'wasm-unsafe-eval'"], // MediaPipe Tasks Vision runs as WebAssembly
              workerSrc: ["'self'", 'blob:'],
              frameAncestors: ["'none'"],
              // Kiosks commonly run on plain http://localhost; don't force https.
              upgradeInsecureRequests: null,
              imgSrc: ["'self'", 'data:', 'blob:'],
              mediaSrc: ["'self'", 'blob:'],
              styleSrc: ["'self'", "'unsafe-inline'"],
              fontSrc: ["'self'", 'data:'],
            },
          }
        : false,
      crossOriginResourcePolicy: { policy: 'same-site' },
    }),
  );

  app.use(
    cors({
      origin: (origin, cb) => cb(null, !origin || config.allowedOrigins.includes(origin)),
      methods: ['GET', 'POST'],
      maxAge: 600,
    }),
  );
  app.use(express.json({ limit: '10kb' }));

  app.use('/media', express.static(PUBLIC_DIR, { maxAge: '1d', fallthrough: false, index: false }));
  app.use('/api', createApiRouter({ config, productRepository }));

  if (config.serveFrontend && existsSync(FRONTEND_DIST)) {
    app.use(express.static(FRONTEND_DIST, { index: 'index.html', maxAge: '1h' }));
    app.get(/^(?!\/api|\/media).*/, (_req, res) => res.sendFile(path.join(FRONTEND_DIST, 'index.html')));
  }

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
