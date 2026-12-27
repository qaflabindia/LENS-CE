/**
 * QdrantMemoryProvider
 *
 * Cross-session semantic memory backed by a Qdrant vector collection. Part of the
 * pluggable memory layer — select via org.settings.memoryProvider = "qdrant".
 * Lives on the MEMORY layer and stays independent from provider request routing.
 *
 * Tenant isolation: one shared collection with an `orgId` payload field; every
 * search filters `must: orgId == <org>` — zero cross-tenant leakage.
 *
 * Data flow:
 *   onSessionEnd → buildSessionDigest → extractMemoriesFromDigest
 *               → embed texts → upsert points (payload: orgId, content, type, …)
 *   prefetch     → embed query → search top-K filtered by orgId → MemoryEntry[]
 *
 * Embeddings use any OpenAI-compatible /embeddings endpoint (default OpenAI), so
 * the provider stays aligned with the LENS provider-agnostic rule.
 *
 * Config keys (org.settings.memoryProviderConfig):
 *   qdrantUrl         — Qdrant REST URL (default: http://qdrant:6333)
 *   apiKey            — Qdrant API key (secret, optional; vaulted MEMORY_QDRANT_apiKey)
 *   openaiApiKey      — embeddings API key (secret; vaulted MEMORY_QDRANT_openaiApiKey)
 *   embeddingsBaseUrl — OpenAI-compatible base (default: https://api.openai.com/v1)
 *   embeddingModel    — default: text-embedding-3-small
 *   vectorSize        — embedding dims, must match the model (default: 1536)
 *   collection        — default: agent_memory
 *   topK              — default: 10
 */

import { createHash } from 'crypto';
import type { MemoryProvider, MemoryContext, MemoryEntry } from '../types.js';
import { buildSessionDigest, extractMemoriesFromDigest } from '../extraction.service.js';

const DEFAULT_QDRANT_URL = 'http://qdrant:6333';
const DEFAULT_EMBEDDINGS_BASE = 'https://api.openai.com/v1';
const DEFAULT_EMBEDDING_MODEL = 'text-embedding-3-small';
const DEFAULT_VECTOR_SIZE = 1536;
const DEFAULT_COLLECTION = 'agent_memory';
const DEFAULT_TOP_K = 10;

export class QdrantMemoryProvider implements MemoryProvider {
    private readonly qdrantUrl: string;
    private readonly apiKey: string;
    private readonly embeddingsApiKey: string;
    private readonly embeddingsBaseUrl: string;
    private readonly embeddingModel: string;
    private readonly vectorSize: number;
    private readonly collection: string;
    private readonly topK: number;

    constructor(config: Record<string, string>) {
        this.qdrantUrl = (config.qdrantUrl ?? DEFAULT_QDRANT_URL).replace(/\/$/, '');
        this.apiKey = config.apiKey ?? '';
        this.embeddingsApiKey = config.openaiApiKey ?? '';
        this.embeddingsBaseUrl = (config.embeddingsBaseUrl ?? DEFAULT_EMBEDDINGS_BASE).replace(/\/$/, '');
        this.embeddingModel = config.embeddingModel ?? DEFAULT_EMBEDDING_MODEL;
        this.vectorSize = config.vectorSize ? Number(config.vectorSize) : DEFAULT_VECTOR_SIZE;
        this.collection = config.collection ?? DEFAULT_COLLECTION;
        this.topK = config.topK ? Number(config.topK) : DEFAULT_TOP_K;
    }

    private ready(): boolean {
        return Boolean(this.qdrantUrl && this.embeddingsApiKey);
    }

    private qdrantHeaders(): Record<string, string> {
        const headers: Record<string, string> = { 'content-type': 'application/json' };
        if (this.apiKey) headers['api-key'] = this.apiKey;
        return headers;
    }

    private async embed(texts: string[]): Promise<number[][]> {
        const res = await fetch(`${this.embeddingsBaseUrl}/embeddings`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', authorization: `Bearer ${this.embeddingsApiKey}` },
            body: JSON.stringify({ model: this.embeddingModel, input: texts }),
        });
        if (!res.ok) throw new Error(`embeddings ${res.status}: ${await res.text()}`);
        const json = (await res.json()) as { data: { embedding: number[] }[] };
        return json.data.map((d) => d.embedding);
    }

    /** Create the collection if it does not exist (idempotent). */
    private async ensureCollection(): Promise<void> {
        const exists = await fetch(`${this.qdrantUrl}/collections/${this.collection}`, { headers: this.qdrantHeaders() });
        if (exists.ok) return;
        const created = await fetch(`${this.qdrantUrl}/collections/${this.collection}`, {
            method: 'PUT',
            headers: this.qdrantHeaders(),
            body: JSON.stringify({ vectors: { size: this.vectorSize, distance: 'Cosine' } }),
        });
        // 409 = created concurrently by another worker — fine.
        if (!created.ok && created.status !== 409) {
            throw new Error(`create collection ${created.status}: ${await created.text()}`);
        }
    }

    async prefetch(context: MemoryContext): Promise<MemoryEntry[]> {
        if (!this.ready()) return [];
        const query = context.taskDescription ?? `org context for ${context.orgId}`;
        try {
            await this.ensureCollection();
            const [vector] = await this.embed([query]);
            const res = await fetch(`${this.qdrantUrl}/collections/${this.collection}/points/search`, {
                method: 'POST',
                headers: this.qdrantHeaders(),
                body: JSON.stringify({
                    vector,
                    limit: this.topK,
                    with_payload: true,
                    filter: { must: [{ key: 'orgId', match: { value: context.orgId } }] },
                }),
            });
            if (!res.ok) {
                console.warn(`[Memory:Qdrant] search failed: ${res.status}`);
                return [];
            }
            const json = (await res.json()) as {
                result: { id: string | number; score: number; payload: Record<string, unknown> }[];
            };
            return json.result.map((p) => ({
                id: String(p.id),
                type: mapType(p.payload?.memoryType as string),
                content: String(p.payload?.content ?? ''),
                confidence: Math.min(1, Math.max(0, p.score ?? 0.8)),
            }));
        } catch (err) {
            console.warn('[Memory:Qdrant] prefetch failed:', err);
            return [];
        }
    }

    async onSessionEnd(sessionId: string, context: MemoryContext): Promise<void> {
        if (!this.ready()) return;
        try {
            const digest = await buildSessionDigest(sessionId);
            if (!digest) return;

            const extracted = await extractMemoriesFromDigest(context.orgId, digest);
            if (!extracted.length) return;

            await this.ensureCollection();
            const vectors = await this.embed(extracted.map((m) => m.content));

            const points = extracted.map((m, i) => ({
                id: pointId(context.orgId, m.content),
                vector: vectors[i],
                payload: {
                    orgId: context.orgId,
                    content: m.content,
                    memoryType: m.type,
                    confidence: m.confidence,
                    agentRole: context.agentRole ?? null,
                    sourceSession: sessionId,
                },
            }));

            const res = await fetch(`${this.qdrantUrl}/collections/${this.collection}/points?wait=true`, {
                method: 'PUT',
                headers: this.qdrantHeaders(),
                body: JSON.stringify({ points }),
            });
            if (!res.ok) {
                console.warn(`[Memory:Qdrant] upsert failed: ${res.status}: ${await res.text()}`);
                return;
            }
            console.log(`[Memory:Qdrant] Stored ${points.length} memory vectors for org ${context.orgId}`);
        } catch (err) {
            console.warn('[Memory:Qdrant] onSessionEnd failed:', err);
        }
    }
}

function mapType(raw: string): MemoryEntry['type'] {
    const t = (raw ?? '').toUpperCase();
    if (t === 'PROCEDURAL') return 'PROCEDURAL';
    if (t === 'EPISODIC') return 'EPISODIC';
    return 'SEMANTIC';
}

// Qdrant point IDs must be uint64 or UUID. Derive a deterministic UUID from
// org+content so re-storing the same learning updates in place, not duplicates.
function pointId(orgId: string, content: string): string {
    const hex = createHash('sha256').update(`${orgId}:${content.trim().toLowerCase()}`).digest('hex');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}
