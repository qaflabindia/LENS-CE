import { CAPABILITY_NAMES } from '../../constants.js';
import { registerCapability } from '../capability.registry.js';
import { ok } from '../helpers.js';
import prisma from '../../../lib/prisma.js';

type SessionSearchInput = {
    query: string;
    taskId?: string;
    sessionKey?: string;
    limit?: number;
};

function toLimit(value: number | undefined): number {
    if (!value || !Number.isFinite(value) || value <= 0) return 5;
    return Math.min(Math.floor(value), 20);
}

function snippet(text: string | null, query: string): string {
    if (!text) return '';
    const normalized = text.toLowerCase();
    const index = normalized.indexOf(query.toLowerCase());
    if (index < 0) return text.slice(0, 500);
    const start = Math.max(0, index - 180);
    const end = Math.min(text.length, index + query.length + 320);
    return `${start > 0 ? '...' : ''}${text.slice(start, end)}${end < text.length ? '...' : ''}`;
}

registerCapability(
    {
        name: CAPABILITY_NAMES.SESSION_SEARCH,
        description: 'Search persisted agent session turns and task-linked runs for prior work, outputs, failures, and decisions. Use this for conversational persistence and operational recall before claiming that no prior context exists.',
        inputSchema: {
            type: 'object',
            properties: {
                query: {
                    type: 'string',
                    description: 'Search phrase, such as a task title, file name, error message, dashboard name, or operator request.',
                    minLength: 2,
                },
                taskId: {
                    type: 'string',
                    description: 'Optional task ID to restrict recall to one task.',
                },
                sessionKey: {
                    type: 'string',
                    description: 'Direct session key lookup — use this to retrieve a specific dispatched session by its key (available in your prompt as SESSION_KEY). When provided, skips text search and returns that session and its turns directly.',
                },
                limit: {
                    type: 'integer',
                    description: 'Maximum sessions to return. Defaults to 5, max 20.',
                    minimum: 1,
                    maximum: 20,
                },
            },
            required: ['query'],
            additionalProperties: false,
        },
        allowedRoles: ['DOER', 'REVIEWER'],
        idempotent: true,
        mutatesTask: false,
        riskLevel: 'READ',
        observedContent: true,
        toolset: 'memory',
        maxOutputChars: 14000,
    },
    async (call) => {
        const input = call.input as SessionSearchInput;
        const limit = toLimit(input.limit);
        const taskFilter = input.taskId ? { id: input.taskId } : {};

        // ── Direct session-key lookup ────────────────────────────────────────
        // When the caller supplies an explicit sessionKey (e.g. the agent's own
        // SESSION_KEY from its prompt), bypass text search and return that session
        // plus its persisted turns directly. This is the reliable path for an agent
        // checking on a session it just dispatched — text search cannot match the
        // composite key because the tokeniser strips colons and the DB fields
        // (assistantText, task title, narration) never contain the raw key string.
        const resolvedSessionKey = input.sessionKey ?? null;
        if (resolvedSessionKey) {
            const session = await prisma.agentSession.findFirst({
                where: {
                    sessionKey: resolvedSessionKey,
                    task: { orgId: call.orgId, ...taskFilter },
                },
                select: {
                    id: true,
                    sessionKey: true,
                    taskId: true,
                    agentRole: true,
                    status: true,
                    errorMessage: true,
                    startedAt: true,
                    endedAt: true,
                    task: { select: { title: true, status: true, queueState: true } },
                    turns: {
                        orderBy: { turnIndex: 'asc' },
                        take: 10,
                        select: {
                            turnIndex: true,
                            assistantText: true,
                            createdAt: true,
                        },
                    },
                },
            });

            if (!session) {
                return ok({
                    query: input.query,
                    sessionKey: resolvedSessionKey,
                    totalMatches: 0,
                    sessions: [],
                    hint: `No session found for key "${resolvedSessionKey}". The session may not have been persisted yet (QUEUED state) or the key is incorrect.`,
                });
            }

            const turns = session.turns.map((t: { turnIndex: number; assistantText: string | null; createdAt: Date }) => ({
                turnIndex: t.turnIndex,
                createdAt: t.createdAt,
                snippet: snippet(t.assistantText, input.query),
            }));

            return ok({
                query: input.query,
                sessionKey: resolvedSessionKey,
                totalMatches: 1,
                sessions: [{
                    sessionId: session.id,
                    sessionKey: session.sessionKey,
                    taskId: session.taskId,
                    taskTitle: session.task.title,
                    taskStatus: session.task.status,
                    queueState: session.task.queueState,
                    agentRole: session.agentRole,
                    sessionStatus: session.status,
                    startedAt: session.startedAt,
                    endedAt: session.endedAt,
                    errorMessage: session.errorMessage,
                    matches: turns.length > 0 ? turns : [{ snippet: `Session found — status: ${session.status}. No turns persisted yet.` }],
                }],
                hint: 'Use the sessionId above to correlate events or continue related work.',
            });
        }

        // Split query into individual tokens (≥3 chars) so "Daily Sales MIS dashboard"
        // matches on any word rather than requiring the full phrase as a substring.
        const tokens = [...new Set(
            input.query.split(/\s+/).map(t => t.replace(/[^\w.-]/g, '')).filter(t => t.length >= 3)
        )];
        const tokenOrConditions = (field: string) =>
            tokens.map(token => ({ [field]: { contains: token, mode: 'insensitive' } }));

        const [turnMatches, sessionMatches, stepMatches] = await Promise.all([
            // Search assistant text across all turns for the task org
            prisma.agentTurn.findMany({
                where: {
                    assistantText: { not: null },
                    OR: tokenOrConditions('assistantText'),
                    session: { task: { orgId: call.orgId, ...taskFilter } },
                },
                orderBy: { createdAt: 'desc' },
                take: limit * 4,
                select: {
                    sessionKey: true,
                    turnIndex: true,
                    assistantText: true,
                    createdAt: true,
                    session: {
                        select: {
                            id: true,
                            taskId: true,
                            agentRole: true,
                            status: true,
                            errorMessage: true,
                            startedAt: true,
                            endedAt: true,
                            task: { select: { title: true, status: true, queueState: true } },
                        },
                    },
                },
            }),
            // Search task title, description, and narration — any token match
            prisma.agentSession.findMany({
                where: {
                    task: {
                        orgId: call.orgId,
                        ...taskFilter,
                        OR: [
                            ...tokenOrConditions('title'),
                            ...tokenOrConditions('description'),
                            ...tokenOrConditions('narration'),
                        ],
                    },
                },
                orderBy: { startedAt: 'desc' },
                take: limit,
                select: {
                    id: true,
                    sessionKey: true,
                    taskId: true,
                    agentRole: true,
                    status: true,
                    errorMessage: true,
                    startedAt: true,
                    endedAt: true,
                    task: { select: { title: true, description: true, status: true, queueState: true } },
                },
            }),
            // Search step execution output summaries
            (prisma as any).taskRunStepExecution.findMany({
                where: {
                    outputSummary: { not: null },
                    OR: tokenOrConditions('outputSummary'),
                    run: { task: { orgId: call.orgId, ...taskFilter } },
                },
                orderBy: { completedAt: 'desc' },
                take: limit * 2,
                select: {
                    id: true,
                    outputSummary: true,
                    completedAt: true,
                    run: {
                        select: {
                            taskId: true,
                            task: { select: { title: true, status: true, queueState: true } },
                            stepExecutions: {
                                where: { id: undefined },
                                select: { id: true },
                                take: 0,
                            },
                        },
                    },
                    sequenceStep: { select: { title: true, orderIndex: true } },
                    agentSessions: {
                        select: {
                            id: true,
                            sessionKey: true,
                            agentRole: true,
                            status: true,
                            errorMessage: true,
                            startedAt: true,
                            endedAt: true,
                        },
                        orderBy: { startedAt: 'desc' },
                        take: 1,
                    },
                },
            }).catch(() => []),
        ]);

        const grouped = new Map<string, {
            sessionId: string;
            sessionKey: string;
            taskId: string;
            taskTitle: string;
            taskStatus: string;
            queueState: string;
            agentRole: string;
            sessionStatus: string;
            startedAt: Date;
            endedAt: Date | null;
            errorMessage: string | null;
            matches: { turnIndex?: number; createdAt?: Date; snippet: string }[];
        }>();

        for (const turn of turnMatches) {
            const existing = grouped.get(turn.session.id) ?? {
                sessionId: turn.session.id,
                sessionKey: turn.sessionKey,
                taskId: turn.session.taskId,
                taskTitle: turn.session.task.title,
                taskStatus: turn.session.task.status,
                queueState: turn.session.task.queueState,
                agentRole: turn.session.agentRole,
                sessionStatus: turn.session.status,
                startedAt: turn.session.startedAt,
                endedAt: turn.session.endedAt,
                errorMessage: turn.session.errorMessage,
                matches: [],
            };
            existing.matches.push({
                turnIndex: turn.turnIndex,
                createdAt: turn.createdAt,
                snippet: snippet(turn.assistantText, input.query),
            });
            grouped.set(turn.session.id, existing);
        }

        for (const session of sessionMatches) {
            if (grouped.has(session.id)) continue;
            const matchedToken = tokens.find(t =>
                session.task.title?.toLowerCase().includes(t.toLowerCase()) ||
                session.task.description?.toLowerCase().includes(t.toLowerCase()),
            );
            grouped.set(session.id, {
                sessionId: session.id,
                sessionKey: session.sessionKey,
                taskId: session.taskId,
                taskTitle: session.task.title,
                taskStatus: session.task.status,
                queueState: session.task.queueState,
                agentRole: session.agentRole,
                sessionStatus: session.status,
                startedAt: session.startedAt,
                endedAt: session.endedAt,
                errorMessage: session.errorMessage,
                matches: [{
                    snippet: `Task title matched on "${matchedToken ?? input.query}": ${session.task.title}`,
                }],
            });
        }

        // Merge step execution output matches — attach to the session that ran the step
        for (const step of stepMatches as any[]) {
            const session = step.agentSessions?.[0];
            if (!session?.id) continue;
            const entry = grouped.get(session.id) ?? {
                sessionId: session.id,
                sessionKey: session.sessionKey,
                taskId: step.run?.taskId ?? '',
                taskTitle: step.run?.task?.title ?? '',
                taskStatus: step.run?.task?.status ?? '',
                queueState: step.run?.task?.queueState ?? '',
                agentRole: session.agentRole,
                sessionStatus: session.status,
                startedAt: session.startedAt,
                endedAt: session.endedAt,
                errorMessage: session.errorMessage,
                matches: [] as { turnIndex?: number; createdAt?: Date; snippet: string }[],
            };
            entry.matches.push({
                createdAt: step.completedAt,
                snippet: `Step "${step.sequenceStep?.title ?? 'unknown'}" output: ${snippet(step.outputSummary, input.query)}`,
            });
            grouped.set(session.id, entry);
        }

        const sessions = Array.from(grouped.values())
            .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())
            .slice(0, limit);

        return ok({
            query: input.query,
            totalMatches: sessions.length,
            sessions,
            hint: sessions.length > 0
                ? 'Use the session IDs or task IDs above when inspecting or continuing related work.'
                : `No matches found for tokens [${tokens.join(', ')}]. This task has no persisted prior context — proceed from the current task description.`,
        });
    },
);
