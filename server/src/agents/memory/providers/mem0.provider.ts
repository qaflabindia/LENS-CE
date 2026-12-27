/**
 * Mem0MemoryProvider
 *
 * Mem0 — hybrid vector + graph memory with built-in LLM extraction.
 * https://docs.mem0.ai/api-reference
 *
 * Mem0 runs its own extraction pipeline when memories are added, so we
 * send the raw session digest and let Mem0 decide what to retain.
 * For prefetch, we do a semantic search against the org's memory pool.
 *
 * Scoping: all memories are tagged with agent_id = `lens-{orgId}` so
 * each organisation has an isolated memory space.
 */

import type { MemoryProvider, MemoryContext, MemoryEntry } from '../types.js';
import { buildSessionDigest } from '../extraction.service.js';

const MEM0_BASE = 'https://api.mem0.ai';
const PREFETCH_LIMIT = 10;

interface Mem0SearchResult {
    id: string;
    memory: string;
    score: number;
    metadata?: Record<string, unknown>;
}

export class Mem0MemoryProvider implements MemoryProvider {
    private readonly apiKey: string;

    constructor(config: Record<string, string>) {
        this.apiKey = config.apiKey ?? '';
    }

    private get headers() {
        return {
            'Content-Type': 'application/json',
            Authorization: `Token ${this.apiKey}`,
        };
    }

    private agentId(orgId: string) {
        return `lens-${orgId}`;
    }

    async prefetch(context: MemoryContext): Promise<MemoryEntry[]> {
        if (!this.apiKey) return [];

        const query = context.taskDescription ?? `org memory for ${context.orgId}`;

        try {
            const res = await fetch(`${MEM0_BASE}/v1/memories/search/`, {
                method: 'POST',
                headers: this.headers,
                body: JSON.stringify({
                    query,
                    agent_id: this.agentId(context.orgId),
                    limit: PREFETCH_LIMIT,
                }),
            });

            if (!res.ok) {
                console.warn(`[Memory:Mem0] search failed: ${res.status}`);
                return [];
            }

            const results = await res.json() as Mem0SearchResult[];

            return results.map((r) => ({
                id: r.id,
                type: 'SEMANTIC' as const,
                content: r.memory,
                confidence: Math.min(1, r.score),
            }));
        } catch (err) {
            console.warn('[Memory:Mem0] prefetch failed:', err);
            return [];
        }
    }

    async onSessionEnd(sessionId: string, context: MemoryContext): Promise<void> {
        if (!this.apiKey) return;

        try {
            const digest = await buildSessionDigest(sessionId);
            if (!digest) return;

            // Mem0 runs its own LLM-based extraction on add — send as a system message
            const res = await fetch(`${MEM0_BASE}/v1/memories/`, {
                method: 'POST',
                headers: this.headers,
                body: JSON.stringify({
                    messages: [{ role: 'system', content: digest }],
                    agent_id: this.agentId(context.orgId),
                    metadata: {
                        source: 'lens-agent-session',
                        session_id: sessionId,
                        agent_role: context.agentRole ?? 'UNKNOWN',
                    },
                }),
            });

            if (!res.ok) {
                const body = await res.text().catch(() => '');
                console.warn(`[Memory:Mem0] add failed: ${res.status} ${body}`);
            }
        } catch (err) {
            console.warn('[Memory:Mem0] onSessionEnd failed:', err);
        }
    }
}
