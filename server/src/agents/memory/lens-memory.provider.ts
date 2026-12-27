/**
 * LensMemoryProvider
 *
 * Built-in memory backend that stores AgentMemory records in Postgres.
 *
 * Prefetch unions relevance-matched and recent candidates, then ranks by
 * task relevance, confidence, and recency. Injection does not reinforce
 * accessCount; utilisation must be tracked separately before it can rank.
 *
 * Deduplication uses SHA-256 of (orgId + ':' + normalized content) so that
 * semantically identical but differently-ordered memories are deduplicated
 * even when they share no common 60-character prefix.
 */

import { createHash } from 'node:crypto';
import prisma from '../../lib/prisma.js';
import type { MemoryProvider, MemoryContext, MemoryEntry, MemoryRecallOptions } from './types.js';
import { featureCoverage, keywordRelevance, tokens } from './relevance.js';
import { MemoryStatus, type AgentRole, type MemoryType, type Prisma } from '@prisma/client';

const CANDIDATE_LIMIT = 60;
const PREFETCH_LIMIT = 10;
const RECALL_MAX_LIMIT = 25;

/**
 * Minimum lexical relevance for a memory to be injected at all.
 *
 * Without a floor the top-N slice always returned ten rows: with relevance at
 * zero the blend still scored every candidate on confidence and recency alone,
 * so tasks the org knew nothing about received ten unrelated memories. Diluting
 * the prompt is strictly worse than injecting nothing.
 *
 * Calibrated against representative org memories: unrelated entries scored
 * <= 0.09 and genuinely applicable ones >= 0.15, so the floor sits in the gap
 * rather than clipping the weakest true match.
 */
const MIN_RELEVANCE = 0.12;

// ── Relevance scoring ─────────────────────────────────────────────────────────

function blendScore(
    relevance: number,
    confidence: number,
    recencyDays: number,
): number {
    const recencyScore = Math.exp(-recencyDays / 30); // half-life: ~30 days
    return 0.7 * relevance + 0.2 * confidence + 0.1 * recencyScore;
}

// ── Provider ──────────────────────────────────────────────────────────────────

export class LensMemoryProvider implements MemoryProvider {
    async prefetch(context: MemoryContext): Promise<MemoryEntry[]> {
        const top = await this.search({
            orgId: context.orgId,
            agentRole: context.agentRole,
            query: context.taskDescription ?? '',
            limit: PREFETCH_LIMIT,
            includeContested: true,
        });

        if (top.length > 0) {
            prisma.agentMemory.updateMany({
                where: { id: { in: top.map(r => r.id) } },
                data: { injectedCount: { increment: 1 }, lastInjectedAt: new Date() },
            }).catch(() => {});
        }

        return top;
    }

    /**
     * Mid-run retrieval. Shares scoring with prefetch but deliberately writes no
     * counters: injectedCount means "placed in the dispatch prompt", and
     * utilizedCount is attributed from AgentSession.injectedMemoryIds at session
     * end. Counting recall hits as injections would corrupt the very ratio the
     * utilisation metric exists to measure.
     */
    async recall(options: MemoryRecallOptions): Promise<MemoryEntry[]> {
        return this.search({
            orgId: options.orgId,
            agentRole: options.agentRole,
            query: options.query,
            limit: Math.min(Math.max(options.limit ?? PREFETCH_LIMIT, 1), RECALL_MAX_LIMIT),
            includeContested: options.includeContested ?? true,
        });
    }

    private async search(params: {
        orgId: string;
        agentRole?: AgentRole;
        query: string;
        limit: number;
        includeContested: boolean;
    }): Promise<MemoryEntry[]> {
        const { orgId, agentRole, query, limit } = params;

        const searchTerms = [...tokens(query)]
            .filter((term) => term.length > 4)
            .slice(0, 8);
        const now = new Date();
        const excludedStatuses = params.includeContested
            ? [MemoryStatus.SUPERSEDED]
            : [MemoryStatus.SUPERSEDED, MemoryStatus.CONTESTED];
        const scopeWhere: Prisma.AgentMemoryWhereInput = {
            orgId,
            status: { notIn: excludedStatuses },
            AND: [
                { OR: [{ agentRole: null }, ...(agentRole ? [{ agentRole }] : [])] },
                // validUntil is a validity interval, not just a supersession tombstone —
                // a memory valid until a future date must stay retrievable until then.
                { OR: [{ validUntil: null }, { validUntil: { gt: now } }] },
            ],
        };
        const select = {
            id: true,
            type: true,
            content: true,
            confidence: true,
            createdAt: true,
            sourceTaskId: true,
            sourceSession: true,
            subject: true,
            status: true,
        } satisfies Prisma.AgentMemorySelect;
        type MemoryRow = Prisma.AgentMemoryGetPayload<{ select: typeof select }>;

        const [recentRows, matchedRows] = await Promise.all([
            prisma.agentMemory.findMany({
                where: scopeWhere,
                orderBy: [
                    { createdAt: 'desc' },
                ],
                take: CANDIDATE_LIMIT,
                select,
            }),
            searchTerms.length > 0
                ? prisma.agentMemory.findMany({
                    where: {
                        AND: [
                            scopeWhere,
                            {
                                OR: searchTerms.map((term) => ({
                                    content: { contains: term, mode: 'insensitive' as const },
                                })),
                            },
                        ],
                    },
                    orderBy: [{ createdAt: 'desc' }],
                    take: CANDIDATE_LIMIT,
                    select,
                })
                : Promise.resolve([] as MemoryRow[]),
        ]);

        const rowsById = new Map<string, typeof recentRows[number]>();
        for (const row of [...recentRows, ...matchedRows]) rowsById.set(row.id, row);
        const rows = [...rowsById.values()];

        if (rows.length === 0) return [];

        const nowMs = now.getTime();
        const scored = rows
            .map(r => {
                const recencyDays = (nowMs - r.createdAt.getTime()) / (1000 * 60 * 60 * 24);
                const relevance = keywordRelevance(r.content, query);
                return {
                    row: r,
                    relevance,
                    score: blendScore(relevance, r.confidence, recencyDays),
                };
            })
            .filter(s => s.relevance >= MIN_RELEVANCE);

        if (scored.length === 0) return [];

        scored.sort((a, b) => b.score - a.score);
        const top = scored.slice(0, limit).map(s => s.row);

        return top.map(r => ({
            id: r.id,
            type: r.type as MemoryEntry['type'],
            content: r.content,
            confidence: r.confidence,
            sourceTaskId: r.sourceTaskId,
            sourceSession: r.sourceSession,
            learnedAt: r.createdAt,
            subject: r.subject,
            status: r.status,
        }));
    }

    async onSessionEnd(sessionId: string, context: MemoryContext): Promise<void> {
        // Lazy import to break circular dependency (extraction imports storeMemory from here)
        const { MemoryExtractionService } = await import('./extraction.service.js');
        await MemoryExtractionService.extractFromSession(sessionId, context);
    }
}

// ── Content hash ──────────────────────────────────────────────────────────────

function contentHash(orgId: string, content: string): string {
    const normalized = content.toLowerCase().replace(/\s+/g, ' ').trim();
    return createHash('sha256').update(`${orgId}:${normalized}`).digest('hex');
}

function memorySubject(type: MemoryType, content: string): string | null {
    if (type !== 'SEMANTIC') return null;
    const normalized = content
        .toLowerCase()
        .replace(/[^a-z0-9.\s_-]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    const thresholdMatch = normalized.match(/([a-z0-9][a-z0-9._ -]{2,80}?)\s+(?:is|=|was|are|requires|required|threshold|limit)/);
    const source = thresholdMatch?.[1] ?? normalized.split(/\b(?:is|was|are|requires|required|must|should)\b/)[0];
    const subject = source
        .split(' ')
        .filter((part) => part.length > 2)
        .slice(0, 6)
        .join('.');
    return subject.length > 0 ? subject : null;
}

// ── Utilisation attribution ──────────────────────────────────────────────────

/** Fraction of a memory's features that must appear in the session record to count as used. */
const MIN_UTILISATION_COVERAGE = 0.25;

/**
 * Mark injected memories that demonstrably surfaced in the session's work.
 *
 * This is a lexical proxy, not causal attribution: it distinguishes memories
 * that reappeared in what the agent actually did from those that were injected
 * and ignored. That is the gap between injection success and utilisation
 * success — injectedCount alone cannot rank memories, because a memory injected
 * into every run and used by none looks identical to a load-bearing one.
 */
export async function recordMemoryUtilisation(memoryIds: string[], sessionText: string): Promise<void> {
    if (memoryIds.length === 0 || !sessionText) return;

    const rows = await prisma.agentMemory.findMany({
        where: { id: { in: memoryIds } },
        select: { id: true, content: true },
    });
    const utilised = rows.filter(r => featureCoverage(r.content, sessionText) >= MIN_UTILISATION_COVERAGE);
    if (utilised.length === 0) return;

    await prisma.agentMemory.updateMany({
        where: { id: { in: utilised.map(r => r.id) } },
        data: { utilizedCount: { increment: 1 }, lastUtilizedAt: new Date() },
    });
}

// ── Low-level write helpers used by MemoryExtractionService ──────────────────

export async function storeMemory(params: {
    orgId: string;
    agentRole?: AgentRole | string | null;
    type: MemoryType;
    content: string;
    confidence?: number;
    sourceTaskId?: string;
    sourceSession?: string;
}): Promise<void> {
    const hash = contentHash(params.orgId, params.content);
    const subject = memorySubject(params.type, params.content);
    const agentRole = (params.agentRole as AgentRole | null | undefined) ?? null;

    if (!subject) {
        await prisma.agentMemory.upsert({
            where: { orgId_contentHash: { orgId: params.orgId, contentHash: hash } },
            create: {
                orgId: params.orgId,
                agentRole,
                type: params.type,
                content: params.content,
                contentHash: hash,
                confidence: params.confidence ?? 1.0,
                sourceTaskId: params.sourceTaskId ?? null,
                sourceSession: params.sourceSession ?? null,
                status: MemoryStatus.ACTIVE,
            },
            update: {},
        });
        return;
    }

    const confidence = params.confidence ?? 1.0;

    await prisma.$transaction(async (tx) => {
        const row = await tx.agentMemory.upsert({
            where: { orgId_contentHash: { orgId: params.orgId, contentHash: hash } },
            create: {
                orgId: params.orgId,
                agentRole,
                type: params.type,
                content: params.content,
                contentHash: hash,
                confidence,
                sourceTaskId: params.sourceTaskId ?? null,
                sourceSession: params.sourceSession ?? null,
                subject,
                validFrom: new Date(),
                status: MemoryStatus.ACTIVE,
            },
            update: {
                status: MemoryStatus.ACTIVE,
                validFrom: new Date(),
                validUntil: null,
                supersededById: null,
                confidence: params.confidence ?? undefined,
            },
            select: { id: true },
        });

        // The regex-derived subject is a retrieval/grouping hint, not a validated
        // entity key. A collision is evidence of possible disagreement, but not
        // enough authority to retire an existing memory.
        const incumbents = await tx.agentMemory.findMany({
            where: {
                orgId: params.orgId,
                subject,
                status: MemoryStatus.ACTIVE,
                id: { not: row.id },
            },
            select: { id: true },
        });

        if (incumbents.length > 0) {
            await tx.agentMemory.updateMany({
                where: { id: { in: [...incumbents.map(m => m.id), row.id] } },
                data: { status: MemoryStatus.CONTESTED },
            });
        }
    });
}
