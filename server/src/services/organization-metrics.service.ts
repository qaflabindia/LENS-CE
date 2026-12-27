import type { SupervisionEventType } from '@prisma/client';
import prisma from '../lib/prisma.js';

type MetricEvent = {
    eventType: SupervisionEventType;
    orgId: string;
    payload?: Record<string, unknown> | null;
};

function numberPayload(payload: Record<string, unknown> | null | undefined, key: string): number | null {
    const value = payload?.[key];
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export class OrganizationMetricsService {
    async apply(event: MetricEvent): Promise<void> {
        const queueDepth = numberPayload(event.payload, 'queueDepth')
            ?? numberPayload(event.payload, 'waiting')
            ?? null;

        if (queueDepth !== null) {
            await this.upsertQueueDepth(event.orgId, queueDepth);
            return;
        }

        switch (event.eventType) {
            case 'SessionStarted':
                await this.increment(event.orgId, { runningSessions: 1, activeAgents: 1 });
                return;
            case 'SessionCompleted':
                await this.increment(event.orgId, { runningSessions: -1, activeAgents: -1 });
                return;
            case 'SessionFailed':
            case 'SessionStale':
                await this.increment(event.orgId, { runningSessions: -1, activeAgents: -1, failedSessions: 1 });
                return;
            case 'RecoveryRequested':
                await this.increment(event.orgId, { stalledWorkflows: 1 });
                return;
            case 'RecoveryCompleted':
                await this.increment(event.orgId, { stalledWorkflows: -1 });
                return;
            case 'HeartbeatReceived':
                return;
            default:
                await this.ensureRow(event.orgId);
        }
    }

    async getDashboard(orgId: string) {
        const metrics = await prisma.organizationMetrics.upsert({
            where: { orgId },
            create: { orgId },
            update: {},
        });
        return {
            runningSessions: metrics.runningSessions,
            failedSessions: metrics.failedSessions,
            stalledWorkflows: metrics.stalledWorkflows,
            queueDepth: metrics.queueDepth,
            activeAgents: metrics.activeAgents,
            updatedAt: metrics.updatedAt.toISOString(),
            snapshot: metrics.snapshot,
        };
    }

    private async ensureRow(orgId: string): Promise<void> {
        await prisma.organizationMetrics.upsert({
            where: { orgId },
            create: { orgId },
            update: {},
        });
    }

    private async upsertQueueDepth(orgId: string, queueDepth: number): Promise<void> {
        await prisma.organizationMetrics.upsert({
            where: { orgId },
            create: { orgId, queueDepth },
            update: { queueDepth },
        });
    }

    private async increment(
        orgId: string,
        delta: Partial<Record<'runningSessions' | 'failedSessions' | 'stalledWorkflows' | 'activeAgents', number>>,
    ): Promise<void> {
        await this.ensureRow(orgId);
        await prisma.$executeRaw`
            UPDATE organization_metrics
            SET
                running_sessions = GREATEST(0, running_sessions + ${delta.runningSessions ?? 0}),
                failed_sessions = GREATEST(0, failed_sessions + ${delta.failedSessions ?? 0}),
                stalled_workflows = GREATEST(0, stalled_workflows + ${delta.stalledWorkflows ?? 0}),
                active_agents = GREATEST(0, active_agents + ${delta.activeAgents ?? 0}),
                updated_at = NOW()
            WHERE org_id = ${orgId}
        `;
    }
}

export const organizationMetricsService = new OrganizationMetricsService();
