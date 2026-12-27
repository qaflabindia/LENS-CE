import { hostname } from 'node:os';
import prisma from '../lib/prisma.js';
import { supervisionEventService } from './supervision-event.service.js';

export const LEASE_DURATION_MS = 2 * 60 * 1000;
const LEASE_RENEWAL_WRITE_MS = LEASE_DURATION_MS / 2;

type LeaseTerminalStatus = 'COMPLETED' | 'FAILED' | 'EXPIRED';

interface LeaseHeartbeatContext {
    sessionId: string;
    orgId: string;
    workflowId: string;
    taskId: string;
    leaseId: string;
}

export const workerId = process.env.LENS_WORKER_ID || `${hostname()}:${process.pid}`;

function leaseUntil(now: Date): Date {
    return new Date(now.getTime() + LEASE_DURATION_MS);
}

export class LeaseManagerService {
    private heartbeatContexts = new Map<string, LeaseHeartbeatContext>();
    private lastDurableRenewal = new Map<string, number>();

    async createForSession(input: {
        orgId: string;
        workflowId: string;
        taskId: string;
        sessionId: string;
    }): Promise<void> {
        const lease = await prisma.executionLease.create({
            data: {
                orgId: input.orgId,
                workflowId: input.workflowId,
                taskId: input.taskId,
                sessionId: input.sessionId,
                ownerWorker: null,
                status: 'CREATED',
            },
        });
        await supervisionEventService.publish({
            eventType: 'SessionStarted',
            orgId: input.orgId,
            workflowId: input.workflowId,
            taskId: input.taskId,
            sessionId: input.sessionId,
            leaseId: lease.id,
            traceId: lease.id,
            payload: {
                ownerWorker: null,
                status: 'CREATED',
            },
        });
    }

    async activateBySessionKey(sessionKey: string, now = new Date()): Promise<void> {
        const session = await prisma.agentSession.findUnique({
            where: { sessionKey },
            select: {
                id: true,
                taskId: true,
                taskRunId: true,
                task: { select: { orgId: true, sequenceId: true } },
            },
        });
        if (!session?.task?.orgId) return;

        const workflowId = session.taskRunId ?? session.task.sequenceId ?? session.taskId;
        const lease = await prisma.executionLease.upsert({
            where: { sessionId: session.id },
            create: {
                orgId: session.task.orgId,
                workflowId,
                taskId: session.taskId,
                sessionId: session.id,
                ownerWorker: workerId,
                status: 'ACTIVE',
                heartbeatAt: now,
                leaseUntil: leaseUntil(now),
            },
            update: {
                ownerWorker: workerId,
                status: 'ACTIVE',
                heartbeatAt: now,
                leaseUntil: leaseUntil(now),
            },
        });
        this.heartbeatContexts.set(sessionKey, {
            sessionId: session.id,
            orgId: session.task.orgId,
            workflowId,
            taskId: session.taskId,
            leaseId: lease.id,
        });
        this.lastDurableRenewal.set(sessionKey, now.getTime());
        await supervisionEventService.publish({
            eventType: 'HeartbeatReceived',
            orgId: session.task.orgId,
            workflowId,
            taskId: session.taskId,
            sessionId: session.id,
            leaseId: lease.id,
            traceId: lease.id,
            payload: {
                ownerWorker: workerId,
                heartbeatAt: now.toISOString(),
                leaseUntil: lease.leaseUntil?.toISOString() ?? null,
            },
        });
    }

    async renewBySessionKey(sessionKey: string, now = new Date()): Promise<void> {
        const nextLeaseUntil = leaseUntil(now);
        const heartbeatContext = await this.resolveHeartbeatContext(sessionKey);
        if (!heartbeatContext) return;
        const nowMs = now.getTime();
        const lastDurable = this.lastDurableRenewal.get(sessionKey) ?? 0;
        const shouldPersist = nowMs - lastDurable >= LEASE_RENEWAL_WRITE_MS;

        if (shouldPersist) {
            await prisma.$transaction([
                prisma.agentSession.updateMany({
                    where: { sessionKey },
                    data: { lastHeartbeatAt: now },
                }),
                prisma.executionLease.updateMany({
                    where: { sessionId: heartbeatContext.sessionId },
                    data: {
                        ownerWorker: workerId,
                        status: 'ACTIVE',
                        heartbeatAt: now,
                        leaseUntil: nextLeaseUntil,
                    },
                }),
            ]);
            this.lastDurableRenewal.set(sessionKey, nowMs);
        }

        await supervisionEventService.publishTransient({
            eventType: 'HeartbeatReceived',
            orgId: heartbeatContext.orgId,
            workflowId: heartbeatContext.workflowId,
            taskId: heartbeatContext.taskId,
            sessionId: heartbeatContext.sessionId,
            leaseId: heartbeatContext.leaseId,
            traceId: heartbeatContext.leaseId,
            payload: {
                ownerWorker: workerId,
                heartbeatAt: now.toISOString(),
                leaseUntil: nextLeaseUntil.toISOString(),
                persisted: shouldPersist,
            },
        });
    }

    async settleBySessionKey(sessionKey: string, status: LeaseTerminalStatus, now = new Date()): Promise<void> {
        const session = await prisma.agentSession.findUnique({
            where: { sessionKey },
            select: { id: true },
        });
        if (!session) return;

        const lease = await prisma.executionLease.findUnique({
            where: { sessionId: session.id },
            select: { id: true, orgId: true, workflowId: true, taskId: true },
        });
        await prisma.executionLease.updateMany({
            where: { sessionId: session.id },
            data: {
                status,
                heartbeatAt: now,
                leaseUntil: now,
            },
        });
        if (lease) {
            await supervisionEventService.publish({
                eventType:
                    status === 'COMPLETED' ? 'SessionCompleted' :
                    status === 'EXPIRED' ? 'SessionStale' :
                    'SessionFailed',
                orgId: lease.orgId,
                workflowId: lease.workflowId,
                taskId: lease.taskId,
                sessionId: session.id,
                leaseId: lease.id,
                traceId: lease.id,
                payload: {
                    status,
                    settledAt: now.toISOString(),
                },
            });
        }
        this.heartbeatContexts.delete(sessionKey);
        this.lastDurableRenewal.delete(sessionKey);
    }

    async expireBySessionId(sessionId: string, now = new Date()): Promise<void> {
        const lease = await prisma.executionLease.findUnique({
            where: { sessionId },
            select: { id: true, orgId: true, workflowId: true, taskId: true },
        });
        await prisma.executionLease.updateMany({
            where: { sessionId },
            data: {
                status: 'EXPIRED',
                leaseUntil: now,
            },
        });
        if (lease) {
            await supervisionEventService.publish({
                eventType: 'LeaseExpired',
                orgId: lease.orgId,
                workflowId: lease.workflowId,
                taskId: lease.taskId,
                sessionId,
                leaseId: lease.id,
                traceId: lease.id,
                payload: {
                    expiredAt: now.toISOString(),
                    workerId,
                },
            });
        }
    }

    private async resolveHeartbeatContext(sessionKey: string): Promise<LeaseHeartbeatContext | null> {
        const cached = this.heartbeatContexts.get(sessionKey);
        if (cached) return cached;

        const session = await prisma.agentSession.findUnique({
            where: { sessionKey },
            select: {
                id: true,
                taskId: true,
                taskRunId: true,
                task: { select: { orgId: true, sequenceId: true } },
                executionLease: { select: { id: true, workflowId: true } },
            },
        });
        if (!session?.task?.orgId || !session.executionLease) return null;

        const context: LeaseHeartbeatContext = {
            sessionId: session.id,
            orgId: session.task.orgId,
            workflowId: session.executionLease.workflowId ?? session.taskRunId ?? session.task.sequenceId ?? session.taskId,
            taskId: session.taskId,
            leaseId: session.executionLease.id,
        };
        this.heartbeatContexts.set(sessionKey, context);
        return context;
    }
}

export const leaseManagerService = new LeaseManagerService();
