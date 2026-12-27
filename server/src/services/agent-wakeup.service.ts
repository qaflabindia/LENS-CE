import prisma from '../lib/prisma.js';

// ── Types ─────────────────────────────────────────────────────────────────────

export type WakeupSource = 'ASSIGNMENT' | 'SCHEDULE' | 'MANUAL' | 'APPROVAL_RESOLUTION' | 'COMMENT_MENTION';

export interface CreateWakeupInput {
    orgId: string;
    source: WakeupSource;
    taskId?: string | null;
    personaId?: string | null;
    agentUserId?: string | null;
    delegationId?: string | null;
    sessionId?: string | null;
    requestedById?: string | null;
    contextSnapshot?: Record<string, unknown> | null;
}

export class AgentWakeupService {

    // ── Create ────────────────────────────────────────────────────────────────

    async create(input: CreateWakeupInput) {
        return prisma.agentWakeupRequest.create({
            data: {
                orgId: input.orgId,
                source: input.source,
                taskId: input.taskId ?? null,
                personaId: input.personaId ?? null,
                agentUserId: input.agentUserId ?? null,
                delegationId: input.delegationId ?? null,
                sessionId: input.sessionId ?? null,
                requestedById: input.requestedById ?? null,
                contextSnapshot: (input.contextSnapshot ?? undefined) as any,
                status: 'QUEUED',
            },
        });
    }

    // ── Lifecycle transitions ─────────────────────────────────────────────────

    async claim(id: string, orgId: string) {
        return prisma.agentWakeupRequest.updateMany({
            where: { id, orgId, status: 'QUEUED' },
            data: { status: 'CLAIMED', claimedAt: new Date() },
        });
    }

    async complete(id: string, orgId: string) {
        return prisma.agentWakeupRequest.updateMany({
            where: { id, orgId },
            data: { status: 'COMPLETED', finishedAt: new Date() },
        });
    }

    async fail(id: string, orgId: string, error: string) {
        return prisma.agentWakeupRequest.updateMany({
            where: { id, orgId },
            data: { status: 'FAILED', finishedAt: new Date(), error },
        });
    }

    async cancel(id: string, orgId: string) {
        return prisma.agentWakeupRequest.updateMany({
            where: { id, orgId, status: { in: ['QUEUED', 'CLAIMED', 'BLOCKED'] } },
            data: { status: 'CANCELLED', finishedAt: new Date() },
        });
    }

    // ── Create and open a HeartbeatRun from a wakeup ──────────────────────────

    async openHeartbeatRun(wakeupId: string, orgId: string) {
        const wakeup = await prisma.agentWakeupRequest.findFirst({
            where: { id: wakeupId, orgId },
            select: {
                id: true, source: true, personaId: true,
                agentUserId: true, taskId: true, delegationId: true,
            },
        });
        if (!wakeup) throw new Error('Wakeup request not found.');

        const run = await prisma.agentHeartbeatRun.create({
            data: {
                orgId,
                source: wakeup.source,
                personaId: wakeup.personaId ?? null,
                agentUserId: wakeup.agentUserId ?? null,
                taskId: wakeup.taskId ?? null,
                delegationId: wakeup.delegationId ?? null,
                wakeupRequestId: wakeupId,
                status: 'QUEUED',
            },
        });

        // Claim the wakeup
        await this.claim(wakeupId, orgId);

        return run;
    }

    async startHeartbeatRun(heartbeatRunId: string, orgId: string, sessionId?: string) {
        await prisma.agentHeartbeatRun.updateMany({
            where: { id: heartbeatRunId, orgId },
            data: {
                status: 'RUNNING',
                startedAt: new Date(),
                finishedAt: null,
                blockedCategory: null,
                blockedReason: null,
                ...(sessionId ? { sessionId } : {}),
            } as any,
        });

        // Re-claim the linked wakeup so its status reflects the run is active.
        const run = await prisma.agentHeartbeatRun.findUnique({
            where: { id: heartbeatRunId },
            select: { wakeupRequestId: true },
        });
        if (run?.wakeupRequestId) {
            await prisma.agentWakeupRequest.updateMany({
                where: { id: run.wakeupRequestId, orgId },
                data: { status: 'CLAIMED', finishedAt: null, error: null },
            });
        }
    }

    /**
     * Settle a heartbeat run at any terminal (or non-terminal BLOCKED) state.
     * Handles COMPLETED, FAILED, CANCELLED, BLOCKED, and propagates the
     * matching status to the linked wakeup request when the session is terminal.
     */
    async settleHeartbeatRun(
        heartbeatRunId: string,
        orgId: string,
        opts: {
            status: 'COMPLETED' | 'FAILED' | 'CANCELLED' | 'BLOCKED';
            terminal: boolean;
            error?: string | null;
            blockedCategory?: string | null;
            blockedReason?: string | null;
            sessionAfter?: unknown;
        },
    ) {
        await prisma.agentHeartbeatRun.updateMany({
            where: { id: heartbeatRunId, orgId },
            data: {
                status: opts.status,
                ...(opts.terminal ? { finishedAt: new Date() } : {}),
                ...(opts.error ? { error: opts.error } : {}),
                ...(opts.status === 'BLOCKED'
                    ? { blockedCategory: (opts.blockedCategory ?? 'POLICY_VIOLATION') as any, blockedReason: opts.blockedReason ?? null }
                    : { blockedCategory: null as any, blockedReason: null }
                ),
                ...(opts.sessionAfter != null ? { sessionAfter: opts.sessionAfter as any } : {}),
            } as any,
        });

        if (!opts.terminal) return;

        const run = await prisma.agentHeartbeatRun.findUnique({
            where: { id: heartbeatRunId },
            select: { wakeupRequestId: true },
        });
        if (!run?.wakeupRequestId) return;

        const wakeupStatus =
            opts.status === 'COMPLETED' ? 'COMPLETED' :
            opts.status === 'CANCELLED' ? 'CANCELLED' :
            opts.status === 'BLOCKED'   ? 'BLOCKED'   :
            'FAILED';

        await prisma.agentWakeupRequest.updateMany({
            where: { id: run.wakeupRequestId, orgId },
            data: {
                status: wakeupStatus,
                finishedAt: new Date(),
                ...(opts.error ? { error: opts.error } : {}),
            },
        });
    }

    async completeHeartbeatRun(
        heartbeatRunId: string,
        orgId: string,
        opts?: { usage?: Record<string, unknown>; cost?: number; sessionBefore?: unknown; sessionAfter?: unknown },
    ) {
        await prisma.agentHeartbeatRun.updateMany({
            where: { id: heartbeatRunId, orgId },
            data: {
                status: 'COMPLETED',
                finishedAt: new Date(),
                usage: (opts?.usage ?? undefined) as any,
                cost: opts?.cost ?? null,
                sessionBefore: opts?.sessionBefore ?? undefined,
                sessionAfter: opts?.sessionAfter ?? undefined,
            },
        });

        const run = await prisma.agentHeartbeatRun.findUnique({
            where: { id: heartbeatRunId },
            select: { wakeupRequestId: true },
        });
        if (run?.wakeupRequestId) {
            await this.complete(run.wakeupRequestId, orgId);
        }
    }

    async failHeartbeatRun(heartbeatRunId: string, orgId: string, error: string) {
        await prisma.agentHeartbeatRun.updateMany({
            where: { id: heartbeatRunId, orgId },
            data: { status: 'FAILED', finishedAt: new Date(), error },
        });

        const run = await prisma.agentHeartbeatRun.findUnique({
            where: { id: heartbeatRunId },
            select: { wakeupRequestId: true },
        });
        if (run?.wakeupRequestId) {
            await this.fail(run.wakeupRequestId, orgId, error);
        }
    }

    // ── Queries ───────────────────────────────────────────────────────────────

    async listByTask(taskId: string, orgId: string) {
        return prisma.agentWakeupRequest.findMany({
            where: { taskId, orgId },
            orderBy: { requestedAt: 'desc' },
            include: {
                persona: { select: { id: true, name: true, role: true } },
            },
        });
    }

    async listByPersona(personaId: string, orgId: string) {
        return prisma.agentWakeupRequest.findMany({
            where: { personaId, orgId },
            orderBy: { requestedAt: 'desc' },
            take: 50,
        });
    }
}

export const agentWakeupService = new AgentWakeupService();
