/**
 * Native CCR (Compress-Cache-Retrieve) store.
 *
 * When the tool-output compressor shrinks a large result, it stashes the original
 * here keyed by a content hash, leaves a `<<ccr:HASH>>` marker in the compressed
 * text, and the agent can pull the original back via the `retrieve_output`
 * capability. No proxy sits in the LLM provider path; the store is just Redis
 * (shared across workers, TTL'd).
 *
 * Keys are per-org so retrieval can never cross tenants:
 *   lens:ccr:{orgId}:{hash}
 */

import IORedis from 'ioredis';

const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';
const KEY_PREFIX = 'lens:ccr:';
const DEFAULT_TTL_SECONDS = Number.parseInt(process.env.CCR_TTL_SECONDS ?? '', 10) || 60 * 60 * 24 * 7;

export interface CcrEntry {
    content: string;
    tokens: number;
    sourceTool: string | null;
    toolCallId?: string | null;
    createdAt?: string;
    originalChars?: number;
    previewChars?: number;
}

let connection: IORedis | null = null;
function redis(): IORedis {
    if (!connection) {
        connection = new IORedis(REDIS_URL, { maxRetriesPerRequest: null, lazyConnect: false });
    }
    return connection;
}

const keyFor = (orgId: string, hash: string) => `${KEY_PREFIX}${orgId}:${hash}`;

/** Store an original. Returns false on backend failure so the caller can use its fallback. */
export async function ccrPut(
    orgId: string,
    hash: string,
    entry: CcrEntry,
    ttlSeconds: number = DEFAULT_TTL_SECONDS,
): Promise<boolean> {
    try {
        await redis().set(keyFor(orgId, hash), JSON.stringify(entry), 'EX', ttlSeconds);
        return true;
    } catch (err) {
        console.warn('[CCR] put failed:', err);
        return false;
    }
}

/** Retrieve an original by hash, or null if absent/expired. */
export async function ccrGet(orgId: string, hash: string): Promise<CcrEntry | null> {
    const raw = await redis().get(keyFor(orgId, hash));
    if (!raw) return null;
    try {
        return JSON.parse(raw) as CcrEntry;
    } catch {
        return null;
    }
}
