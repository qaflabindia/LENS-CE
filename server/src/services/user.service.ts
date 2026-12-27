import bcrypt from 'bcryptjs';
import prisma from '../lib/prisma.js';
import { Prisma, UserRole } from '@prisma/client';
import { AppError } from '../lib/app-error.js';
import { SYSTEM_ORG_DOMAIN } from '../lib/roles.js';
import { licenseService } from '../licensing/index.js';

export type UserMappingInput = {
    teamId: string;
    isReviewer: boolean;
};

export type UserUpdateInput = {
    firstName?: string;
    lastName?: string;
    email?: string;
    role?: UserRole;
    phone?: string | null;
    password?: string;
    emailVerified?: boolean;
    phoneVerified?: boolean;
    verificationRequired?: boolean;
    isActive?: boolean;
    teamMappings?: UserMappingInput[];
    projectIds?: string[];
    holidaySetId?: string | null;
};

export class UserService {
    static async getAllUsers(orgId?: string) {
        return prisma.user.findMany({
            where: {
                ...(orgId ? { orgId } : {}),
                organization: { domain: { not: SYSTEM_ORG_DOMAIN } },
            },
            include: {
                organization: {
                    select: {
                        name: true
                    }
                },
                holidaySet: {
                    select: {
                        id: true,
                        name: true,
                        code: true,
                    }
                }
            },
            orderBy: {
                createdAt: 'desc'
            }
        });
    }

    static async getUserById(id: string) {
        return prisma.user.findUnique({
            where: { id },
            include: {
                organization: true,
                holidaySet: {
                    select: {
                        id: true,
                        name: true,
                        code: true,
                    }
                },
                teamMemberships: {
                    include: {
                        team: { select: { id: true, name: true } }
                    }
                },
                projects: { select: { id: true, name: true } }
            }
        });
    }

    /**
     * Admin-created user: creates user + maps to teams/projects in a transaction
     */
    static async createUser(orgId: string, data: {
        email: string;
        password: string;
        firstName: string;
        lastName: string;
        role: UserRole;
        phone?: string;
        emailVerified?: boolean;
        phoneVerified?: boolean;
        verificationRequired?: boolean;
        teamMappings?: { teamId: string; isReviewer: boolean }[];
        projectIds?: string[];
        holidaySetId?: string | null;
    }) {
        const existing = await prisma.user.findUnique({ where: { email: data.email } });
        if (existing) {
            throw new AppError('A user with this email already exists', 400);
        }

        await UserService.assertMappingsBelongToOrganization(orgId, data);

        // License gate: block if org is at member limit
        await licenseService.checkMemberAllowed(orgId);

        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(data.password, salt);

        return prisma.$transaction(async (tx: any) => {
            const user = await tx.user.create({
                data: {
                    email: data.email,
                    passwordHash: hashedPassword,
                    firstName: data.firstName,
                    lastName: data.lastName,
                    role: data.role,
                    phone: data.phone ?? null,
                    emailVerified: data.emailVerified ?? false,
                    phoneVerified: data.phoneVerified ?? false,
                    verificationRequired: data.verificationRequired ?? true,
                    orgId,
                    holidaySetId: data.holidaySetId ?? null,
                }
            });

            // Map to teams
            if (data.teamMappings && data.teamMappings.length > 0) {
                await tx.teamMember.createMany({
                    data: data.teamMappings.map(m => ({
                        teamId: m.teamId,
                        userId: user.id,
                        isReviewer: m.isReviewer
                    }))
                });
            }

            // Map to projects
            if (data.projectIds && data.projectIds.length > 0) {
                await tx.user.update({
                    where: { id: user.id },
                    data: {
                        projects: {
                            connect: data.projectIds.map(id => ({ id }))
                        }
                    }
                });
            }

            return tx.user.findUnique({
                where: { id: user.id },
                include: {
                    organization: { select: { name: true } },
                    holidaySet: { select: { id: true, name: true, code: true } },
                    teamMemberships: { include: { team: { select: { id: true, name: true } } } },
                    projects: { select: { id: true, name: true } }
                }
            });
        });
    }

    /**
     * Full update: user fields + team mappings + project mappings
     */
    static async updateUser(id: string, orgId: string, data: UserUpdateInput) {
        const { teamMappings, projectIds, password, ...userData } = data;

        await UserService.assertMappingsBelongToOrganization(orgId, data);

        if (userData.email) {
            const existing = await prisma.user.findUnique({
                where: { email: userData.email },
                select: { id: true },
            });
            if (existing && existing.id !== id) {
                throw new AppError('A user with this email already exists', 400);
            }
        }

        const updateData: Prisma.UserUncheckedUpdateInput = { ...userData };
        if (password) {
            const salt = await bcrypt.genSalt(10);
            const hashedPassword = await bcrypt.hash(password, salt);
            updateData.passwordHash = hashedPassword;
        }

        // If phone is being changed, invalidate prior phone verification unless explicitly verifying
        if (updateData.phone !== undefined && updateData.phoneVerified === undefined) {
            updateData.phoneVerified = false;
            updateData.phoneOtp = null;
            updateData.phoneOtpExpiry = null;
        }

        return prisma.$transaction(async (tx) => {
            // Update basic user fields
            await tx.user.update({
                where: { id },
                data: updateData
            });

            // Sync team memberships if provided — transactional: soft-end tenures the
            // user is leaving, open new ones, flip isReviewer in place. Never delete,
            // so the member's history stays with each team.
            if (teamMappings !== undefined) {
                const active = await tx.teamMember.findMany({
                    where: { userId: id, leftAt: null },
                    select: { id: true, teamId: true, isReviewer: true },
                });
                const desired = new Map(teamMappings.map(m => [m.teamId, m.isReviewer]));
                const activeByTeam = new Map(active.map(a => [a.teamId, a]));

                const toClose = active.filter(a => !desired.has(a.teamId)).map(a => a.id);
                if (toClose.length > 0) {
                    await tx.teamMember.updateMany({
                        where: { id: { in: toClose } },
                        data: { leftAt: new Date(), isActive: false },
                    });
                }
                for (const m of teamMappings) {
                    const current = activeByTeam.get(m.teamId);
                    if (!current) {
                        await tx.teamMember.create({ data: { teamId: m.teamId, userId: id, isReviewer: m.isReviewer } });
                    } else if (current.isReviewer !== m.isReviewer) {
                        await tx.teamMember.update({ where: { id: current.id }, data: { isReviewer: m.isReviewer } });
                    }
                }
            }

            // Sync project mappings if provided
            if (projectIds !== undefined) {
                await tx.user.update({
                    where: { id },
                    data: {
                        projects: {
                            set: projectIds.map(pid => ({ id: pid }))
                        }
                    }
                });
            }

            return tx.user.findUnique({
                where: { id },
                include: {
                    organization: { select: { name: true } },
                    holidaySet: { select: { id: true, name: true, code: true } },
                    teamMemberships: { include: { team: { select: { id: true, name: true } } } },
                    projects: { select: { id: true, name: true } }
                }
            });
        });
    }

    private static async assertMappingsBelongToOrganization(
        orgId: string,
        data: { teamMappings?: UserMappingInput[]; projectIds?: string[] },
    ): Promise<void> {
        const teamIds = data.teamMappings?.map(mapping => mapping.teamId) ?? [];
        const projectIds = data.projectIds ?? [];
        if (new Set(teamIds).size !== teamIds.length || new Set(projectIds).size !== projectIds.length) {
            throw new AppError('Project and Cluster mappings must not contain duplicates', 400);
        }

        const [teamCount, projectCount] = await Promise.all([
            teamIds.length === 0
                ? Promise.resolve(0)
                : prisma.team.count({ where: { id: { in: teamIds }, orgId } }),
            projectIds.length === 0
                ? Promise.resolve(0)
                : prisma.project.count({ where: { id: { in: projectIds }, orgId } }),
        ]);

        if (teamCount !== teamIds.length || projectCount !== projectIds.length) {
            throw new AppError('Project and Cluster mappings must belong to the user Hub', 400);
        }
    }

    // Offboarding = DEACTIVATE, never destroy. The user is disabled (auth.login's
    // isActive gate blocks sign-in) and their active team tenures are soft-ended,
    // but their Missions, audit trail, time logs, notifications and membership
    // history are preserved. Returns the user's open Missions so the admin can
    // optionally mark them stale on exit (Step 6 parity).
    static async deleteUser(id: string) {
        return prisma.$transaction(async (tx: any) => {
            await tx.user.update({ where: { id }, data: { isActive: false } });
            await tx.teamMember.updateMany({
                where: { userId: id, leftAt: null },
                data: { leftAt: new Date(), isActive: false },
            });
            const openMissions = await tx.task.findMany({
                where: { assignedTo: id, status: { notIn: ['COMPLETED', 'CANCELLED'] }, staleAt: null },
                select: { id: true, title: true, status: true },
            });
            const user = await tx.user.findUnique({ where: { id } });
            return { user, openMissions };
        });
    }
}
