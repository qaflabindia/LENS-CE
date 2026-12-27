/**
 * LlamaIndexMemoryProvider
 *
 * Cross-session semantic memory backed by LlamaIndex's PGVectorStore
 * (pgvector extension in PostgreSQL).
 *
 * Tenant isolation: each org is stored as a separate LlamaIndex "collection"
 * within the shared `agent_memory_vectors` table. All queries include a
 * WHERE collection = $orgId clause — zero cross-tenant leakage.
 *
 * Data flow:
 *   onSessionEnd → extract learnings from session
 *               → batch-embed texts via text-embedding-ada-002
 *               → vectorStore.add(nodes) into collection = orgId
 *
 *   prefetch     → embed query
 *               → vectorStore.query({ queryEmbedding, similarityTopK })
 *               → return top-N as MemoryEntry[]
 *
 * The PGVectorStore lazily creates the pg.Client on first use and
 * automatically runs CREATE EXTENSION IF NOT EXISTS vector plus table
 * and index setup — no separate bootstrap step needed.
 *
 * Config keys (from org.settings.memoryProviderConfig):
 *   openaiApiKey   — OpenAI API key for text-embedding-ada-002
 *   postgresUrl    — Postgres connection string (defaults to DATABASE_URL)
 *   tableName      — optional, default: "agent_memory_vectors"
 *   embeddingModel — optional, default: "text-embedding-ada-002"
 *   topK           — optional, default: 10
 */

import { createHash } from 'crypto';
import type { MemoryProvider, MemoryContext, MemoryEntry } from '../types.js';
import { buildSessionDigest, extractMemoriesFromDigest } from '../extraction.service.js';

const DEFAULT_TABLE = 'agent_memory_vectors';
const DEFAULT_EMBEDDING_MODEL = 'text-embedding-ada-002';
const EMBEDDING_DIMS = 1536;
const DEFAULT_TOP_K = 10;

export class LlamaIndexMemoryProvider implements MemoryProvider {
    private readonly openaiApiKey: string;
    private readonly postgresUrl: string;
    private readonly tableName: string;
    private readonly embeddingModel: string;
    private readonly topK: number;

    constructor(config: Record<string, string>) {
        this.openaiApiKey = config.openaiApiKey ?? '';
        this.postgresUrl = config.postgresUrl ?? process.env.DATABASE_URL ?? '';
        this.tableName = config.tableName ?? DEFAULT_TABLE;
        this.embeddingModel = config.embeddingModel ?? DEFAULT_EMBEDDING_MODEL;
        this.topK = config.topK ? Number(config.topK) : DEFAULT_TOP_K;
    }

    private ready(): boolean {
        return Boolean(this.openaiApiKey && this.postgresUrl);
    }

    /**
     * Build a PGVectorStore scoped to the given org collection.
     * Uses embedModel on the vectorStore instance (not global Settings).
     */
    private async buildStore(orgId: string) {
        const { PGVectorStore } = await import('@llamaindex/postgres');
        const { OpenAIEmbedding } = await import('@llamaindex/openai');

        const embedModel = new OpenAIEmbedding({
            model: this.embeddingModel,
            apiKey: this.openaiApiKey,
        });

        // Pass embedModel via constructor so PGVectorStore.embedModel is set —
        // avoids mutating the module-level Settings object.
        const vectorStore = new (PGVectorStore as any)({
            clientConfig: { connectionString: this.postgresUrl },
            tableName: this.tableName,
            dimensions: EMBEDDING_DIMS,
            embedModel,
        });

        vectorStore.setCollection(orgId);
        return { vectorStore, embedModel };
    }

    async prefetch(context: MemoryContext): Promise<MemoryEntry[]> {
        if (!this.ready()) return [];

        const query = context.taskDescription ?? `org context for ${context.orgId}`;

        try {
            const { vectorStore, embedModel } = await this.buildStore(context.orgId);
            const queryEmbedding = await embedModel.getQueryEmbedding(query as any);

            const result = await (vectorStore as any).query({
                queryEmbedding,
                similarityTopK: this.topK,
            });

            return (result.nodes as any[]).map((node: any, i: number) => ({
                id: node.id_ as string,
                type: mapType(node.metadata?.memoryType as string),
                content: node.text as string,
                confidence: Math.min(1, Math.max(0, result.similarities?.[i] ?? 0.8)),
            }));
        } catch (err) {
            console.warn('[Memory:LlamaIndex] prefetch failed:', err);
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

            const { TextNode } = await import('llamaindex');
            const { vectorStore, embedModel } = await this.buildStore(context.orgId);

            // Batch-embed all memory texts
            const texts = extracted.map((m) => m.content);
            const embeddings = await embedModel.getTextEmbeddingsBatch(texts);

            const nodes = extracted.map((m, i) => {
                const key = createHash('sha256')
                    .update(m.content.trim().toLowerCase())
                    .digest('hex')
                    .slice(0, 16);

                const node = new TextNode({
                    text: m.content,
                    id_: `${context.orgId}-${key}`,
                    metadata: {
                        memoryType: m.type,
                        confidence: m.confidence,
                        agentRole: context.agentRole ?? null,
                        sourceSession: sessionId,
                    },
                });
                node.embedding = embeddings[i];
                return node;
            });

            await (vectorStore as any).add(nodes);

            console.log(`[Memory:LlamaIndex] Stored ${nodes.length} memory vectors for org ${context.orgId}`);
        } catch (err) {
            console.warn('[Memory:LlamaIndex] onSessionEnd failed:', err);
        }
    }
}

function mapType(raw: string): MemoryEntry['type'] {
    const t = (raw ?? '').toUpperCase();
    if (t === 'PROCEDURAL') return 'PROCEDURAL';
    if (t === 'EPISODIC') return 'EPISODIC';
    return 'SEMANTIC';
}
