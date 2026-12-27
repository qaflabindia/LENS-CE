import type { AgentRole } from '@prisma/client';

export type MemoryEntryType = 'PROCEDURAL' | 'SEMANTIC' | 'EPISODIC';

export interface MemoryEntry {
    id: string;
    type: MemoryEntryType;
    content: string;
    confidence: number;
    sourceTaskId?: string | null;
    sourceSession?: string | null;
    learnedAt?: Date | string | null;
    subject?: string | null;
    status?: string | null;
}

export interface MemoryContext {
    orgId: string;
    agentRole?: AgentRole;
    /** Used for semantic relevance hints — task title + description */
    taskDescription?: string;
}

export interface MemoryRecallOptions {
    orgId: string;
    agentRole?: AgentRole;
    /** Explicit query from the agent, not the dispatch-time task text. */
    query: string;
    limit?: number;
    /** Include entries whose subject has an unresolved disagreement. */
    includeContested?: boolean;
}

/**
 * Abstract memory backend. The built-in implementation uses the LENS DB.
 * Swap in Honcho, Mem0, graphiti, etc. by returning a different provider
 * from the factory based on org.settings.memoryProvider.
 */
export interface MemoryProvider {
    /**
     * Fetch relevant memories before an agent run.
     * The result is formatted and injected into the system prompt.
     */
    prefetch(context: MemoryContext): Promise<MemoryEntry[]>;

    /**
     * Mid-run retrieval driven by an explicit agent query.
     *
     * Deliberately separate from prefetch: prefetch injects into the dispatch
     * system prompt, which is hashed into promptContextHash and anchored, and
     * its hits are counted toward the injection/utilisation ratio. Recall
     * returns tool output into conversation history — evidence, not policy —
     * and must not disturb those counters.
     *
     * Optional: providers that omit it fall back to prefetch semantics.
     */
    recall?(options: MemoryRecallOptions): Promise<MemoryEntry[]>;

    /**
     * Called after a session ends with COMPLETED status.
     * Should extract and persist new learnings from the session.
     */
    onSessionEnd(sessionId: string, context: MemoryContext): Promise<void>;
}
