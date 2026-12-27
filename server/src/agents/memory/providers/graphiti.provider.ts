/**
 * GraphitiMemoryProvider
 *
 * Graphiti by Zep — temporal knowledge graph that tracks how facts and
 * relationships evolve over time.
 * https://help.getzep.com/graphiti
 *
 * Data model:
 *   Episodes → raw text events added per session (source of truth for graph)
 *   Entities → nodes extracted by Graphiti's LLM pipeline
 *   Edges    → relationships between entities
 *
 * Prefetch: full-text + entity search returns relevant facts.
 * onSessionEnd: add session digest as a new episode so Graphiti's pipeline
 * can extract entities and update relationships.
 *
 * Config: graphUrl (self-hosted endpoint), apiKey (Bearer token)
 */

import type { MemoryProvider, MemoryContext, MemoryEntry } from '../types.js';
import { buildSessionDigest } from '../extraction.service.js';

const SEARCH_LIMIT = 10;

interface GraphitiSearchFact {
    uuid: string;
    fact: string;
    valid_at?: string;
    invalid_at?: string;
}

interface GraphitiSearchResponse {
    facts: GraphitiSearchFact[];
}

export class GraphitiMemoryProvider implements MemoryProvider {
    private readonly graphUrl: string;
    private readonly apiKey: string;

    constructor(config: Record<string, string>) {
        this.graphUrl = (config.graphUrl ?? '').replace(/\/$/, '');
        this.apiKey = config.apiKey ?? '';
    }

    private get headers() {
        return {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.apiKey}`,
        };
    }

    private groupId(orgId: string) {
        // Graphiti groups isolate facts per entity group (one per org)
        return `lens-org-${orgId}`;
    }

    async prefetch(context: MemoryContext): Promise<MemoryEntry[]> {
        if (!this.graphUrl || !this.apiKey) return [];

        const query = context.taskDescription ?? `context for org ${context.orgId}`;

        try {
            const res = await fetch(`${this.graphUrl}/search`, {
                method: 'POST',
                headers: this.headers,
                body: JSON.stringify({
                    query,
                    group_ids: [this.groupId(context.orgId)],
                    num_results: SEARCH_LIMIT,
                }),
            });

            if (!res.ok) {
                console.warn(`[Memory:Graphiti] search failed: ${res.status}`);
                return [];
            }

            const data = await res.json() as GraphitiSearchResponse;

            return (data.facts ?? []).map((f) => ({
                id: f.uuid,
                type: 'SEMANTIC' as const,
                content: f.fact,
                // Invalidated facts are stale — reduce confidence
                confidence: f.invalid_at ? 0.3 : 0.9,
            }));
        } catch (err) {
            console.warn('[Memory:Graphiti] prefetch failed:', err);
            return [];
        }
    }

    async onSessionEnd(sessionId: string, context: MemoryContext): Promise<void> {
        if (!this.graphUrl || !this.apiKey) return;

        try {
            const digest = await buildSessionDigest(sessionId);
            if (!digest) return;

            const res = await fetch(`${this.graphUrl}/episodes`, {
                method: 'POST',
                headers: this.headers,
                body: JSON.stringify({
                    name: `lens-session-${sessionId}`,
                    episode_type: 'text',
                    content: digest,
                    source_description: `LENS agent session (role: ${context.agentRole ?? 'unknown'})`,
                    group_id: this.groupId(context.orgId),
                    reference_time: new Date().toISOString(),
                }),
            });

            if (!res.ok) {
                const body = await res.text().catch(() => '');
                console.warn(`[Memory:Graphiti] add episode failed: ${res.status} ${body}`);
            }
        } catch (err) {
            console.warn('[Memory:Graphiti] onSessionEnd failed:', err);
        }
    }
}
