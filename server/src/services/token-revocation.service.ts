import crypto from 'crypto';
import Redis from 'ioredis';

const REDIS_KEY_PREFIX = 'lens:auth:revoked-refresh:';

export class TokenRevocationService {
    private static redisClient: Redis | null = null;
    private static redisInitAttempted = false;
    private static readonly memoryRevocations = new Map<string, number>();

    private static getRedisClient(): Redis | null {
        if (this.redisInitAttempted) {
            return this.redisClient;
        }

        this.redisInitAttempted = true;
        const redisUrl = process.env.REDIS_URL;
        if (!redisUrl) {
            return null;
        }

        try {
            const client = new Redis(redisUrl, {
                lazyConnect: true,
                maxRetriesPerRequest: 1,
                enableOfflineQueue: false,
            });
            client.on('error', () => undefined);
            void client.connect().catch(() => undefined);
            this.redisClient = client;
        } catch {
            this.redisClient = null;
        }

        return this.redisClient;
    }

    private static hashToken(token: string): string {
        return crypto.createHash('sha256').update(token).digest('hex');
    }

    private static buildRedisKey(tokenHash: string): string {
        return `${REDIS_KEY_PREFIX}${tokenHash}`;
    }

    private static pruneMemoryStore(nowMs: number) {
        for (const [tokenHash, expiresAtMs] of this.memoryRevocations.entries()) {
            if (expiresAtMs <= nowMs) {
                this.memoryRevocations.delete(tokenHash);
            }
        }
    }

    static async revokeRefreshToken(token: string, expiresAtEpochSeconds: number): Promise<void> {
        const expiresAtMs = expiresAtEpochSeconds * 1000;
        const nowMs = Date.now();
        if (!Number.isFinite(expiresAtMs) || expiresAtMs <= nowMs) {
            return;
        }

        const tokenHash = this.hashToken(token);
        const ttlSeconds = Math.max(1, Math.ceil((expiresAtMs - nowMs) / 1000));
        const redisClient = this.getRedisClient();

        if (redisClient) {
            try {
                await redisClient.set(this.buildRedisKey(tokenHash), '1', 'EX', ttlSeconds);
                return;
            } catch {
                // Fall through to in-memory revocation cache.
            }
        }

        this.pruneMemoryStore(nowMs);
        this.memoryRevocations.set(tokenHash, expiresAtMs);
    }

    static async isRefreshTokenRevoked(token: string): Promise<boolean> {
        const tokenHash = this.hashToken(token);
        const redisClient = this.getRedisClient();

        if (redisClient) {
            try {
                const exists = await redisClient.exists(this.buildRedisKey(tokenHash));
                if (exists > 0) {
                    return true;
                }
            } catch {
                // Fall through to in-memory cache.
            }
        }

        const nowMs = Date.now();
        this.pruneMemoryStore(nowMs);
        const expiresAtMs = this.memoryRevocations.get(tokenHash);
        return typeof expiresAtMs === 'number' && expiresAtMs > nowMs;
    }
}

