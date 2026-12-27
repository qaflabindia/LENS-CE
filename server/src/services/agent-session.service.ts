import prisma from '../lib/prisma.js';
import { Prisma } from '@prisma/client';
import { AppError } from '../lib/app-error.js';
import { getOrchestrator } from './orchestrator-registry.js';
import { AgenticLedgerService } from '../ledger/agentic-ledger.service.js';
import { auditProvenance, type GovernanceActionContext } from '../lib/governance-context.js';
import { AgentRunControlService } from '../agents/control/agent-run-control.service.js';
import { QueueService } from './queue.service.js';
import { getTaskCapabilitiesForRole } from '../agents/index.js';
import { discoverCapabilityHandlers } from '../agents/capabilities/handler-discovery.js';
import { releaseTaskCheckoutForSession } from '../agents/control/agent-session-lifecycle.js';
import type { ConversationMessage, AgentRole } from '../agents/types.js';
import { AgentEventPublisherService } from '../agents/collaboration/agent-event-publisher.service.js';
import {
    matchesCheckpointExpectation,
    type CheckpointExpectation,
} from './checkpoint-expectation.js';

/** Task fields used to construct the scheduler context block + briefing content. */
const TASK_SCHEDULER_SELECT = {
    id: true,
    title: true,
    description: true,
    narration: true,
    status: true,
    assignedTo: true,
    reviewerId: true,
    queueState: true,
    priority: true,
    scheduledDate: true,
    dueDate: true,
    standardTime: true,
    pickedUpAt: true,
    scheduleRequest: {
        select: { id: true, title: true, type: true, frequency: true },
    },
} as const;

const ACTIVE_DELEGATION_STATES = new Set(['PENDING', 'READY', 'ACTIVE', 'RUNNING', 'QUEUED', 'WAITING_FOR_TOOL', 'BLOCKED']);

type TaskSchedulerRow = {
    queueState: string;
    priority: string;
    scheduledDate: Date | null;
    dueDate: Date | null;
    standardTime: number;
    pickedUpAt: Date | null;
    scheduleRequest: { id: string; title: string; type: string; frequency: string } | null;
};

type CommandCenterActor = {
    userId: string;
    role: string;
};

function buildSchedulerContext(task: TaskSchedulerRow) {
    return {
        queueState: task.queueState,
        priority: task.priority,
        scheduledDate: task.scheduledDate,
        dueDate: task.dueDate,
        standardTimeMinutes: task.standardTime,
        pickedUpAt: task.pickedUpAt,
        scheduleId: task.scheduleRequest?.id ?? null,
        scheduleName: task.scheduleRequest?.title ?? null,
        scheduleType: task.scheduleRequest?.type ?? null,
        scheduleFrequency: task.scheduleRequest?.frequency ?? null,
    };
}

async function fetchQueueAggregate() {
    const queue = QueueService.getQueue();
    const concurrency = QueueService.getConcurrency();
    if (!queue) {
        return { waiting: 0, active: 0, delayed: 0, failed: 0, concurrency };
    }
    try {
        const counts = await queue.getJobCounts('waiting', 'active', 'delayed', 'failed');
        return { ...counts, concurrency };
    } catch {
        return { waiting: 0, active: 0, delayed: 0, failed: 0, concurrency };
    }
}

async function fetchQueuePosition(sessionKey: string): Promise<number | null> {
    const queue = QueueService.getQueue();
    if (!queue) return null;
    try {
        const waiting = await queue.getWaiting(0, 99);
        const idx = waiting.findIndex((j: any) => j.data?.sessionKey === sessionKey);
        return idx >= 0 ? idx + 1 : null;
    } catch {
        return null;
    }
}

export class AgentSessionService {
    static async assertCanOperateSession(
        orgId: string,
        sessionId: string,
        actor: { userId: string; role: string },
    ): Promise<void> {
        const session = await prisma.agentSession.findFirst({
            where: { id: sessionId, task: { orgId } },
            select: {
                agentRole: true,
                stepExecution: { select: { selectedUserId: true } },
                task: { select: { assignedTo: true, reviewerId: true } },
            },
        });
        if (!session) throw new AppError('Agent session not found', 404);
        const laneOwnerId = session.stepExecution?.selectedUserId
            ?? (session.agentRole === 'REVIEWER' ? session.task.reviewerId : session.task.assignedTo);
        if (actor.role !== 'ADMIN' && actor.userId !== laneOwnerId) {
            throw new AppError('Only the active lane owner or Admin can control this session', 403);
        }
    }

    static async assertCanReviewCheckpoint(
        orgId: string,
        sessionId: string,
        actor: { userId: string; role: string },
    ): Promise<void> {
        const session = await prisma.agentSession.findFirst({
            where: { id: sessionId, task: { orgId } },
            select: { task: { select: { reviewerId: true } } },
        });
        if (!session) throw new AppError('Agent session not found', 404);
        if (actor.role !== 'ADMIN' && (actor.role !== 'REVIEWER' || session.task.reviewerId !== actor.userId)) {
            throw new AppError('Only the assigned Reviewer or Admin can authorize this checkpoint', 403);
        }
    }

    static async getCommandCenterIndex(orgId: string, actor: CommandCenterActor, query: any = {}) {
        const isMobile = query.surface === 'mobile';
        const [sessions, delegatedTasks] = await Promise.all([
            isMobile ? this.listMobileSessions(orgId, query) : this.listSessions(orgId, query),
            this.listDelegatedTaskIndex(orgId, actor, query),
        ]);

        return {
            sessions,
            delegatedTasks: isMobile
                ? delegatedTasks.map(({ id, title, status, priority, activeLaneCount }) => ({
                    id,
                    title,
                    status,
                    priority,
                    activeLaneCount,
                }))
                : delegatedTasks,
        };
    }

    private static async listMobileSessions(orgId: string, query: any = {}) {
        const { taskId, status, statuses, limit = 50, offset = 0 } = query;
        const statusList = typeof statuses === 'string'
            ? statuses.split(',').map((value) => value.trim().toUpperCase()).filter(Boolean)
            : [];
        const sessions = await prisma.agentSession.findMany({
            where: {
                task: { orgId },
                ...(taskId ? { taskId } : {}),
                ...(statusList.length > 0
                    ? { status: { in: statusList } }
                    : status ? { status: status.toUpperCase() } : {}),
            },
            select: {
                id: true,
                taskId: true,
                agentRole: true,
                status: true,
                modelId: true,
                startedAt: true,
                endedAt: true,
                blockedReason: true,
                summary: true,
                sessionKey: true,
                task: {
                    select: {
                        id: true,
                        title: true,
                        status: true,
                        priority: true,
                    },
                },
            },
            orderBy: { startedAt: 'desc' },
            take: Number(limit),
            skip: Number(offset),
        });
        const activeSessionKeys = new Set(
            (getOrchestrator()?.listActiveSessions() ?? []).map((session) => session.sessionKey),
        );

        return sessions.map((session) => {
            const { sessionKey, ...mobileSession } = session;
            return {
                ...mobileSession,
                isActive: activeSessionKeys.has(sessionKey),
            };
        });
    }

    private static async listDelegatedTaskIndex(orgId: string, actor: CommandCenterActor, query: any = {}) {
        const { start, end, type, status, queueState, includeStale } = query;
        const taskWhere: Prisma.TaskWhereInput = { orgId };
        const shouldIncludeStale = actor.role === 'ADMIN' && includeStale === 'true';

        if (!shouldIncludeStale) {
            taskWhere.staleAt = null;
        }

        if (start || end) {
            taskWhere.scheduledDate = {
                gte: start ? new Date(start as string) : undefined,
                lte: end ? new Date(end as string) : undefined,
            };
        }

        if (type) taskWhere.type = type as Prisma.EnumTaskTypeFilter['equals'];
        if (status) taskWhere.status = status as Prisma.EnumTaskStatusFilter['equals'];
        if (queueState) taskWhere.queueState = queueState as Prisma.EnumTaskQueueStateFilter['equals'];

        if (actor.role === 'DOER') {
            taskWhere.assignedTo = actor.userId;
        } else if (actor.role === 'CLIENT') {
            taskWhere.OR = [
                { createdById: actor.userId },
                { assignedTo: actor.userId },
            ];
        } else if (actor.role === 'REVIEWER') {
            taskWhere.reviewerId = actor.userId;
        }

        const delegations = await prisma.taskExecutionDelegation.findMany({
            where: {
                orgId,
                status: { not: 'REVOKED' },
                task: taskWhere,
            },
            select: {
                id: true,
                taskId: true,
                candidateKind: true,
                status: true,
                task: {
                    select: {
                        id: true,
                        title: true,
                        status: true,
                        priority: true,
                        type: true,
                        queueState: true,
                        scheduledDate: true,
                    },
                },
            },
            orderBy: { task: { scheduledDate: 'desc' } },
        });

        const grouped = new Map<string, {
            id: string;
            title: string;
            status: string;
            priority: string;
            type: string;
            queueState: string | null;
            scheduledDate: Date | null;
            laneCount: number;
            aiAgentCount: number;
            activeLaneCount: number;
        }>();

        for (const delegation of delegations) {
            const existing = grouped.get(delegation.taskId) ?? {
                id: delegation.task.id,
                title: delegation.task.title,
                status: delegation.task.status,
                priority: delegation.task.priority,
                type: delegation.task.type,
                queueState: delegation.task.queueState,
                scheduledDate: delegation.task.scheduledDate,
                laneCount: 0,
                aiAgentCount: 0,
                activeLaneCount: 0,
            };
            existing.laneCount += 1;
            if (delegation.candidateKind === 'AI_AGENT') {
                existing.aiAgentCount += 1;
            }
            if (ACTIVE_DELEGATION_STATES.has(delegation.status)) {
                existing.activeLaneCount += 1;
            }
            grouped.set(delegation.taskId, existing);
        }

        return Array.from(grouped.values()).sort((left, right) => {
            const leftAt = left.scheduledDate?.getTime() ?? 0;
            const rightAt = right.scheduledDate?.getTime() ?? 0;
            return rightAt - leftAt;
        });
    }

    /**
     * List all agent sessions for an organization.
     * Includes both active (in-memory) and historical (database) sessions.
     * Each session is enriched with a schedulerContext (task queue/priority/schedule
     * fields) and queueMeta (BullMQ aggregate counts + per-session queue position).
     */
    static async listSessions(orgId: string, query: any = {}) {
        const { taskId, status, limit = 50, offset = 0 } = query;

        const sessions = await prisma.agentSession.findMany({
            where: {
                task: { orgId },
                ...(taskId ? { taskId } : {}),
                ...(status ? { status: status.toUpperCase() } : {}),
            },
            include: {
                task: { select: TASK_SCHEDULER_SELECT },
            },
            orderBy: { startedAt: 'desc' },
            take: Number(limit),
            skip: Number(offset),
        });

        // Enrich with active state from orchestrator if available
        const orchestrator = getOrchestrator();
        const activeSessions = orchestrator?.listActiveSessions() || [];
        // Key by sessionKey, not taskId: parallel step sub-agents share a taskId
        // so a taskId-keyed map would collapse all but the last active session.
        const activeMap = new Map(activeSessions.map(s => [s.sessionKey, s]));

        // Fetch BullMQ aggregate counts once and build a position map for QUEUED sessions.
        const [aggregateCounts, waitingJobs] = await Promise.all([
            fetchQueueAggregate(),
            (async () => {
                const queue = QueueService.getQueue();
                if (!queue) return [];
                try { return await queue.getWaiting(0, 99); } catch { return []; }
            })(),
        ]);
        const positionMap = new Map<string, number>();
        (waitingJobs as any[]).forEach((j, idx) => {
            if (j.data?.sessionKey) positionMap.set(j.data.sessionKey, idx + 1);
        });

        return sessions.map(s => ({
            ...s,
            isActive: activeMap.has(s.sessionKey),
            activeMetadata: activeMap.get(s.sessionKey) || null,
            schedulerContext: buildSchedulerContext(s.task as unknown as TaskSchedulerRow),
            queueMeta: {
                ...aggregateCounts,
                position: s.status === 'QUEUED' ? (positionMap.get(s.sessionKey) ?? null) : null,
            },
        }));
    }

    /**
     * Get detailed state for a specific session, including events.
     * Enriched with schedulerContext and queueMeta (including BullMQ position for
     * QUEUED sessions).
     */
    static async getSessionDetail(orgId: string, sessionId: string) {
        const session = await prisma.agentSession.findFirst({
            where: { id: sessionId, task: { orgId } },
            include: {
                task: { select: TASK_SCHEDULER_SELECT },
                events: { orderBy: { timestamp: 'asc' } },
            },
        });

        if (!session) {
            throw new AppError('Agent session not found', 404);
        }

        const orchestrator = getOrchestrator();
        const active = orchestrator?.getSession(session.sessionKey) ?? null;

        // Determine which TaskRun to load step executions for:
        // parent DOER sessions store taskRunId directly; step sub-agents carry
        // stepExecutionId whose parent run is fetched below.
        const runIdForSteps = session.taskRunId ?? null;

        // Fetch cryptographic history from Hyperledger Fabric + step executions
        const [ledgerHistory, aggregateCounts, position, stepExecutions] = await Promise.all([
            AgenticLedgerService.getTaskHistory(session.taskId),
            fetchQueueAggregate(),
            session.status === 'QUEUED' ? fetchQueuePosition(session.sessionKey) : Promise.resolve(null),
            runIdForSteps
                ? prisma.taskRunStepExecution.findMany({
                    where: { runId: runIdForSteps },
                    select: {
                        id: true,
                        status: true,
                        selectedMode: true,
                        selectedCandidateKind: true,
                        selectedUserId: true,
                        startedAt: true,
                        completedAt: true,
                        outputSummary: true,
                        sequenceStep: {
                            select: { id: true, title: true, description: true, orderIndex: true, actorRole: true },
                        },
                    },
                    orderBy: { sequenceStep: { orderIndex: 'asc' } },
                })
                : Promise.resolve([]),
        ]);

        return {
            ...session,
            isActive: !!active,
            activeMetadata: active || null,
            capabilities: getTaskCapabilitiesForRole(session.agentRole as AgentRole).map((capability) => ({
                name: capability.name,
                description: capability.description,
                toolset: capability.toolset,
                riskLevel: capability.riskLevel,
                requiresHumanCheckpoint: Boolean(capability.requiresHumanCheckpoint),
            })),
            ledgerHistory,
            schedulerContext: buildSchedulerContext(session.task as unknown as TaskSchedulerRow),
            queueMeta: { ...aggregateCounts, position },
            stepExecutions,
        };
    }

    /**
     * Get only events for a session (for polling/streaming).
     */
    static async getSessionEvents(orgId: string, sessionId: string) {
        const session = await prisma.agentSession.findFirst({
            where: { id: sessionId, task: { orgId } },
            select: { id: true }
        });

        if (!session) {
            throw new AppError('Agent session not found', 404);
        }

        return prisma.agentEvent.findMany({
            where: { agentSessionId: sessionId },
            orderBy: { timestamp: 'asc' }
        });
    }

    /**
     * Cancel an active agent session.
     * Fires the AbortSignal so the running tool-call loop exits at the next turn boundary,
     * then cleans up the orchestrator in-memory map. Does NOT reset task status.
     */
    static async cancelSession(
        orgId: string,
        sessionId: string,
        userId: string,
        reason: string,
        actionContext?: GovernanceActionContext,
        expectation?: CheckpointExpectation,
    ) {
        const session = await prisma.agentSession.findFirst({
            where: { id: sessionId, task: { orgId } },
            select: { id: true, taskId: true, sessionKey: true, status: true, heartbeatRunId: true, summary: true }
        });

        if (!session) throw new AppError('Agent session not found', 404);

        if (['CANCELLED', 'COMPLETED', 'FAILED'].includes(session.status)) {
            throw new AppError('Cannot cancel a session that has already ended', 400);
        }

        if (expectation) {
            assertExpectedCheckpoint(session, expectation);
            const claimed = await prisma.agentSession.updateMany({
                where: {
                    id: session.id,
                    status: 'BLOCKED',
                    summary: { equals: session.summary as Prisma.InputJsonValue },
                },
                data: { status: 'CANCELLED', cancelledAt: new Date() },
            });
            if (claimed.count !== 1) {
                throw new AppError('Checkpoint changed before rejection; refresh and review the active checkpoint', 409);
            }
        }

        // Fire the AbortSignal — the running loop checks this at each turn boundary.
        // Also updates the DB session to CANCELLED.
        await AgentRunControlService.cancelSession(session.sessionKey);

        // Belt-and-suspenders: ensure DB is CANCELLED even if the controller was gone
        // (e.g. session was QUEUED but not yet picked up by the worker).
        await prisma.agentSession.update({
            where: { id: session.id },
            data: {
                status: 'CANCELLED',
                endedAt: new Date(),
                errorMessage: reason || 'Cancelled by operator',
                blockedCategory: null,
                blockedReason: null,
            } as any,
        });
        await releaseTaskCheckoutForSession(session.taskId, session.id);
        if (session.heartbeatRunId) {
            const heartbeat = await prisma.agentHeartbeatRun.findUnique({
                where: { id: session.heartbeatRunId },
                select: { wakeupRequestId: true },
            });
            await prisma.agentHeartbeatRun.updateMany({
                where: { id: session.heartbeatRunId },
                data: {
                    status: 'CANCELLED',
                    finishedAt: new Date(),
                    error: reason || 'Cancelled by operator',
                    blockedCategory: null,
                    blockedReason: null,
                },
            });
            if (heartbeat?.wakeupRequestId) {
                await prisma.agentWakeupRequest.updateMany({
                    where: { id: heartbeat.wakeupRequestId },
                    data: {
                        status: 'CANCELLED',
                        finishedAt: new Date(),
                        error: reason || 'Cancelled by operator',
                    },
                });
            }
        }

        // Clean up the exact in-memory session so step sub-agents sharing a taskId
        // don't survive cancellation and get marked stale by the watchdog.
        const orchestrator = getOrchestrator();
        orchestrator?.removeSessionByKey(session.sessionKey);

        await prisma.auditLog.create({
            data: {
                userId,
                action: 'AGENT_SESSION_CANCELLED',
                entityType: 'AGENT_SESSION',
                entityId: session.id,
                newValue: { reason: reason || 'Cancelled by operator', ...auditProvenance(actionContext) },
            },
        });

        return { success: true };
    }

    static async sendOperatorMessage(orgId: string, sessionId: string, userId: string, message: string, actionContext?: GovernanceActionContext) {
        const trimmed = typeof message === 'string' ? message.trim() : '';
        if (!trimmed) {
            throw new AppError('Message is required', 400);
        }

        const session = await prisma.agentSession.findFirst({
            where: { id: sessionId, task: { orgId } },
            select: { id: true, taskId: true, sessionKey: true, status: true, agentRole: true },
        });

        if (!session) throw new AppError('Agent session not found', 404);
        if (!['QUEUED', 'RUNNING', 'WAITING_FOR_TOOL'].includes(session.status)) {
            throw new AppError('Operator messages can only be sent to active sessions', 400);
        }

        const publisher = new AgentEventPublisherService();
        await publisher.publishOperatorMessage({
            orgId,
            taskId: session.taskId,
            sessionKey: session.sessionKey,
            agentRole: session.agentRole,
        }, trimmed, userId);

        await prisma.auditLog.create({
            data: {
                userId,
                action: 'AGENT_OPERATOR_MESSAGE_SENT',
                entityType: 'AGENT_SESSION',
                entityId: session.id,
                newValue: { message: trimmed, ...auditProvenance(actionContext) },
            },
        });

        return { success: true };
    }

    /**
     * Approve a human checkpoint and re-queue the run from where it halted.
     *
     * Reads the checkpoint state from AgentSession.summary, appends a synthetic
     * "APPROVED" tool result for the blocked capability, and enqueues a new
     * BullMQ job with the resume history. The session transitions BLOCKED → QUEUED.
     */
    static async approveCheckpoint(
        orgId: string,
        sessionId: string,
        userId: string,
        actionContext?: GovernanceActionContext,
        expectation?: CheckpointExpectation,
    ) {
        const session = await prisma.agentSession.findFirst({
            where: { id: sessionId, task: { orgId } },
            select: {
                id: true,
                taskId: true,
                sessionKey: true,
                status: true,
                agentRole: true,
                summary: true,
                heartbeatRunId: true,
            },
        });

        if (!session) throw new AppError('Agent session not found', 404);
        if (session.status !== 'BLOCKED') {
            throw new AppError('Session is not waiting for checkpoint approval', 400);
        }
        // A Supervised chat keeps its waiting call with the conversation, not here.
        if (session.sessionKey.startsWith('chat:')) {
            throw new AppError('This approval is waiting in the agent chat. Answer it there.', 409);
        }

        const cp = session.summary as any;
        if (!cp || cp.checkpointType !== 'HUMAN_CHECKPOINT') {
            throw new AppError('No human checkpoint state found for this session', 400);
        }
        if (expectation) {
            assertExpectedCheckpoint(session, expectation);
        }

        const storedHistory: ConversationMessage[] = cp.conversationHistory ?? [];
        const runCtx = cp.runContext as {
            orgId: string;
            agentRole: AgentRole;
            agentUserId: string;
            sessionKey: string;
            prompt: string;
            systemPrompt?: string | null;
            providerKey?: string | null;
            requestedModel?: string | null;
            heartbeatRunId?: string | null;
        };
        const heartbeatRunId = runCtx.heartbeatRunId ?? session.heartbeatRunId ?? null;

        // Build resume history by appending an operator clearance message.
        //
        // Sentinel IDs (__PROVIDER_ERROR__, __BUDGET_EXCEEDED__, __TURN_LIMIT__) have
        // no matching tool_use block in storedHistory — injecting a tool_result for
        // them would cause the provider to reject the conversation with a 400.
        // For these cases we emit a plain user(text) message instead.
        //
        // For normal human checkpoints the pendingToolCallId matches a real tool_use
        // block in storedHistory, so a proper tool_result is correct.
        const isSentinel = (
            cp.pendingToolCallId === '__PROVIDER_ERROR__' ||
            cp.pendingToolCallId === '__BUDGET_EXCEEDED__' ||
            cp.pendingToolCallId === '__TURN_LIMIT__' ||
            cp.pendingToolCallId === '__PLAN_AUTHORITY__'
        );

        let approvalMessage: ConversationMessage;

        if (isSentinel) {
            const sentinelText =
                cp.pendingToolCallId === '__PROVIDER_ERROR__'
                    ? `RESUMED: Operator (${userId}) cleared the provider error. Continue from last known runtime state.`
                    : cp.pendingToolCallId === '__BUDGET_EXCEEDED__'
                    ? `RESUMED: Operator (${userId}) approved a budget extension. Continue execution.`
                    : cp.pendingToolCallId === '__TURN_LIMIT__'
                    ? `RESUMED: Operator (${userId}) approved a turn limit extension. Continue execution.`
                    : `RESUMED: Operator (${userId}) approved the execution plan. Continue with the approved plan and preserve the same risk boundaries.`;
            approvalMessage = { role: 'user', content: [{ type: 'text', text: sentinelText }] };
        } else {
            approvalMessage = {
                role: 'user',
                content: [{
                    type: 'tool_result',
                    toolCallId: cp.pendingToolCallId,
                    content: `APPROVED: Operator (${userId}) approved execution of ${cp.pendingCapabilityName}.`,
                    isError: false,
                }],
            };
        }

        const resumeMessages: ConversationMessage[] = [...storedHistory, approvalMessage];

        // Reset session to QUEUED and clear checkpoint state.
        const claimed = await prisma.agentSession.updateMany({
            where: {
                id: session.id,
                status: 'BLOCKED',
                summary: { equals: session.summary as Prisma.InputJsonValue },
            },
            data: {
                status: 'QUEUED',
                blockedCategory: null,
                blockedReason: null,
                summary: Prisma.DbNull,
            } as any,
        });
        if (claimed.count !== 1) {
            throw new AppError('Checkpoint changed before approval; refresh and review the active checkpoint', 409);
        }

        await discoverCapabilityHandlers();

        // Re-queue the job with the resume history.
        await QueueService.addAgentTask(session.taskId, {
            orgId: runCtx.orgId,
            agentUserId: runCtx.agentUserId,
            agentRole: runCtx.agentRole,
            sessionKey: runCtx.sessionKey,
            prompt: runCtx.prompt,
            systemPrompt: runCtx.systemPrompt ?? null,
            capabilities: getTaskCapabilitiesForRole(runCtx.agentRole),
            providerKey: runCtx.providerKey ?? null,
            requestedModel: runCtx.requestedModel ?? null,
            heartbeatRunId,
            messages: resumeMessages,
        });

        await prisma.auditLog.create({
            data: {
                userId,
                action: 'AGENT_CHECKPOINT_APPROVED',
                entityType: 'AGENT_SESSION',
                entityId: session.id,
                newValue: {
                    approvedCapability: cp.pendingCapabilityName,
                    pendingToolCallId: cp.pendingToolCallId,
                    ...auditProvenance(actionContext),
                },
            },
        });

        return { success: true, resumedCapability: cp.pendingCapabilityName };
    }

    /**
     * Returns all trust evidence for a session:
     * - DOER / REVIEWER agent DIDs for the org
     * - Verifiable Credentials issued during capability execution (AGENT_SIGNED_*)
     * - Ledger anchor receipts from the AuditLog (ledgerTxId written at claim/submit/approve/reject)
     * - Spawn-tree: root session + direct child sessions with depth and lineage DIDs
     */
    static async getSessionTrust(orgId: string, sessionId: string) {
        const session = await prisma.agentSession.findFirst({
            where: { id: sessionId, task: { orgId } },
            select: {
                id: true,
                sessionKey: true,
                agentRole: true,
                status: true,
                taskId: true,
                spawnDepth: true,
                parentSessionId: true,
                parentAgentDid: true,
                agentUserId: true,
                childSessions: {
                    select: {
                        id: true,
                        sessionKey: true,
                        agentRole: true,
                        status: true,
                        spawnDepth: true,
                        parentAgentDid: true,
                    },
                },
            },
        });

        if (!session) throw new AppError('Agent session not found', 404);

        // Resolve agent DID from the persisted agentUserId on the session (exact agent).
        // Fall back to org-role lookup for sessions created before agentUserId was added.
        let doerDid: string | null = null;
        let reviewerDid: string | null = null;

        if (session.agentUserId) {
            const agentUser = await prisma.user.findUnique({
                where: { id: session.agentUserId },
                select: { did: true, role: true },
            });
            if (agentUser) {
                if ((agentUser.role as string) === 'REVIEWER') {
                    reviewerDid = agentUser.did ?? null;
                } else {
                    doerDid = agentUser.did ?? null;
                }
            }
        } else {
            // Legacy fallback: infer from first org user with matching role
            const agentUsers = await prisma.user.findMany({
                where: { orgId, role: { in: ['DOER', 'REVIEWER'] as any } },
                select: { role: true, did: true },
            });
            doerDid = agentUsers.find((u: any) => u.role === 'DOER')?.did ?? null;
            reviewerDid = agentUsers.find((u: any) => u.role === 'REVIEWER')?.did ?? null;
        }

        // Veramo VCs carried in AgentEvent payload for this session.
        // Includes AGENT_SIGNED_* (step receipts / action credentials) and
        // SESSION_SEALED (execution capsule — P6e).
        const vcEvents = await prisma.agentEvent.findMany({
            where: {
                agentSessionId: sessionId,
                eventType: { in: ['AGENT_SIGNED_ACTION', 'AGENT_SIGNED_SUBMISSION', 'SESSION_SEALED'] as any },
            },
            select: { id: true, eventType: true, timestamp: true, payload: true },
            orderBy: { timestamp: 'asc' },
        });

        const verifiableCredentials = vcEvents
            .filter((e) => {
                const p = e.payload as any;
                return p?.credential || p?.capsuleVC;
            })
            .map((e) => {
                const p = e.payload as any;
                // SESSION_SEALED carries the capsule in payload.capsuleVC
                const vc = p.capsuleVC ?? p.credential;
                // Cast: SESSION_SEALED added to enum via migration; Prisma client
                // is stale until `prisma generate` runs.
                const isSealed = (e.eventType as string) === 'SESSION_SEALED';
                return {
                    id: e.id,
                    eventType: e.eventType,
                    issuedAt: e.timestamp,
                    capabilityName: isSealed
                        ? 'execution_capsule'
                        : (p.capability || p.toolName || p.action || ''),
                    issuerDid: vc?.issuer?.id || vc?.issuer || '',
                    subjectId: vc?.credentialSubject?.id || '',
                    jwtCredential: vc,
                    // Extra metadata for SESSION_SEALED
                    ...(isSealed ? {
                        toolInvocationHashes: p.toolInvocationHashes || [],
                        finalStatus: p.finalStatus,
                    } : {}),
                };
            });

        // AuditLog entries that carry ledger tx IDs for this task
        const TRUST_ACTIONS = [
            'AGENT_TASK_CLAIMED',
            'AGENT_TASK_SUBMITTED',
            'AGENT_TASK_APPROVED',
            'AGENT_TASK_REJECTED',
        ];
        const auditEntries = await prisma.auditLog.findMany({
            where: { entityType: 'TASK', entityId: session.taskId, action: { in: TRUST_ACTIONS } },
            select: { id: true, action: true, newValue: true, timestamp: true },
            orderBy: { timestamp: 'asc' },
        });

        const ledgerAnchors = auditEntries
            .filter((e) => (e.newValue as any)?.ledgerTxId)
            .map((e) => ({
                id: e.id,
                action: e.action,
                ledgerTxId: (e.newValue as any).ledgerTxId as string,
                trustAnchorProvider: (e.newValue as any).trustAnchorProvider ?? null,
                timestamp: e.timestamp,
            }));

        // Spawn tree: root + direct children (depth-1 children cover common use-cases)
        const spawnTree = [
            {
                sessionId: session.id,
                sessionKey: session.sessionKey,
                agentRole: session.agentRole,
                spawnDepth: session.spawnDepth,
                parentAgentDid: session.parentAgentDid,
                status: session.status,
                isRoot: true,
            },
            ...session.childSessions.map((c: any) => ({
                sessionId: c.id,
                sessionKey: c.sessionKey,
                agentRole: c.agentRole,
                spawnDepth: c.spawnDepth,
                parentAgentDid: c.parentAgentDid,
                status: c.status,
                isRoot: false,
            })),
        ];

        return {
            session: {
                id: session.id,
                sessionKey: session.sessionKey,
                agentRole: session.agentRole,
                status: session.status,
                spawnDepth: session.spawnDepth,
                parentSessionId: session.parentSessionId,
                parentAgentDid: session.parentAgentDid,
            },
            agentIdentity: { doerDid, reviewerDid },
            verifiableCredentials,
            ledgerAnchors,
            spawnTree,
        };
    }

    /**
     * Retry a failed or cancelled agent session.
     */
    static async retrySession(orgId: string, sessionId: string, userId: string): Promise<{
        success: true;
        activeSession: {
            taskId: string;
            sessionKey: string;
            agentRole: string;
            startedAt: number;
            startedAtIso: string;
        };
    }> {
        const session = await prisma.agentSession.findFirst({
            where: { id: sessionId, task: { orgId } },
            select: { id: true, taskId: true, status: true }
        });

        if (!session) {
            throw new AppError('Agent session not found', 404);
        }

        const orchestrator = getOrchestrator();
        if (!orchestrator) {
            throw new AppError('Orchestrator not available', 503);
        }

        const activeSession = await orchestrator.retryTask(session.taskId, userId);
        if (!activeSession) {
            throw new AppError('Cannot retry a task without an assigned agent lane', 409);
        }

        return {
            success: true,
            activeSession: {
                taskId: activeSession.taskId,
                sessionKey: activeSession.sessionKey,
                agentRole: activeSession.agentRole,
                startedAt: activeSession.startedAt,
                startedAtIso: new Date(activeSession.startedAt).toISOString(),
            },
        };
    }

    /**
     * Return all persisted turns for a session in chronological order.
     * Access is restricted to ADMIN at the route level.
     */
    static async getSessionTurns(orgId: string, sessionId: string) {
        const session = await prisma.agentSession.findFirst({
            where: { id: sessionId, task: { orgId } },
            select: { sessionKey: true },
        });
        if (!session) throw new AppError('Agent session not found', 404);

        return prisma.agentTurn.findMany({
            where: { sessionKey: session.sessionKey },
            orderBy: { turnIndex: 'asc' },
        });
    }
}

function assertExpectedCheckpoint(
    session: { taskId: string; status: string; summary: Prisma.JsonValue | null },
    expectation: CheckpointExpectation,
) {
    if (!matchesCheckpointExpectation(session, expectation)) {
        throw new AppError('Checkpoint is stale or has been replaced', 409);
    }
}
