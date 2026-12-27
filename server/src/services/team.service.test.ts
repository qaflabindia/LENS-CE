import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TeamService } from './team.service.js';
import { TeamResolverService } from './team-resolver.service.js';

const state = vi.hoisted(() => ({
    teams: [] as any[],
    teamMembers: [] as any[],
    clusterPersonaMembers: [] as any[],
    projects: [] as any[],
    users: [] as any[],
    tasks: [] as any[],
}));

vi.mock('../lib/prisma.js', () => ({
    default: {
        team: {
            findFirst: vi.fn(async ({ where, include }: any) => {
                const team = state.teams.find((t) => (!where.id || t.id === where.id) && (!where.orgId || t.orgId === where.orgId) && (!where.name || t.name === where.name));
                if (!team) return null;
                const res = { ...team };
                if (include?.members) {
                    res.members = state.teamMembers
                        .filter((m) => m.teamId === team.id && (!where.members?.where?.leftAt || m.leftAt === null))
                        .map((m) => ({
                            ...m,
                            user: state.users.find((u) => u.id === m.userId) || null,
                        }));
                }
                if (include?.personaMembers) {
                    res.personaMembers = state.clusterPersonaMembers
                        .filter((pm) => pm.teamId === team.id)
                        .map((pm) => ({
                            ...pm,
                            persona: { id: pm.personaId, name: 'Agent Persona', role: 'DOER' },
                        }));
                }
                return res;
            }),
            findUnique: vi.fn(async ({ where }: any) => {
                return state.teams.find((t) => t.id === where.id) || null;
            }),
            findMany: vi.fn(async ({ where }: any) => {
                return state.teams
                    .filter((t) => !where.orgId || t.orgId === where.orgId)
                    .map((t) => ({
                        ...t,
                        _count: {
                            members: state.teamMembers.filter((m) => m.teamId === t.id && m.leftAt === null).length,
                            personaMembers: state.clusterPersonaMembers.filter((pm) => pm.teamId === t.id).length,
                            tasks: state.tasks.filter((tk) => tk.teamId === t.id).length,
                        },
                    }));
            }),
            create: vi.fn(async ({ data }: any) => {
                const created = { id: `team-${Date.now()}`, ...data };
                state.teams.push(created);
                return created;
            }),
            updateMany: vi.fn(async ({ where, data }: any) => {
                let count = 0;
                for (const t of state.teams) {
                    if ((!where.id || t.id === where.id) && (!where.orgId || t.orgId === where.orgId)) {
                        Object.assign(t, data);
                        count++;
                    }
                }
                return { count };
            }),
            deleteMany: vi.fn(async ({ where }: any) => {
                const idx = state.teams.findIndex((t) => t.id === where.id);
                if (idx !== -1) {
                    const [deleted] = state.teams.splice(idx, 1);
                    return { count: 1, deleted };
                }
                return { count: 0 };
            }),
        },
        teamMember: {
            findFirst: vi.fn(async ({ where }: any) => {
                return state.teamMembers.find((m) =>
                    (!where.teamId || m.teamId === where.teamId) &&
                    (!where.userId || m.userId === where.userId) &&
                    (where.isReviewer === undefined || m.isReviewer === where.isReviewer) &&
                    (!where.leftAt || m.leftAt === null)
                ) || null;
            }),
            findMany: vi.fn(async ({ where }: any) => {
                return state.teamMembers.filter((m) =>
                    (!where.teamId || m.teamId === where.teamId) &&
                    (!where.leftAt || m.leftAt === null)
                );
            }),
            create: vi.fn(async ({ data }: any) => {
                const created = { id: `tm-${Date.now()}-${Math.random()}`, leftAt: null, isActive: true, ...data };
                state.teamMembers.push(created);
                return created;
            }),
            createMany: vi.fn(async ({ data }: any) => {
                const created = data.map((d: any) => ({
                    id: `tm-${Date.now()}-${Math.random()}`,
                    leftAt: null,
                    isActive: true,
                    ...d,
                }));
                state.teamMembers.push(...created);
                return { count: created.length };
            }),
            update: vi.fn(async ({ where, data }: any) => {
                const member = state.teamMembers.find((m) => m.id === where.id);
                if (member) Object.assign(member, data);
                return member;
            }),
            updateMany: vi.fn(async ({ where, data }: any) => {
                let count = 0;
                for (const m of state.teamMembers) {
                    if ((!where.teamId || m.teamId === where.teamId) &&
                        (!where.userId || m.userId === where.userId) &&
                        (!where.id?.in || where.id.in.includes(m.id)) &&
                        (!where.leftAt || m.leftAt === null)) {
                        Object.assign(m, data);
                        count++;
                    }
                }
                return { count };
            }),
            deleteMany: vi.fn(async ({ where }: any) => {
                const initial = state.teamMembers.length;
                state.teamMembers = state.teamMembers.filter((m) => m.teamId !== where.teamId);
                return { count: initial - state.teamMembers.length };
            }),
        },
        clusterPersonaMember: {
            findMany: vi.fn(async ({ where }: any) => {
                return state.clusterPersonaMembers.filter((pm) => !where.teamId || pm.teamId === where.teamId);
            }),
        },
        project: {
            findFirst: vi.fn(async ({ where }: any) => {
                return state.projects.find((p) => p.id === where.id && (!where.orgId || p.orgId === where.orgId)) || null;
            }),
            create: vi.fn(async ({ data }: any) => {
                const p = { id: `proj-${Date.now()}`, ...data };
                state.projects.push(p);
                return p;
            }),
        },
        user: {
            count: vi.fn(async ({ where }: any) => {
                const ids: string[] = where.id?.in || [];
                return state.users.filter((u) => ids.includes(u.id) && (!where.orgId || u.orgId === where.orgId) && u.isActive).length;
            }),
        },
        task: {
            findMany: vi.fn(async ({ where }: any) => {
                return state.tasks.filter((tk) => !where.teamId || tk.teamId === where.teamId);
            }),
        },
        $transaction: vi.fn(async (cb: any) => {
            const tx = (await import('../lib/prisma.js')).default;
            return cb(tx);
        }),
    },
}));

vi.mock('./audit.service.js', () => ({
    AuditService: {
        logChange: vi.fn().mockResolvedValue(undefined),
    },
}));

describe('TeamService (Cluster Management)', () => {
    beforeEach(() => {
        state.teams = [];
        state.teamMembers = [];
        state.clusterPersonaMembers = [];
        state.projects = [];
        state.users = [
            { id: 'user-doer-1', orgId: 'org-1', firstName: 'Dan', lastName: 'Doer', isActive: true },
            { id: 'user-rev-1', orgId: 'org-1', firstName: 'Rita', lastName: 'Reviewer', isActive: true },
        ];
        state.tasks = [];
    });

    it('enforces formation invariant: requires >=1 Reviewer and >=1 Doer', async () => {
        // Attempt to create a cluster with only Doers
        await expect(
            TeamService.createTeam('org-1', 'admin-1', {
                name: 'Alpha Cluster',
                initialMembers: [{ userId: 'user-doer-1', isReviewer: false }],
            }),
        ).rejects.toThrow('A Cluster must have at least one Reviewer and one Doer.');

        // Attempt to create a cluster with only Reviewers
        await expect(
            TeamService.createTeam('org-1', 'admin-1', {
                name: 'Alpha Cluster',
                initialMembers: [{ userId: 'user-rev-1', isReviewer: true }],
            }),
        ).rejects.toThrow('A Cluster must have at least one Reviewer and one Doer.');
    });

    it('creates cluster successfully when formation invariant is satisfied', async () => {
        const team = await TeamService.createTeam('org-1', 'admin-1', {
            name: 'Alpha Cluster',
            description: 'Core delivery cluster',
            initialMembers: [
                { userId: 'user-doer-1', isReviewer: false, allocationPct: 80 },
                { userId: 'user-rev-1', isReviewer: true, allocationPct: 100 },
            ],
        });

        expect(team).toBeDefined();
        expect(team.name).toBe('Alpha Cluster');
        expect(state.teams).toHaveLength(1);
        expect(state.teamMembers).toHaveLength(2);

        const doerMember = state.teamMembers.find((m) => m.userId === 'user-doer-1');
        expect(doerMember?.allocationPct).toBe(80);
        expect(doerMember?.isReviewer).toBe(false);
    });

    it('exempts General Operations default cluster from formation invariant', async () => {
        const teamId = await TeamService.ensureGeneralOpsTeam('org-1');
        expect(teamId).toBeDefined();
        expect(state.teams).toHaveLength(1);
        expect(state.teams[0].name).toBe('General Operations');
    });

    it('soft-ends member tenure on removeMember instead of hard deleting', async () => {
        state.teams.push({ id: 'team-1', orgId: 'org-1', name: 'Alpha Cluster' });
        state.teamMembers.push(
            { id: 'tm-1', teamId: 'team-1', userId: 'user-doer-1', isReviewer: false, leftAt: null, isActive: true },
            { id: 'tm-2', teamId: 'team-1', userId: 'user-rev-1', isReviewer: true, leftAt: null, isActive: true },
        );

        const res = await TeamService.removeMember('org-1', 'team-1', 'user-doer-1', 'admin-1');
        expect(res.closed).toBe(1);

        const removed = state.teamMembers.find((m) => m.userId === 'user-doer-1');
        expect(removed?.leftAt).not.toBeNull();
        expect(removed?.isActive).toBe(false);
    });

    it('resolves cluster and reviewer automatically via TeamResolverService', async () => {
        state.teams.push({ id: 'team-1', orgId: 'org-1', name: 'Alpha Cluster' });
        state.teamMembers.push(
            { id: 'tm-1', teamId: 'team-1', userId: 'user-doer-1', isReviewer: false, leftAt: null, isActive: true },
            { id: 'tm-2', teamId: 'team-1', userId: 'user-rev-1', isReviewer: true, leftAt: null, isActive: true },
        );

        const dbMock = {
            teamMember: {
                findFirst: vi.fn(async ({ where }: any) => {
                    return state.teamMembers.find((m) =>
                        (!where.userId || m.userId === where.userId) &&
                        (!where.teamId || m.teamId === where.teamId) &&
                        (where.isReviewer === undefined || m.isReviewer === where.isReviewer) &&
                        (where.leftAt === null && m.leftAt === null)
                    ) || null;
                }),
            },
        };

        const resolved = await TeamResolverService.resolveAssignmentContext(dbMock as any, {
            orgId: 'org-1',
            assignedTo: 'user-doer-1',
        });

        expect(resolved.teamId).toBe('team-1');
        expect(resolved.reviewerId).toBe('user-rev-1');
    });
});
