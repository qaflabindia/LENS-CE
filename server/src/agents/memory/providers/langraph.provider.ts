/**
 * LangGraphMemoryProvider
 *
 * Uses the LangGraph Platform's namespaced Store API for cross-session,
 * cross-thread persistent memory.
 * https://langchain-ai.github.io/langgraph/reference/store/
 *
 * Each org gets an isolated namespace: ["lens", orgId, "agent-memory"]
 * Each extracted learning is stored as an item with a content-hash key
 * so re-insertion of the same fact is idempotent.
 *
 * Prefetch uses the Store's semantic search endpoint (requires
 * an embedding model to be configured on the LangGraph Platform deployment).
 *
 * Config: apiKey (LangSmith key), projectName, baseUrl (default: LangGraph Cloud)
 */

import { createHash } from 'crypto';
import type { MemoryProvider, MemoryContext, MemoryEntry } from '../types.js';
import { buildSessionDigest, extractMemoriesFromDigest } from '../extraction.service.js';

const DEFAULT_BASE = 'https://api.smith.langchain.com';
const SEARCH_LIMIT = 10;

interface LangGraphStoreItem {
    namespace: string[];
    key: string;
    value: Record<string, unknown>;
    created_at?: string;
    updated_at?: string;
}

interface LangGraphSearchResponse {
    items: LangGraphStoreItem[];
}

export class LangGraphMemoryProvider implements MemoryProvider {
    private readonly baseUrl: string;
    private readonly apiKey: string;

    constructor(config: Record<string, string>) {
        this.baseUrl = (config.baseUrl ?? DEFAULT_BASE).replace(/\/$/, '');
        this.apiKey = config.apiKey ?? '';
    }

    private get headers() {
        return {
            'Content-Type': 'application/json',
            'X-Api-Key': this.apiKey,
        };
    }

    private namespace(orgId: string): string[] {
        return ['lens', orgId, 'agent-memory'];
    }

    /** Stable deterministic key so duplicate memories overwrite instead of stack */
    private itemKey(content: string): string {
        return createHash('sha256').update(content.trim().toLowerCase()).digest('hex').slice(0, 16);
    }

    async prefetch(context: MemoryContext): Promise<MemoryEntry[]> {
        if (!this.apiKey) return [];

        const query = context.taskDescription ?? `agent context for ${context.orgId}`;

        try {
            const res = await fetch(`${this.baseUrl}/store/items/search`, {
                method: 'POST',
                headers: this.headers,
                body: JSON.stringify({
                    namespace_prefix: this.namespace(context.orgId),
                    query,
                    limit: SEARCH_LIMIT,
                    filter: context.agentRole
                        ? { agent_role: context.agentRole }
                        : undefined,
                }),
            });

            if (!res.ok) {
                console.warn(`[Memory:LangGraph] search failed: ${res.status}`);
                return [];
            }

            const data = await res.json() as LangGraphSearchResponse;

            return (data.items ?? [])
                .filter((item) => typeof item.value?.content === 'string')
                .map((item) => ({
                    id: item.key,
                    type: this.mapType(item.value.type as string),
                    content: item.value.content as string,
                    confidence: (item.value.confidence as number) ?? 1.0,
                }));
        } catch (err) {
            console.warn('[Memory:LangGraph] prefetch failed:', err);
            return [];
        }
    }

    async onSessionEnd(sessionId: string, context: MemoryContext): Promise<void> {
        if (!this.apiKey) return;

        try {
            const digest = await buildSessionDigest(sessionId);
            if (!digest) return;

            const extracted = await extractMemoriesFromDigest(context.orgId, digest);
            if (!extracted.length) return;

            await Promise.all(
                extracted.map((m) => {
                    const key = this.itemKey(m.content);
                    return fetch(`${this.baseUrl}/store/items`, {
                        method: 'PUT',
                        headers: this.headers,
                        body: JSON.stringify({
                            namespace: this.namespace(context.orgId),
                            key,
                            value: {
                                content: m.content,
                                type: m.type,
                                confidence: m.confidence,
                                agent_role: context.agentRole ?? null,
                                source_session: sessionId,
                                origin: 'lens',
                            },
                        }),
                    }).then((res) => {
                        if (!res.ok) res.text().then((b) => console.warn(`[Memory:LangGraph] put failed: ${res.status} ${b}`));
                    });
                }),
            );
        } catch (err) {
            console.warn('[Memory:LangGraph] onSessionEnd failed:', err);
        }
    }

    private mapType(raw: string): MemoryEntry['type'] {
        const t = raw?.toUpperCase() ?? '';
        if (t === 'PROCEDURAL') return 'PROCEDURAL';
        if (t === 'EPISODIC') return 'EPISODIC';
        return 'SEMANTIC';
    }
}
