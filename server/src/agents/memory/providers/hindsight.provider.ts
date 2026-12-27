/**
 * HindsightMemoryProvider
 *
 * Hindsight — retrospective memory optimised for agentic post-mortem learning.
 * Stores scored observations from agent sessions and retrieves them ranked by
 * relevance and recency.
 *
 * REST API contract (configure baseUrl to your Hindsight deployment):
 *
 *   POST   /v1/memories          — store one memory entry
 *   GET    /v1/memories/search   — semantic/keyword search
 *   DELETE /v1/memories/:id      — remove a memory
 *
 * Request/response shapes follow Hindsight's documented schema.
 * Config: apiKey, projectId, baseUrl
 */

import type { MemoryProvider, MemoryContext, MemoryEntry } from '../types.js';
import { buildSessionDigest, extractMemoriesFromDigest } from '../extraction.service.js';

const SEARCH_LIMIT = 10;

interface HindsightSearchResult {
    id: string;
    content: string;
    score: number;
    memory_type: string;
    metadata?: Record<string, unknown>;
}

export class HindsightMemoryProvider implements MemoryProvider {
    private readonly baseUrl: string;
    private readonly apiKey: string;
    private readonly projectId: string;

    constructor(config: Record<string, string>) {
        this.baseUrl = (config.baseUrl ?? '').replace(/\/$/, '');
        this.apiKey = config.apiKey ?? '';
        this.projectId = config.projectId ?? '';
    }

    private get headers() {
        return {
            'Content-Type': 'application/json',
            'X-Api-Key': this.apiKey,
            ...(this.projectId ? { 'X-Project-Id': this.projectId } : {}),
        };
    }

    async prefetch(context: MemoryContext): Promise<MemoryEntry[]> {
        if (!this.baseUrl || !this.apiKey) return [];

        const query = context.taskDescription ?? `org context for ${context.orgId}`;

        try {
            const url = new URL(`${this.baseUrl}/v1/memories/search`);
            url.searchParams.set('query', query);
            url.searchParams.set('agent_id', context.orgId);
            if (context.agentRole) url.searchParams.set('role', context.agentRole);
            url.searchParams.set('limit', String(SEARCH_LIMIT));

            const res = await fetch(url.toString(), { headers: this.headers });

            if (!res.ok) {
                console.warn(`[Memory:Hindsight] search failed: ${res.status}`);
                return [];
            }

            const results = await res.json() as HindsightSearchResult[];

            return results.map((r) => ({
                id: r.id,
                type: this.mapType(r.memory_type),
                content: r.content,
                confidence: Math.min(1, Math.max(0, r.score)),
            }));
        } catch (err) {
            console.warn('[Memory:Hindsight] prefetch failed:', err);
            return [];
        }
    }

    async onSessionEnd(sessionId: string, context: MemoryContext): Promise<void> {
        if (!this.baseUrl || !this.apiKey) return;

        try {
            const digest = await buildSessionDigest(sessionId);
            if (!digest) return;

            // Use LENS extraction to get typed learnings, then push each to Hindsight
            const extracted = await extractMemoriesFromDigest(context.orgId, digest);
            if (!extracted.length) return;

            await Promise.all(
                extracted.map((m) =>
                    fetch(`${this.baseUrl}/v1/memories`, {
                        method: 'POST',
                        headers: this.headers,
                        body: JSON.stringify({
                            content: m.content,
                            memory_type: m.type.toLowerCase(),
                            confidence: m.confidence,
                            agent_id: context.orgId,
                            role: context.agentRole ?? null,
                            source_session: sessionId,
                            metadata: { origin: 'lens', agent_role: context.agentRole },
                        }),
                    }).then((res) => {
                        if (!res.ok) res.text().then((b) => console.warn(`[Memory:Hindsight] add failed: ${res.status} ${b}`));
                    }),
                ),
            );
        } catch (err) {
            console.warn('[Memory:Hindsight] onSessionEnd failed:', err);
        }
    }

    private mapType(raw: string): MemoryEntry['type'] {
        const t = raw?.toUpperCase() ?? '';
        if (t === 'PROCEDURAL') return 'PROCEDURAL';
        if (t === 'EPISODIC') return 'EPISODIC';
        return 'SEMANTIC';
    }
}
