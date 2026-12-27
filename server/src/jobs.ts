import cron from 'node-cron';
import { NotificationService } from './services/notification.service.js';
import { AgentOrchestratorService } from './services/agent-orchestrator.service.js';
import { AuditAnchoringService } from './services/audit-anchoring.service.js';
import { TaskService } from './services/task.service.js';
import { SkillOptEngineService } from './agents/self-evolution/skillopt-engine.service.js';
import { lixedinOutboxService } from './services/lixedin-outbox.service.js';
import prisma from './lib/prisma.js';
import { SYSTEM_ORG_DOMAIN } from './lib/roles.js';

export const initJobs = (orchestrator?: AgentOrchestratorService) => {
    console.log('⏲️  Initializing Background Oracle Jobs...');

    /**
     * Check for deadlines every hour
     * In production, this would be tuned based on volume.
     */
    cron.schedule('0 * * * *', async () => {
        console.log('🔍 Oracle checking SLA compliance and deadlines...');
        await NotificationService.checkAndAlertDeadlines();
        await NotificationService.checkAndAlertQueueStates();
        await NotificationService.checkTaskHeartbeatReminders();
    });

    if (orchestrator) {
        orchestrator.startWatchdog();

        cron.schedule('* * * * *', async () => {
            try {
                const result = await TaskService.autoStartScheduledAgenticRuns();
                if (result.started > 0) {
                    console.log(`[AgenticScheduler] Auto-started ${result.started}/${result.checked} fully agentic task(s).`);
                }
            } catch (err) {
                console.error('[AgenticScheduler] Auto-start scan failed:', err);
            }
        });
    }

    /**
     * Lixedin Exchange outbox — drain every 30 seconds.
     * Sends signed publication packages for publish / update / unpublish events.
     */
    cron.schedule('*/30 * * * * *', async () => {
        try {
            await lixedinOutboxService.drain();
        } catch (err) {
            console.error('[LixedinOutbox] Drain cycle failed:', err);
        }
    });

    /**
     * Daily SkillOpt pipeline — runs at 2 AM to process trajectories accumulated
     * in the previous 72 hours and surface approved skill improvements.
     */
    cron.schedule('0 2 * * *', async () => {
        const engine = new SkillOptEngineService();
        const orgs = await prisma.organization.findMany({ where: { isActive: true }, select: { id: true } });
        for (const org of orgs) {
            try {
                await engine.runForOrg(org.id);
            } catch (err) {
                console.error(`[SkillOpt] Pipeline failed for org ${org.id}:`, err);
            }
        }
    });

    /**
     * Daily trial Hub cleanup — runs at 3 AM.
     * Deactivates expired trial Hubs that have no human users.
     */
    cron.schedule('0 3 * * *', async () => {
        const now = new Date();
        const orgs = await prisma.organization.findMany({
            where: { isActive: true, domain: { not: SYSTEM_ORG_DOMAIN } },
            select: { id: true, name: true, settings: true },
        });
        for (const org of orgs) {
            const settings = org.settings as Record<string, any> | null;
            if (!settings?.trial?.isTrial) continue;
            const expiresAt = settings.trial.expiresAt;
            if (!expiresAt || new Date(expiresAt) > now) continue;
            const humanCount = await prisma.user.count({
                where: { orgId: org.id, email: { not: { startsWith: 'agent-' } } },
            });
            if (humanCount === 0) {
                await prisma.organization.update({ where: { id: org.id }, data: { isActive: false } });
                console.log(`[TrialCleanup] Deactivated expired trial Hub: ${org.name} (${org.id})`);
            }
        }
    });

    /**
     * Daily Audit Anchoring (at midnight)
     */
    cron.schedule('0 0 * * *', async () => {
        console.log('⚓ Anchoring daily audit logs to Merkle tree...');
        const orgs = await prisma.organization.findMany({ select: { id: true } });
        for (const org of orgs) {
            try {
                await AuditAnchoringService.anchorDailyLogs(org.id);
            } catch (err) {
                console.error(`Failed to anchor logs for org ${org.id}:`, err);
            }
        }
    });

    /**
     * Run immediately on startup for dev/testing
     */
    if (process.env.NODE_ENV !== 'production') {
        NotificationService.checkAndAlertDeadlines().catch(console.error);
        NotificationService.checkAndAlertQueueStates().catch(console.error);
        NotificationService.checkTaskHeartbeatReminders().catch(console.error);
        TaskService.autoStartScheduledAgenticRuns().catch(console.error);
    }
};
