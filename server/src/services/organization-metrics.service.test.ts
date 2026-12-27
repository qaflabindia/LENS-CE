import { beforeEach, describe, expect, it, vi } from 'vitest';

const executeRawCalls: Array<any[]> = [];

vi.mock('../lib/prisma.js', () => ({
    default: {
        organizationMetrics: {
            upsert: vi.fn(async () => ({
                orgId: 'org-1',
                runningSessions: 1,
                failedSessions: 0,
                stalledWorkflows: 0,
                queueDepth: 0,
                activeAgents: 1,
                updatedAt: new Date(),
                snapshot: null,
            })),
        },
        $executeRaw: vi.fn(async (...args: any[]) => {
            executeRawCalls.push(args);
            return 1;
        }),
    },
}));

const { OrganizationMetricsService } = await import('./organization-metrics.service.js');
const prismaModule = await import('../lib/prisma.js');
const prisma = (prismaModule as any).default;

// ── OrganizationMetricsService.apply ─────────────────────────────────────────

describe('OrganizationMetricsService.apply', () => {
    let service: InstanceType<typeof OrganizationMetricsService>;

    beforeEach(() => {
        service = new OrganizationMetricsService();
        vi.clearAllMocks();
        executeRawCalls.length = 0;
    });

    it('runs upsert + executeRaw on SessionStarted', async () => {
        await service.apply({ eventType: 'SessionStarted', orgId: 'org-1' });
        expect(prisma.organizationMetrics.upsert).toHaveBeenCalledOnce();
        expect(prisma.$executeRaw).toHaveBeenCalledOnce();
    });

    it('runs upsert + executeRaw on SessionFailed (decrements running, increments failed)', async () => {
        await service.apply({ eventType: 'SessionFailed', orgId: 'org-1' });
        expect(prisma.organizationMetrics.upsert).toHaveBeenCalledOnce();
        expect(prisma.$executeRaw).toHaveBeenCalledOnce();
    });

    it('runs upsert + executeRaw on RecoveryRequested (increments stalledWorkflows)', async () => {
        await service.apply({ eventType: 'RecoveryRequested', orgId: 'org-1' });
        expect(prisma.organizationMetrics.upsert).toHaveBeenCalledOnce();
        expect(prisma.$executeRaw).toHaveBeenCalledOnce();
    });

    it('does nothing on HeartbeatReceived — no DB writes', async () => {
        await service.apply({ eventType: 'HeartbeatReceived', orgId: 'org-1' });
        expect(prisma.$executeRaw).not.toHaveBeenCalled();
        expect(prisma.organizationMetrics.upsert).not.toHaveBeenCalled();
    });

    it('upserts queueDepth from payload on QueueBacklogDetected', async () => {
        await service.apply({
            eventType: 'QueueBacklogDetected',
            orgId: 'org-1',
            payload: { queueDepth: 42 },
        });
        expect(prisma.organizationMetrics.upsert).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { orgId: 'org-1' },
                update: { queueDepth: 42 },
            }),
        );
        expect(prisma.$executeRaw).not.toHaveBeenCalled();
    });
});
