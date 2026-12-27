/**
 * MemoryExtractionService
 *
 * Two exported primitives used by all memory providers:
 *   buildSessionDigest(sessionId)        — reads DB events, returns plain-text digest
 *   extractMemoriesFromDigest(orgId, d)  — calls the org's configured LLM provider, returns structured learnings
 *
 * MemoryExtractionService.extractFromSession is the LensMemoryProvider's
 * combined helper: build + extract + store in Postgres.
 */

import { randomUUID } from 'node:crypto';
import prisma from '../../lib/prisma.js';
import { TenantSecretVaultService } from '../../services/tenant-secret-vault.service.js';
import { createAgentProvider } from '../providers/provider.factory.js';
import { defaultProviderAuthReference, defaultProviderModel } from '../../utils/provider-auth.js';
import { recordMemoryUtilisation, storeMemory } from './lens-memory.provider.js';
import type { MemoryContext } from './types.js';
import type { MemoryType } from '@prisma/client';
import type { AgentRunInput } from '../types.js';

export interface ExtractedMemory {
    type: 'PROCEDURAL' | 'SEMANTIC' | 'EPISODIC';
    content: string;
    confidence: number;
}

export type MemoryExtractionResult =
    | { status: 'ok'; memories: ExtractedMemory[] }
    | { status: 'empty' }
    | { status: 'failed'; reason: string };

const DIGEST_HEAD_EVENTS = 5;
const DIGEST_TAIL_EVENTS = 15;
const DIGEST_EVENT_TYPES = [
    'TASK_SUBMITTED',
    'TASK_REJECTED',
    'TASK_APPROVED',
    'TOOL_CALLED',
    'TOOL_RESULT',
    'TOOL_REQUESTED',
    'TOOL_COMPLETED',
    'TOOL_BLOCKED',
    'HUMAN_CHECKPOINT_REQUIRED',
    'GOVERNANCE_ALLOWED',
    'ERROR',
    'DONE',
] as const;

/**
 * Counted separately rather than added to DIGEST_EVENT_TYPES so they cannot
 * displace content events from the head/tail window. The curator must be able
 * to see that the record it is learning from is itself lossy — otherwise it
 * writes confident learnings from a truncated session with no signal that
 * anything went missing.
 */
const INTEGRITY_EVENT_TYPES = ['COMPACTION', 'CONTEXT_TRUNCATED'] as const;

// ── Shared primitives ─────────────────────────────────────────────────────────

export async function buildSessionDigest(sessionId: string): Promise<string | null> {
    const session = await prisma.agentSession.findFirst({
        where: { OR: [{ id: sessionId }, { sessionKey: sessionId }] },
        select: {
            id: true,
            taskId: true,
            agentRole: true,
            task: { select: { title: true, description: true, type: true } },
        },
    });

    if (!session) return null;

    const eventWhere = {
        agentSessionId: session.id,
        eventType: { in: [...DIGEST_EVENT_TYPES] },
    };
    const [totalEvents, headEvents, tailEventsDesc, integrityEvents] = await Promise.all([
        prisma.agentEvent.count({ where: eventWhere as any }),
        prisma.agentEvent.findMany({
            where: eventWhere as any,
            orderBy: { timestamp: 'asc' },
            take: DIGEST_HEAD_EVENTS,
            select: { id: true, eventType: true, payload: true },
        }),
        prisma.agentEvent.findMany({
            where: eventWhere as any,
            orderBy: { timestamp: 'desc' },
            take: DIGEST_TAIL_EVENTS,
            select: { id: true, eventType: true, payload: true },
        }),
        prisma.agentEvent.findMany({
            where: {
                agentSessionId: session.id,
                eventType: { in: [...INTEGRITY_EVENT_TYPES] },
            } as any,
            select: { eventType: true, payload: true },
        }),
    ]);

    if (totalEvents < 2) return null;

    const byId = new Map<string, typeof headEvents[number]>();
    for (const event of headEvents) byId.set(event.id, event);
    for (const event of tailEventsDesc.reverse()) byId.set(event.id, event);
    const events = [...byId.values()];
    const elided = Math.max(0, totalEvents - events.length);

    const lines: string[] = [];

    if (session.task) {
        lines.push(`Task: ${session.task.title}`);
        if (session.task.description) lines.push(`Description: ${session.task.description}`);
        lines.push(`Role: ${session.agentRole}`);
    }

    const integrityNotes = describeRecordIntegrity(integrityEvents, elided);
    if (integrityNotes.length > 0) {
        lines.push('', 'RECORD INTEGRITY WARNINGS:', ...integrityNotes.map((note) => `- ${note}`), '');
    }

    for (let index = 0; index < events.length; index += 1) {
        if (elided > 0 && index === headEvents.length) {
            lines.push(`[${elided} events elided]`);
        }
        const event = events[index];
        const p = event.payload as Record<string, unknown> | null;
        switch (event.eventType) {
            case 'TASK_SUBMITTED':
                lines.push(`Agent submitted: ${p?.narration ?? p?.note ?? '(no narration)'}`);
                break;
            case 'TASK_REJECTED':
                lines.push(`Reviewer rejected: ${p?.reason ?? p?.feedback ?? '(no reason)'}`);
                break;
            case 'TASK_APPROVED':
                lines.push(`Reviewer approved the work.`);
                break;
            case 'TOOL_CALLED':
                lines.push(`Tool used: ${p?.toolName ?? p?.name ?? 'unknown'}`);
                break;
            case 'TOOL_REQUESTED':
                lines.push(`Tool requested: ${p?.capabilityName ?? p?.toolName ?? 'unknown'}`);
                break;
            case 'TOOL_COMPLETED':
                lines.push(`Tool completed: ${p?.capabilityName ?? p?.toolName ?? 'unknown'} (${p?.ok === false ? 'failed' : 'ok'})${payloadProjection(p?.output)}`);
                break;
            case 'TOOL_BLOCKED':
                lines.push(`Tool blocked: ${p?.capabilityName ?? p?.toolName ?? 'unknown'} — ${p?.reason ?? 'policy block'}`);
                break;
            case 'HUMAN_CHECKPOINT_REQUIRED':
                lines.push(`Human checkpoint required: ${p?.capabilityName ?? p?.toolName ?? 'unknown'}`);
                break;
            case 'GOVERNANCE_ALLOWED':
                lines.push(`Governance allowed: ${p?.capabilityName ?? p?.toolName ?? 'unknown'}`);
                break;
            case 'TOOL_RESULT':
                lines.push(`Tool result: ${p?.toolName ?? p?.name ?? 'unknown'} (${p?.ok === false ? 'failed' : 'ok'})${payloadProjection(p?.output ?? p?.result)}`);
                break;
            case 'ERROR':
                lines.push(`Error: ${p?.message ?? p?.error ?? 'unknown'}`);
                break;
            case 'DONE':
                lines.push(`Session completed: ${p?.summary ?? '(no summary)'}`);
                break;
        }
    }

    return lines.join('\n');
}

function describeRecordIntegrity(
    events: { eventType: string; payload: unknown }[],
    elidedEvents: number,
): string[] {
    const notes: string[] = [];

    const compactions = events.filter((e) => e.eventType === 'COMPACTION');
    if (compactions.length > 0) {
        const turnsDropped = compactions.reduce((sum, e) => {
            const p = e.payload as Record<string, unknown> | null;
            const before = typeof p?.turnsBefore === 'number' ? p.turnsBefore : 0;
            const after = typeof p?.turnsAfter === 'number' ? p.turnsAfter : 0;
            return sum + Math.max(0, before - after);
        }, 0);
        notes.push(
            `Conversation history was compacted ${compactions.length} time(s); ` +
            `${turnsDropped} turn(s) were summarised away and are not in this digest.`,
        );
    }

    const truncations = events.filter((e) => e.eventType === 'CONTEXT_TRUNCATED');
    if (truncations.length > 0) {
        const charsDropped = truncations.reduce((sum, e) => {
            const p = e.payload as Record<string, unknown> | null;
            const original = typeof p?.originalChars === 'number' ? p.originalChars : 0;
            const kept = typeof p?.keptChars === 'number' ? p.keptChars : 0;
            return sum + Math.max(0, original - kept);
        }, 0);
        const toolNames = [...new Set(truncations
            .map((e) => (e.payload as Record<string, unknown> | null)?.toolName)
            .filter((n): n is string => typeof n === 'string'))];
        notes.push(
            `${truncations.length} tool output(s) were truncated before the agent could read them ` +
            `(~${charsDropped} chars lost${toolNames.length > 0 ? `; tools: ${toolNames.join(', ')}` : ''}).`,
        );
    }

    if (elidedEvents > 0) {
        notes.push(`${elidedEvents} event(s) from the middle of this session are not included in this digest.`);
    }

    return notes;
}

function payloadProjection(value: unknown): string {
    if (value === undefined || value === null) return '';
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    const normalized = text.replace(/\s+/g, ' ').trim();
    if (!normalized) return '';
    const preview = normalized.length > 240 ? `${normalized.slice(0, 240)}...` : normalized;
    return ` — output: ${preview}`;
}

export async function extractMemoriesFromDigestResult(
    orgId: string,
    digest: string,
): Promise<MemoryExtractionResult> {
    try {
        const config = await prisma.agentProviderConfig.findFirst({
            where: { orgId, enabled: true },
            orderBy: { providerKey: 'asc' },
        });
        if (!config) return { status: 'empty' };

        const vault = new TenantSecretVaultService();
        const providerKey = (config.providerKey as string).toLowerCase();
        const secretRef = (config.secretReference as string | null) || defaultProviderAuthReference(providerKey);
        if (!secretRef) return { status: 'failed', reason: `No secret reference for provider ${providerKey}.` };
        const resolved = await vault.resolveSecret(orgId, secretRef).catch(() => null);
        if (!resolved?.value) return { status: 'failed', reason: `Could not resolve memory extraction secret ${secretRef}.` };

        const settings = (config.settings ?? {}) as Record<string, unknown>;
        const provider = createAgentProvider(providerKey, resolved.value, settings);
        const model = (config.model as string | null) || defaultProviderModel(providerKey);

        const system = `You are a memory curator for an AI agent system.
Given an agent session digest, extract 1-5 concise, generalizable learnings
that would help future agents working for this organization on similar tasks.

Categories:
- PROCEDURAL: how things should be done ("always include GL code in narration")
- SEMANTIC: factual org knowledge ("capex approval threshold is ₹50,000 for operating units")
- EPISODIC: notable failure or success patterns ("missing attachment caused 3 rejections")

Each learning must carry its own scope. State the conditions under which it
applies — entity, unit, threshold, time period — inside the content itself. A
statement that is true only in a context you omit will be replayed as an
unconditional org fact. Prefer omitting a learning over stating it unscoped.

If the digest contains RECORD INTEGRITY WARNINGS, the session record you are
reading is incomplete: turns were summarised away or tool outputs were
truncated. Cap confidence at 0.6 for anything inferred from the affected
region, and do not infer causes or outcomes from parts of the record that are
missing.

Return ONLY a JSON array — no prose, no markdown fences:
[{ "type": "PROCEDURAL|SEMANTIC|EPISODIC", "content": "one or two sentences, scoped", "confidence": 0.0–1.0 }]
Return [] if nothing generalizable.`;

        const runInput: AgentRunInput = {
            runId: randomUUID(),
            orgId,
            taskId: 'memory-extraction',
            agentRole: 'DOER',
            sessionKey: randomUUID(),
            prompt: digest,
            systemPrompt: system,
            capabilities: [],
            providerConfig: { providerKey, model, settings },
            messages: [{ role: 'user', content: [{ type: 'text', text: digest }] }],
        };

        const parts: string[] = [];
        for await (const event of provider.run(runInput)) {
            if (event.type === 'text_delta') parts.push(event.text);
            if (event.type === 'error') return { status: 'failed', reason: event.error.message };
        }

        const text = parts.join('').trim()
            .replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/, '').trim();

        // Find the JSON array — the model is instructed to return only JSON
        const start = text.indexOf('[');
        const end = text.lastIndexOf(']');
        if (start === -1 || end <= start) return { status: 'failed', reason: 'Memory extractor returned no JSON array.' };

        const memories = (JSON.parse(text.slice(start, end + 1)) as unknown[]).filter(isValidMemory);
        return memories.length > 0 ? { status: 'ok', memories } : { status: 'empty' };
    } catch (err) {
        return { status: 'failed', reason: err instanceof Error ? err.message : 'Unknown memory extraction failure.' };
    }
}

export async function extractMemoriesFromDigest(
    orgId: string,
    digest: string,
): Promise<ExtractedMemory[]> {
    const result = await extractMemoriesFromDigestResult(orgId, digest);
    return result.status === 'ok' ? result.memories : [];
}

function isValidMemory(m: unknown): m is ExtractedMemory {
    if (!m || typeof m !== 'object') return false;
    const o = m as Record<string, unknown>;
    return (
        ['PROCEDURAL', 'SEMANTIC', 'EPISODIC'].includes(o.type as string) &&
        typeof o.content === 'string' &&
        o.content.length > 10 &&
        typeof o.confidence === 'number'
    );
}

// ── LensMemoryProvider helper — extract + store in Postgres ──────────────────

export class MemoryExtractionService {
    static async extractFromSession(sessionId: string, context: MemoryContext): Promise<void> {
        try {
            const digest = await buildSessionDigest(sessionId);
            if (!digest) return;

            const session = await prisma.agentSession.findFirst({
                where: { OR: [{ id: sessionId }, { sessionKey: sessionId }] },
                select: { taskId: true, injectedMemoryIds: true },
            });

            // Independent of whether this session yields new learnings: close the
            // loop on the memories it was given so ranking can eventually favour
            // the ones that actually get used.
            await recordMemoryUtilisation(session?.injectedMemoryIds ?? [], digest);

            const extraction = await extractMemoriesFromDigestResult(context.orgId, digest);
            if (extraction.status === 'failed') {
                await recordMemoryExtractionFailed(sessionId, context.orgId, extraction.reason);
                return;
            }
            if (extraction.status === 'empty') return;
            const extracted = extraction.memories;

            await Promise.all(
                extracted.map((m) =>
                    storeMemory({
                        orgId: context.orgId,
                        agentRole: context.agentRole ?? null,
                        type: m.type as MemoryType,
                        content: m.content,
                        confidence: m.confidence,
                        sourceTaskId: session?.taskId,
                        sourceSession: sessionId,
                    }),
                ),
            );

            console.log(`[Memory] Stored ${extracted.length} memories from session ${sessionId}`);
        } catch (err) {
            // A write that fails here is silent memory loss — the session ends
            // believing it recorded what it learned. Persist the failure so the
            // gap is auditable rather than living only in process logs.
            const reason = err instanceof Error ? err.message : 'Unknown memory extraction failure.';
            console.warn('[Memory] Extraction failed (non-fatal):', err);
            await recordMemoryExtractionFailed(sessionId, context.orgId, reason).catch(() => {});
        }
    }
}

async function recordMemoryExtractionFailed(sessionId: string, orgId: string, reason: string): Promise<void> {
    const session = await prisma.agentSession.findFirst({
        where: { OR: [{ id: sessionId }, { sessionKey: sessionId }], task: { orgId } },
        select: { id: true },
    });
    if (!session) return;
    await prisma.agentEvent.create({
        data: {
            agentSessionId: session.id,
            eventType: 'MEMORY_EXTRACTION_FAILED' as any,
            payload: { reason, orgId, sessionId },
        },
    });
}
