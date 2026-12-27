import type { AppConfig } from '../types/index.js';

function env(key: string, fallback?: string): string {
  const val = process.env[key] ?? fallback;
  if (!val) throw new Error(`Missing required environment variable: ${key}`);
  return val;
}

export const config: AppConfig = {
  port: parseInt(process.env.PORT ?? '4001', 10),
  nodeEnv: process.env.NODE_ENV ?? 'development',
  databaseUrl: env('DATABASE_URL'),
  jwtSecret: env('JWT_SECRET'),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '7d',
  adminJwtSecret: env('ADMIN_JWT_SECRET'),
  adminJwtExpiresIn: process.env.ADMIN_JWT_EXPIRES_IN ?? '8h',
  bcryptRounds: parseInt(process.env.BCRYPT_ROUNDS ?? '12', 10),
  rateLimitWindowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS ?? '60000', 10),
  rateLimitMax: parseInt(process.env.RATE_LIMIT_MAX ?? '100', 10),
  ingestReplayWindowSeconds: parseInt(
    process.env.INGEST_REPLAY_WINDOW_SECONDS ?? '300',
    10,
  ),
  baseUrl: process.env.BASE_URL ?? 'http://localhost:4001',
};
