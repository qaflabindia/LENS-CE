import prisma from '../lib/prisma.js';
import { AuditService } from './audit.service.js';
import { AppError } from '../lib/app-error.js';

export class TeamService {
    // The system default cluster — catch-all for unassigned work (R7). Exempt from
    // the formation invariant since it must always exist even before it has members.
    static readonly GENERAL_OPS = 'General Operations';

    // R1–R3: a Cluster must have ≥1 active Reviewer AND ≥1 active Doer, else it
    // cannot be formed. The General Operations default is exempt.
    private static assertComposition(members: { isReviewer: boolean }[] | undefined, teamName?: string) {
        if (teamName === this.GENERAL_OPS) return;
        const roster = members ?? [];
        const hasReviewer = roster.some(m => m.isReviewer);
        const hasDoer = roster.some(m => !m.isReviewer);
        if (!hasReviewer || !hasDoer) {
            throw new AppError('A Cluster must have at least one Reviewer and one Doer.', 400);
        }
    }

    private static async assertReferencesBelongToOrganization(
        orgId: string,
        projectId?: string,
        members?: { userId: string }[],
    ) {
        if (projectId) {
            const project = await prisma.project.findFirst({ where: { id: projectId, orgId }, select: { id: true } });
            if (!project) throw new AppError('Project not found in the active Hub', 400);
        }
        const userIds = [...new Set((members ?? []).map((member) => member.userId))];
        if (userIds.length > 0) {
            const userCount = await prisma.user.count({ where: { id: { in: userIds }, orgId, isActive: true } });
            if (userCount !== userIds.length) {
                throw new AppError('Every Cluster member must be active in the current Hub', 400);
            }
        }
    }

    // Ensure the org's General Operations default cluster exists; return its id.
    static async ensureGeneralOpsTeam(orgId: string): Promise<string> {
        const existing = await prisma.team.findFirst({
            where: { orgId, name: this.GENERAL_OPS },
            select: { id: true },
        });
        if (existing) return existing.id;
        const created = await prisma.team.create({
            data: { orgId, name: this.GENERAL_OPS, description: 'Default cluster for unassigned work.' },
            select: { id: true },
        });
        return created.id;
    }
    /**
     * Create a new Virtual Group (Team) with initial members
     */
    static async createTeam(orgId: string, performerId: string, data: {
        name: string;
        description?: string;
        projectId?: string;
        initialMembers?: { userId: string; isReviewer: boolean; allocationPct?: number }[]
    }) {
        const { initialMembers, ...teamData } = data;

        this.assertComposition(initialMembers, data.name);
        await this.assertReferencesBelongToOrganization(orgId, data.projectId, initialMembers);

        return prisma.$transaction(async (tx: any) => {
            const team = await tx.team.create({
                data: {
                    ...teamData,
                    orgId
                }
            });

            if (initialMembers && initialMembers.length > 0) {
                await tx.teamMember.createMany({
                    data: initialMembers.map(m => ({
                        teamId: team.id,
                        userId: m.userId,
                        isReviewer: m.isReviewer,
                        allocationPct: m.allocationPct ?? 100,
                    }))
                });
            }

            await AuditService.logChange(performerId, 'TEAM', team.id, 'CREATE', null, team);

            return team;
        });
    }

    /**
     * Get all teams for an organization
     */
    static async getTeams(orgId: string) {
        return (prisma.team as any).findMany({
            where: { orgId },
            include: {
                project: { select: { name: true } },
                _count: { select: { members: { where: { leftAt: null } }, personaMembers: true, tasks: true } }
            }
        });
    }

    /**
     * Get details for a specific team
     */
    static async getTeamDetails(id: string, orgId: string) {
        return prisma.team.findFirst({
            where: { id, orgId },
            include: {
                project: { select: { name: true } },
                members: {
                    where: { leftAt: null },
                    include: {
                        user: {
                            select: {
                                id: true,
                                firstName: true,
                                lastName: true,
                                email: true,
                                role: true
                            }
                        }
                    }
                },
                personaMembers: {
                    include: {
                        persona: {
                            select: {
                                id: true,
                                name: true,
                                role: true,
                                title: true,
                                status: true
                            }
                        }
                    }
                },
                _count: { select: { tasks: true } }
            }
        });
    }

    /**
     * Add or update a member in a team
     */
    static async addMember(
        orgId: string,
        teamId: string,
        userId: string,
        performerId: string,
        isReviewer: boolean = false,
        allocationPct: number = 100,
    ) {
        await this.assertReferencesBelongToOrganization(orgId, undefined, [{ userId }]);
        const team = await prisma.team.findFirst({ where: { id: teamId, orgId }, select: { id: true } });
        if (!team) throw new AppError('Cluster not found in the active Hub', 404);
        // Re-join opens a NEW tenure row; an existing active tenure just updates its
        // reviewer flag and allocation. Prior (left) tenures are preserved.
        const active = await prisma.teamMember.findFirst({
            where: { teamId, userId, leftAt: null },
            select: { id: true },
        });
        const result = active
            ? await prisma.teamMember.update({ where: { id: active.id }, data: { isReviewer, allocationPct: allocationPct ?? 100 } })
            : await prisma.teamMember.create({ data: { teamId, userId, isReviewer, allocationPct: allocationPct ?? 100 } });

        await AuditService.logChange(performerId, 'TEAM', teamId, 'MEMBER_ADD', null, { userId, isReviewer, allocationPct });

        return result;
    }

    /**
     * Remove a member from a team
     */
    static async removeMember(orgId: string, teamId: string, userId: string, performerId: string) {
        const tenantTeam = await prisma.team.findFirst({ where: { id: teamId, orgId }, select: { id: true } });
        if (!tenantTeam) throw new AppError('Cluster not found in the active Hub', 404);
        // Soft-end the active tenure — never delete, so the membership history and
        // the member's effort stay attributed to this team. Removal always succeeds
        // (people leave); if it leaves the roster non-compliant, we flag it instead
        // of blocking.
        const result = await prisma.teamMember.updateMany({
            where: { teamId, userId, leftAt: null },
            data: { leftAt: new Date(), isActive: false },
        });

        // The exiting member's open Missions in this team — surfaced so the admin can
        // mark them stale on exit (Step 6).
        const openMissions = await prisma.task.findMany({
            where: { teamId, assignedTo: userId, status: { notIn: ['COMPLETED', 'CANCELLED'] }, staleAt: null },
            select: { id: true, title: true, status: true },
        });

        // Does the remaining active roster still satisfy the formation invariant?
        const team = await prisma.team.findUnique({ where: { id: teamId }, select: { name: true } });
        const remaining = await prisma.teamMember.findMany({
            where: { teamId, leftAt: null },
            select: { isReviewer: true },
        });
        const teamNeedsReform = team?.name !== this.GENERAL_OPS
            && (!remaining.some((m: any) => m.isReviewer) || !remaining.some((m: any) => !m.isReviewer));

        await AuditService.logChange(performerId, 'TEAM', teamId, 'MEMBER_REMOVE', { userId },
            { openMissions: openMissions.length, teamNeedsReform });

        return { closed: result.count, openMissions, teamNeedsReform };
    }

    /**
     * Get reviewers for a specific team
     */
    static async getTeamReviewers(teamId: string) {
        return (prisma.teamMember as any).findMany({
            where: {
                teamId,
                isReviewer: true,
                leftAt: null
            },
            include: {
                user: {
                    select: {
                        id: true,
                        firstName: true,
                        lastName: true,
                        email: true
                    }
                }
            }
        });
    }

    /**
     * Map a user to projects
     */
    static async mapUserToProjects(userId: string, projectIds: string[]) {
        return (prisma.user as any).update({
            where: { id: userId },
            data: {
                projects: {
                    set: projectIds.map(id => ({ id }))
                }
            }
        });
    }

    /**
     * Get teams a user belongs to
     */
    static async getUserTeams(orgId: string, userId: string) {
        const memberships = await prisma.teamMember.findMany({
            where: { userId, leftAt: null, team: { orgId } },
            select: {
                isReviewer: true,
                allocationPct: true,
                team: {
                    select: {
                        id: true,
                        name: true,
                        description: true,
                        project: { select: { name: true } }
                    }
                }
            }
        });
        return memberships.map(({ team, ...membership }) => ({ ...team, membership }));
    }

    /**
     * Update an existing team and its members
     */
    static async updateTeam(id: string, orgId: string, performerId: string, data: {
        name?: string;
        description?: string;
        projectId?: string;
        members?: { userId: string; isReviewer: boolean; allocationPct?: number }[];
    }) {
        const { members, ...teamData } = data;
        await this.assertReferencesBelongToOrganization(orgId, data.projectId, members);

        return prisma.$transaction(async (tx: any) => {
            const oldTeam = await tx.team.findFirst({
                where: { id, orgId },
                include: { members: true }
            });

            if (!oldTeam) throw new Error('Team not found');

            // The desired roster (when provided) must satisfy the formation invariant.
            if (members) this.assertComposition(members, teamData.name ?? oldTeam.name);

            await tx.team.updateMany({
                where: { id, orgId },
                data: teamData
            });
            const team = await tx.team.findUnique({
                where: { id }
            });
            if (!team) throw new Error('Team not found');

            if (members) {
                // Diff the desired roster against the ACTIVE roster — close removed
                // tenures (leftAt), open new ones, flip isReviewer in place. Never
                // delete: a member's history stays with the team (transactional).
                const active = await tx.teamMember.findMany({
                    where: { teamId: id, leftAt: null },
                    select: { id: true, userId: true, isReviewer: true, allocationPct: true },
                });
                const desired = new Map(members.map(m => [m.userId, m]));
                const activeByUser = new Map<string, any>(active.map((a: any) => [a.userId, a]));

                const toClose = active.filter((a: any) => !desired.has(a.userId)).map((a: any) => a.id);
                if (toClose.length > 0) {
                    await tx.teamMember.updateMany({
                        where: { id: { in: toClose } },
                        data: { leftAt: new Date(), isActive: false },
                    });
                }
                for (const m of members) {
                    const current = activeByUser.get(m.userId);
                    const alloc = m.allocationPct ?? 100;
                    if (!current) {
                        await tx.teamMember.create({
                            data: {
                                teamId: id,
                                userId: m.userId,
                                isReviewer: m.isReviewer,
                                allocationPct: alloc,
                            }
                        });
                    } else if (current.isReviewer !== m.isReviewer || current.allocationPct !== alloc) {
                        await tx.teamMember.update({
                            where: { id: current.id },
                            data: { isReviewer: m.isReviewer, allocationPct: alloc }
                        });
                    }
                }
            }

            await AuditService.logChange(performerId, 'TEAM', id, 'UPDATE', oldTeam, { ...team, members });

            return team;
        });
    }

    /**
     * Delete a team (Decommission Node)
     */
    static async deleteTeam(id: string, orgId: string, performerId: string) {
        return prisma.$transaction(async (tx: any) => {
            const team = await tx.team.findFirst({
                where: { id, orgId },
                include: { members: true }
            });

            if (!team) throw new Error('Team not found');

            // Delete memberships first
            await tx.teamMember.deleteMany({ where: { teamId: id } });

            // Delete the team
            await tx.team.deleteMany({
                where: { id, orgId }
            });
            const deleted = team;

            await AuditService.logChange(performerId, 'TEAM', id, 'DELETE', team, null);

            return deleted;
        });
    }
}
