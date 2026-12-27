import prisma from '../lib/prisma.js';
import { TaskService } from './task.service.js';
import { SchedulerService } from './scheduler.service.js';
import { AgentSessionService } from './agent-session.service.js';
import { WorkforceService } from './workforce.service.js';
import { SkillService } from './skill.service.js';
import { ToolsetService } from './toolset.service.js';
import { AdminProviderService } from './admin-provider.service.js';
import { WorkspaceExplorerService } from './workspace-explorer.service.js';
import { lixProfileService } from './lix-profile.service.js';
import { agenticPersonaProfileService } from './agentic-persona-profile.service.js';
import { NotificationService } from './notification.service.js';

type LensUser = {
    id: string;
    orgId: string;
    role: string;
};

type HubRollup = {
    tasks: unknown[];
    schedules: unknown[];
    teams: unknown[];
    sessions: unknown[];
    workforce: unknown[];
    workforceExceptions: unknown[];
    insights: unknown | null;
    metrics: unknown[];
    lixProfile: Record<string, unknown> | null;
    lixPersonas: unknown[];
    lixDirectory: unknown[];
    skills: unknown[];
    toolsets: unknown[];
    workspaceRoots: unknown[];
    providers: unknown[];
    notifications: unknown[];
    unavailable: string[];
    generatedAt: string;
};

type RollupKey = Exclude<keyof HubRollup, 'unavailable' | 'generatedAt'>;
type RollupEntry<K extends RollupKey = RollupKey> =
    | { key: K; value: HubRollup[K]; failed: false }
    | { key: K; failed: true };

const adminProviderService = new AdminProviderService();
const workspaceExplorer = new WorkspaceExplorerService();

const emptyRollup: Omit<HubRollup, 'unavailable' | 'generatedAt'> = {
    tasks: [],
    schedules: [],
    teams: [],
    sessions: [],
    workforce: [],
    workforceExceptions: [],
    insights: null,
    metrics: [],
    lixProfile: null,
    lixPersonas: [],
    lixDirectory: [],
    skills: [],
    toolsets: [],
    workspaceRoots: [],
    providers: [],
    notifications: [],
};

function isAdminRole(role: string): boolean {
    return role === 'ADMIN' || role === 'SOVEREIGN_ADMIN';
}

async function rollupEntry<K extends RollupKey>(
    key: K,
    loader: Promise<HubRollup[K]>,
): Promise<RollupEntry<K>> {
    try {
        return { key, value: await loader, failed: false };
    } catch {
        return { key, failed: true };
    }
}

export class PlatformDashboardService {
    static async getDashboardRollup(user: LensUser): Promise<HubRollup> {
        const canViewAdminSurfaces = isAdminRole(user.role);
        const includeStale = user.role === 'ADMIN' ? 'true' : 'false';

        const loaders: Array<Promise<RollupEntry>> = [
            rollupEntry('tasks', TaskService.getTasks(user.orgId, user.role, user.id, { includeStale })),
            rollupEntry('metrics', TaskService.getTaskMetrics(user.orgId, { role: user.role, userId: user.id })),
        ];

        if (user.role === 'CLIENT' || canViewAdminSurfaces) {
            loaders.push(rollupEntry('schedules', SchedulerService.getSchedules(user.orgId, user.role === 'CLIENT' ? user.id : undefined)));
        }

        if (canViewAdminSurfaces) {
            loaders.push(
                rollupEntry('teams', this.listTeams(user.orgId)),
                rollupEntry('sessions', AgentSessionService.listSessions(user.orgId, { limit: 50 })),
                rollupEntry('workforce', WorkforceService.getLiveness(user.orgId)),
                rollupEntry('workforceExceptions', WorkforceService.getExceptions(user.orgId, 50)),
                rollupEntry('insights', TaskService.getInsights(user.orgId, 30, { role: user.role, userId: user.id })),
                rollupEntry('lixProfile', lixProfileService.getMyLensProfile(user)),
                rollupEntry('lixPersonas', agenticPersonaProfileService.listVisible(user)),
                rollupEntry('lixDirectory', lixProfileService.listDirectory(user)),
                rollupEntry('skills', SkillService.listSkills(user.orgId)),
                rollupEntry('toolsets', ToolsetService.listAll()),
                rollupEntry('workspaceRoots', workspaceExplorer.getRoots(user)),
                rollupEntry('providers', adminProviderService.listProviders(user.orgId)),
                rollupEntry('notifications', NotificationService.getMyNotifications(user.id, 10)),
            );
        }

        const entries = await Promise.all(loaders);

        const rollup: HubRollup = {
            ...emptyRollup,
            unavailable: [],
            generatedAt: new Date().toISOString(),
        };

        for (const entry of entries) {
            if (entry.failed) {
                rollup.unavailable.push(entry.key);
            } else {
                (rollup as unknown as Record<RollupKey, unknown>)[entry.key] = entry.value;
            }
        }

        return rollup;
    }

    private static async listTeams(orgId: string) {
        return prisma.team.findMany({
            where: { orgId },
            include: {
                members: {
                    select: {
                        id: true,
                        isReviewer: true,
                        allocationPct: true,
                        user: {
                            select: {
                                id: true,
                                firstName: true,
                                lastName: true,
                                email: true,
                                role: true,
                            },
                        },
                    },
                },
                _count: { select: { members: true } },
            },
            orderBy: { name: 'asc' },
        });
    }
}
