import rateLimit from 'express-rate-limit';
import RedisStore from 'rate-limit-redis';
import Redis from 'ioredis';
import type { Request } from 'express';

/**
 * Strict, always-on rate limiter for auth-sensitive endpoints — login, OTP
 * request/verify, password reset, self-signup verify. These must never rely
 * on the generic /api/ limiter (server/src/app.ts): that one is sized for
 * ordinary business traffic (RATE_LIMIT_MAX defaults to 10000/15min) and is
 * disabled entirely outside NODE_ENV=production, so it provides no real
 * brute-force protection against 6-digit OTPs or password guessing.
 */

let store: InstanceType<typeof RedisStore> | undefined;

if (process.env.NODE_ENV === 'production' && process.env.REDIS_URL) {
    try {
        const redisClient = new Redis(process.env.REDIS_URL);
        store = new RedisStore({
            // @ts-expect-error - ioredis compatibility
            sendCommand: (...args: string[]) => redisClient.call(...args),
            prefix: 'lens-auth-rl:',
        });
    } catch {
        console.warn('⚠️  Redis auth rate limiter initialization failed. Falling back to Memory.');
    }
}

function authRateLimitKey(req: Request): string {
    const body = req.body as Record<string, unknown> | undefined;
    const identifier = typeof body?.email === 'string'
        ? body.email.trim().toLowerCase()
        : typeof body?.phone === 'string'
            ? body.phone.trim()
            : '';
    return identifier ? `${req.ip}:${identifier}` : String(req.ip);
}

export const authRateLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { status: 'error', message: 'Too many attempts. Please try again in a few minutes.' },
    store,
    keyGenerator: authRateLimitKey,
});
