import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { getMyTeams } from './controllers/teams.controller.js';

const state = vi.hoisted(() => {
    const users = new Map<string, any>();
    const tasks = new Map<string, any>();
    const agentSessions = new Map<string, any>();
    const teams = new Map<string, any>();
    const organizations = [
        {
            id: 'org-1',
            name: 'LENS Default Org',
            domain: 'lens.com',
            isActive: true,
            createdAt: new Date('2026-04-03T00:00:00.000Z'),
            fiscalYear: '2026-27',
            fiscalYearStart: new Date('2026-04-01T00:00:00.000Z'),
            fiscalYearEnd: new Date('2027-03-31T23:59:59.000Z'),
        },
        {
            id: 'org-2',
            name: 'Tenant Two',
            domain: 'tenant-two.test',
            isActive: true,
            createdAt: new Date('2026-04-04T00:00:00.000Z'),
            fiscalYear: '2026-27',
            fiscalYearStart: new Date('2026-04-01T00:00:00.000Z'),
            fiscalYearEnd: new Date('2027-03-31T23:59:59.000Z'),
        }
    ];

    return { users, tasks, agentSessions, teams, organizations };
});

vi.mock('./lib/prisma.js', () => {
    const prisma = {
        user: {
            findUnique: vi.fn(async ({ where }: any) => {
                if (where.id) return state.users.get(where.id) ?? null;
                if (where.email) {
                    return [...state.users.values()].find((user) => user.email === where.email) ?? null;
                }
                return null;
            }),
            count: vi.fn(async ({ where }: any) => [...state.users.values()].filter((user) =>
                user.orgId === where.orgId
                && user.isActive === where.isActive
                && where.id.in.includes(user.id)
            ).length),
        },
        task: {
            findFirst: vi.fn(async ({ where }: any) => {
                const task = state.tasks.get(where.id) ?? null;
                return task?.orgId === where.orgId ? task : null;
            }),
            update: vi.fn(async ({ where, data }: any) => ({
                ...state.tasks.get(where.id),
                ...data,
            })),
            findMany: vi.fn(async () => []),
        },
        agentSession: {
            findFirst: vi.fn(async ({ where }: any) => {
                const session = state.agentSessions.get(where.id) ?? null;
                return session?.task?.orgId === where.task?.orgId ? session : null;
            }),
        },
        team: {
            findFirst: vi.fn(async ({ where }: any) => {
                const team = state.teams.get(where.id) ?? null;
                return team?.orgId === where.orgId ? team : null;
            }),
        },
        organization: {
            count: vi.fn(async () => 0),
            findUnique: vi.fn(async ({ where, select }: any) => {
                const org = state.organizations.find((entry) => entry.id === where.id) ?? null;
                if (!org || !select) return org;
                return Object.fromEntries(Object.keys(select).map((key) => [key, org[key as keyof typeof org]]));
            }),
            findMany: vi.fn(async ({ where, select }: any) => {
                const filtered = state.organizations.filter((org) => {
                    if (where?.id) return org.id === where.id;
                    if (where?.isActive !== undefined && !where?.id) return org.isActive === where.isActive;
                    return true;
                });

                return filtered.map((org) => {
                    if (!select) return org;
                    return Object.fromEntries(Object.keys(select).map((key) => [key, org[key as keyof typeof org]]));
                });
            }),
        },
        teamMember: {
            findMany: vi.fn(async () => [
                {
                    isReviewer: true,
                    allocationPct: 100,
                    team: {
                        id: 'team-1',
                        name: 'Core Execution Cluster',
                        description: 'Primary delivery cluster',
                        project: { name: 'General Operations' },
                    },
                },
            ]),
        },
        deviceToken: {
            deleteMany: vi.fn(async () => ({ count: 1 })),
        },
        orgLicense: {
            upsert: vi.fn(async () => ({ id: 'license-1', orgId: 'org-created', status: 'ACTIVE' })),
            findUnique: vi.fn(async () => null),
        },
        subscription: {
            findUnique: vi.fn(async () => null),
        },
        $transaction: vi.fn(async (callback: any) => {
            const tx = {
                organization: {
                    create: vi.fn(async ({ data }: any) => ({
                        id: 'org-created',
                        ...data,
                        isActive: true,
                        createdAt: new Date('2026-04-03T00:00:00.000Z'),
                    })),
                    update: vi.fn(async ({ where, data }: any) => ({
                        id: where.id,
                        ...data,
                    })),
                },
                user: {
                    upsert: vi.fn(async ({ where, create }: any) => ({
                        id: `user-${where.email}`,
                        ...create,
                    })),
                },
                agentProviderConfig: {
                    upsert: vi.fn(async () => ({ id: 'provider-config-1' })),
                },
            };

            return callback(tx);
        }),
    };

    return { default: prisma };
});

vi.mock('./agents/control/agent-provisioning.service.js', () => ({
    AgentProvisioningService: class {
        async provisionAgentUsers() {
            return {
                doerId: 'agent-doer-created',
                reviewerId: 'agent-reviewer-created',
                domain: 'lens.com',
            };
        }
    }
}));

vi.mock('./services/orchestrator-registry.js', () => ({
    getOrchestrator: vi.fn(() => null),
    registerOrchestrator: vi.fn(),
}));

vi.mock('./services/tenant-secret-vault.service.js', () => ({
    TenantSecretVaultService: class {
        async upsertSecret() {
            return { id: 'vault-secret-1' };
        }
    }
}));

vi.mock('./services/tenant-seed.service.js', () => ({
    seedTenantDefaults: vi.fn(async () => ({
        projectId: 'project-id',
        projectName: 'General Operations',
        teamId: 'team-id',
        teamName: 'Core Execution Cluster',
        doerPersonaId: 'doer-persona-id',
        reviewerPersonaId: 'reviewer-persona-id',
        users: {
            admin: 'admin@domain',
            doer: 'doer@domain',
            reviewer: 'reviewer@domain',
            client: 'client@domain',
        },
    })),
}));

const createRes = () => {
    const res: Partial<Response> = {};
    res.status = vi.fn().mockReturnValue(res);
    res.json = vi.fn().mockReturnValue(res);
    res.setHeader = vi.fn().mockReturnValue(res);
    res.send = vi.fn().mockReturnValue(res);
    return res as Response;
};

const createNext = () => vi.fn() as unknown as NextFunction;

describe('HTTP contract tests', () => {
    beforeEach(() => {
        process.env.JWT_SECRET = 'test-secret';
        process.env.JWT_REFRESH_SECRET = 'test-refresh-secret';
        process.env.SOVEREIGN_DOMAIN = 'lens.com';

        state.users.clear();
        state.tasks.clear();
        state.agentSessions.clear();
        state.teams.clear();
        state.users.set('admin-1', {
            id: 'admin-1',
            orgId: 'org-1',
            email: 'admin@lens.com',
            role: 'SOVEREIGN_ADMIN',
            isActive: true,
            firstName: 'Admin',
            lastName: 'User',
        });
        state.users.set('client-1', {
            id: 'client-1',
            orgId: 'org-1',
            email: 'client@lens.com',
            role: 'CLIENT',
            isActive: true,
            firstName: 'Client',
            lastName: 'User',
        });
        state.tasks.set('task-1', {
            id: 'task-1',
            orgId: 'org-1',
            createdById: 'client-1',
            assignedTo: 'doer-1',
            reviewerId: 'reviewer-1',
            title: 'Governed Mission',
            status: 'PENDING',
        });
        state.agentSessions.set('session-doer', {
            id: 'session-doer',
            agentRole: 'DOER',
            stepExecution: null,
            task: state.tasks.get('task-1'),
        });
        state.agentSessions.set('session-reviewer', {
            id: 'session-reviewer',
            agentRole: 'REVIEWER',
            stepExecution: null,
            task: state.tasks.get('task-1'),
        });
        state.teams.set('team-foreign', {
            id: 'team-foreign',
            orgId: 'org-2',
            name: 'Foreign Cluster',
            members: [],
            _count: { tasks: 0 },
        });
        vi.clearAllMocks();
    });

    it('allows sovereign admin org list and create controller flows', async () => {
        const { requireSovereignAdmin } = await import('./middleware/sovereignAdmin.middleware.js');
        const { getAllOrganizations, createOrganization } = await import('./controllers/organization.controller.js');

        const req = {
            user: state.users.get('admin-1'),
            body: {
                name: 'Created Org',
                domain: 'created.local',
                providerKind: 'ANTHROPIC',
                providerModel: 'claude-sonnet-4-6',
                providerAuthReference: 'ANTHROPIC_API_KEY',
                providerSecretValue: 'tenant-secret',
            },
        } as unknown as Request;
        const res = createRes();
        const next = createNext();

        requireSovereignAdmin(req, res, next);
        expect((next as any).mock.calls[0]?.[0]).toBeUndefined();

        await getAllOrganizations(req, res, next);
        expect(res.status).toHaveBeenCalledWith(200);

        await createOrganization(req, res, next);
        expect(res.status).toHaveBeenCalledWith(201);
        expect((res.json as any).mock.calls.at(-1)?.[0]?.data?.agentUsers?.doerId).toBe('agent-doer-created');
    });

    it('rejects non-sovereign users from organization management', async () => {
        const { requireSovereignAdmin } = await import('./middleware/sovereignAdmin.middleware.js');

        const req = {
            user: state.users.get('client-1'),
        } as unknown as Request;
        const res = createRes();
        const next = createNext();

        requireSovereignAdmin(req, res, next);
        const error = (next as any).mock.calls[0][0];
        expect(error.statusCode).toBe(403);
        expect(error.message).toContain('Sovereign Admin');
    });

    it('resolves active tenant from request header only for sovereign admins', async () => {
        const { protect } = await import('./middleware/auth.middleware.js');
        const sovereignToken = jwt.sign(
            { userId: 'admin-1', orgId: 'org-1', email: 'admin@lens.com', role: 'SOVEREIGN_ADMIN' },
            process.env.JWT_SECRET!,
            { expiresIn: '15m' },
        );
        const clientToken = jwt.sign(
            { userId: 'client-1', orgId: 'org-1', email: 'client@lens.com', role: 'CLIENT' },
            process.env.JWT_SECRET!,
            { expiresIn: '15m' },
        );

        const sovereignReq = {
            headers: {
                authorization: `Bearer ${sovereignToken}`,
                'x-lens-tenant-id': 'org-2',
            },
        } as unknown as Request;
        const sovereignNext = createNext();

        await protect(sovereignReq, createRes(), sovereignNext);
        expect((sovereignNext as any).mock.calls[0]?.[0]).toBeUndefined();
        expect(sovereignReq.user?.homeOrgId).toBe('org-1');
        expect(sovereignReq.user?.orgId).toBe('org-2');
        expect(sovereignReq.tenantContext?.isOverride).toBe(true);

        const clientReq = {
            headers: {
                authorization: `Bearer ${clientToken}`,
                'x-lens-tenant-id': 'org-2',
            },
        } as unknown as Request;
        const clientNext = createNext();

        await protect(clientReq, createRes(), clientNext);
        expect((clientNext as any).mock.calls[0][0].statusCode).toBe(403);
    });

    it('limits unverified sessions to identity verification routes', async () => {
        const { protect, protectVerification } = await import('./middleware/auth.middleware.js');
        state.users.set('unverified-1', {
            id: 'unverified-1',
            orgId: 'org-1',
            email: 'unverified@lens.com',
            role: 'CLIENT',
            isActive: true,
            firstName: 'Unverified',
            lastName: 'User',
            verificationRequired: true,
            emailVerified: false,
            phoneVerified: false,
        });
        const token = jwt.sign(
            { userId: 'unverified-1', orgId: 'org-1', email: 'unverified@lens.com', role: 'CLIENT' },
            process.env.JWT_SECRET!,
            { expiresIn: '15m' },
        );
        const regularReq = {
            headers: { authorization: `Bearer ${token}` },
        } as unknown as Request;
        const regularNext = createNext();

        await protect(regularReq, createRes(), regularNext);
        const regularError = (regularNext as any).mock.calls[0][0];
        expect(regularError.statusCode).toBe(403);
        expect(regularError.details?.code).toBe('NOT_VERIFIED');

        const verificationReq = {
            headers: { authorization: `Bearer ${token}` },
        } as unknown as Request;
        const verificationNext = createNext();

        await protectVerification(verificationReq, createRes(), verificationNext);
        expect((verificationNext as any).mock.calls[0]?.[0]).toBeUndefined();
        expect(verificationReq.user?.id).toBe('unverified-1');
    });

    it('revokes refresh tokens on logout', async () => {
        const { AuthService } = await import('./services/auth.service.js');
        const { signRefreshToken } = await import('./lib/jwt.js');
        const refreshToken = signRefreshToken({
            userId: 'client-1',
            orgId: 'org-1',
            email: 'client@lens.com',
            role: 'CLIENT',
        });

        await expect(AuthService.refreshAccessToken(refreshToken)).resolves.toMatchObject({
            hasAgenticAccess: expect.any(Boolean),
        });

        await AuthService.logout(refreshToken);

        await expect(AuthService.refreshAccessToken(refreshToken)).rejects.toMatchObject({
            statusCode: 401,
        });
    });

    it('limits Mission detail edits to the creator or Admin', async () => {
        const { updateTask } = await import('./controllers/tasks.controller.js');
        const deniedReq = {
            user: {
                id: 'reviewer-1',
                orgId: 'org-1',
                role: 'REVIEWER',
            },
            params: { id: 'task-1' },
            body: { title: 'Unauthorized edit' },
        } as unknown as Request;
        const deniedNext = createNext();

        await updateTask(deniedReq, createRes(), deniedNext);
        const deniedError = (deniedNext as any).mock.calls[0][0];
        expect(deniedError.statusCode).toBe(403);

        const allowedReq = {
            user: state.users.get('client-1'),
            params: { id: 'task-1' },
            body: { title: 'Creator edit' },
        } as unknown as Request;
        const allowedRes = createRes();
        const allowedNext = createNext();

        await updateTask(allowedReq, allowedRes, allowedNext);
        expect((allowedNext as any).mock.calls).toHaveLength(0);
        expect(allowedRes.status).toHaveBeenCalledWith(200);
        expect((allowedRes.json as any).mock.calls[0][0].data.title).toBe('Creator edit');
    });

    it('limits Persona session controls to the active lane owner or Admin', async () => {
        const { AgentSessionService } = await import('./services/agent-session.service.js');

        await expect(AgentSessionService.assertCanOperateSession(
            'org-1',
            'session-doer',
            { userId: 'reviewer-1', role: 'REVIEWER' },
        )).rejects.toMatchObject({ statusCode: 403 });

        await expect(AgentSessionService.assertCanOperateSession(
            'org-1',
            'session-doer',
            { userId: 'doer-1', role: 'DOER' },
        )).resolves.toBeUndefined();

        await expect(AgentSessionService.assertCanOperateSession(
            'org-1',
            'session-doer',
            { userId: 'admin-user', role: 'ADMIN' },
        )).resolves.toBeUndefined();
    });

    it('limits checkpoint authorization to the assigned Reviewer or Admin', async () => {
        const { AgentSessionService } = await import('./services/agent-session.service.js');

        await expect(AgentSessionService.assertCanReviewCheckpoint(
            'org-1',
            'session-reviewer',
            { userId: 'reviewer-2', role: 'REVIEWER' },
        )).rejects.toMatchObject({ statusCode: 403 });

        await expect(AgentSessionService.assertCanReviewCheckpoint(
            'org-1',
            'session-reviewer',
            { userId: 'reviewer-1', role: 'REVIEWER' },
        )).resolves.toBeUndefined();
    });

    it('returns only active clusters for the current tenant member', async () => {
        const { default: prisma } = await import('./lib/prisma.js');
        const req = {
            user: {
                ...state.users.get('client-1'),
                homeOrgId: 'org-1',
                isSovereignAdmin: false,
            },
        } as unknown as Request;
        const res = createRes();
        const next = createNext();

        await getMyTeams(req, res, next);

        expect((next as any).mock.calls[0]?.[0]).toBeUndefined();
        expect(prisma.teamMember.findMany).toHaveBeenCalledWith(expect.objectContaining({
            where: { userId: 'client-1', leftAt: null, team: { orgId: 'org-1' } },
        }));
        expect((res.json as any).mock.calls[0][0].data[0]).toMatchObject({
            id: 'team-1',
            name: 'Core Execution Cluster',
            membership: { isReviewer: true, allocationPct: 100 },
        });
    });

    it('does not expose Cluster detail across Hub boundaries', async () => {
        const { getTeamDetails } = await import('./controllers/teams.controller.js');
        const req = {
            user: { id: 'client-1', orgId: 'org-1', role: 'CLIENT' },
            params: { id: 'team-foreign' },
        } as unknown as Request;
        const next = createNext();

        await getTeamDetails(req, createRes(), next);

        expect((next as any).mock.calls[0][0]).toMatchObject({
            statusCode: 404,
            message: 'Cluster not found',
        });
    });

    it('limits Cluster membership mutations to Admin', async () => {
        const { addMember } = await import('./controllers/teams.controller.js');
        const req = {
            user: { id: 'reviewer-1', orgId: 'org-1', role: 'REVIEWER' },
            body: { teamId: 'team-1', userId: 'client-1', isReviewer: false },
        } as unknown as Request;
        const next = createNext();

        await addMember(req, createRes(), next);

        expect((next as any).mock.calls[0][0]).toMatchObject({
            statusCode: 403,
            message: 'Only Admins can manage Cluster members',
        });
    });

    it('keeps all-status XLSX exports in the same filtered report scope', async () => {
        const { exportXlsx } = await import('./controllers/reports.controller.js');
        const { default: prisma } = await import('./lib/prisma.js');
        const req = {
            user: { id: 'client-1', orgId: 'org-1', role: 'CLIENT' },
            query: {
                period: 'custom',
                from: '2026-06-01',
                to: '2026-06-30',
                projectId: 'project-1',
                teamId: 'team-1',
            },
        } as unknown as Request;
        const res = createRes();
        const next = createNext();

        await exportXlsx(req, res, next);

        expect((next as any).mock.calls).toHaveLength(0);
        const taskWhere = (prisma.task.findMany as any).mock.calls[0][0].where;
        expect(JSON.stringify(taskWhere)).not.toContain('"status":"COMPLETED"');
        expect(JSON.stringify(taskWhere)).toContain('"projectId":"project-1"');
        expect(JSON.stringify(taskWhere)).toContain('"teamId":"team-1"');
        expect(res.send).toHaveBeenCalled();
    });

    it('unregisters only the current user device token', async () => {
        const { unregisterDevice } = await import('./controllers/notifications.controller.js');
        const { default: prisma } = await import('./lib/prisma.js');
        const req = {
            user: {
                ...state.users.get('client-1'),
                homeOrgId: 'org-1',
                isSovereignAdmin: false,
            },
            params: { token: 'apns-token-1' },
        } as unknown as Request;
        const res = createRes();
        const next = createNext();

        await unregisterDevice(req, res, next);

        expect((next as any).mock.calls[0]?.[0]).toBeUndefined();
        expect(prisma.deviceToken.deleteMany).toHaveBeenCalledWith({
            where: { userId: 'client-1', token: 'apns-token-1' },
        });
        expect(res.status).toHaveBeenCalledWith(200);
    });

});
