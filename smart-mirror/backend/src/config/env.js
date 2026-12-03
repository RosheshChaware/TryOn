/**
 * Centralised, validated configuration.
 */
import { z } from 'zod';

const csv = (value) =>
  String(value ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

const intInRange = (min, max, fallback) =>
  z.coerce.number().int().min(min).max(max).default(fallback);

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  HOST: z.string().trim().min(1).default('127.0.0.1'),
  PORT: intInRange(1, 65535, 4000),
  STORE_NAME: z.string().trim().min(1).max(60).default('Smart Mirror'),

  // Comma-separated list of browser origins allowed to call the API.
  ALLOWED_ORIGINS: z.string().default('http://localhost:5173,http://127.0.0.1:5173'),

  // Serve the built frontend (frontend/dist) from this server — handy for a
  // single-process kiosk install.
  SERVE_FRONTEND: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
});

/**
 * Parse an env-like object into a frozen config. Throws with a readable
 * message when configuration is invalid (fail fast at boot).
 */
export function loadConfig(source = process.env) {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${details}`);
  }
  const env = parsed.data;

  return Object.freeze({
    env: env.NODE_ENV,
    isProduction: env.NODE_ENV === 'production',
    host: env.HOST,
    port: env.PORT,
    storeName: env.STORE_NAME,
    allowedOrigins: Object.freeze([
      ...new Set([
        ...csv(env.ALLOWED_ORIGINS),
        ...(env.SERVE_FRONTEND === true ? [`http://localhost:${env.PORT}`, `http://127.0.0.1:${env.PORT}`] : []),
      ]),
    ]),
    serveFrontend: env.SERVE_FRONTEND,
  });
}
