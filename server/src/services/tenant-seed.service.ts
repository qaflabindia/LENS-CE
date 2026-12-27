import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';
import { agentPersonaService } from './agent-persona.service.js';

export interface SeedCredential {
    email: string;
    password: string;
}

export interface TenantSeedResult {
    projectId: string;
    projectName: string;
    teamId: string;
    teamName: string;
    doerPersonaId: string;
    reviewerPersonaId: string;
    users: {
        admin: string;
        doer: string;
        reviewer: string;
        client: string;
    };
    /** Plaintext logins for users created by this call. They cannot be recovered later. */
    newCredentials: SeedCredential[];
}

const generatePassword = () => randomBytes(18).toString('base64url');

/**
 * Seeds the full default structure every new tenant needs:
 * project, cluster, execution policy profiles, DOER/REVIEWER agent personas,
 * and the four human seed users (admin, doer, reviewer, client).
 *
 * Safe to call multiple times — all writes are upserts, and users that already
 * exist keep their password.
 */
export async function seedTenantDefaults(
    prisma: PrismaClient,
    orgId: string,
    domain: string,
    createdById: string,
): Promise<TenantSeedResult> {
    const projectId = `default-project-${orgId}`;
    const teamId    = `default-team-${orgId}`;

    // ── Project ──────────────────────────────────────────────────────────────
    const project = await prisma.project.upsert({
        where:  { id: projectId },
        update: {},
        create: {
            id: projectId,
            name: 'General Operations',
            description: 'Default project for all ad-hoc and SLA tasks',
            orgId,
        },
    });

    // ── Cluster ───────────────────────────────────────────────────────────────
    const team = await prisma.team.upsert({
        where:  { id: teamId },
        update: {},
        create: {
            id: teamId,
            name: 'Core Execution Cluster',
            description: 'Default cluster for task delivery',
            projectId: project.id,
            orgId,
        },
    });

    // ── Execution policies ────────────────────────────────────────────────────
    await Promise.all([
        prisma.executionPolicyProfile.upsert({
            where:  { id: `default-doer-policy-${orgId}` },
            update: {},
            create: {
                id: `default-doer-policy-${orgId}`,
                orgId,
                name: 'Default Doer Agent Policy',
                agentRole: 'DOER',
                profile: 'lens-agent-governed',
                riskLevel: 'STANDARD',
                networkAccess: 'RESTRICTED',
                filesystemAccess: 'SANDBOX_WRITE',
                isDefault: true,
                createdById,
            },
        }),
        prisma.executionPolicyProfile.upsert({
            where:  { id: `default-reviewer-policy-${orgId}` },
            update: {},
            create: {
                id: `default-reviewer-policy-${orgId}`,
                orgId,
                name: 'Default Reviewer Agent Policy',
                agentRole: 'REVIEWER',
                profile: 'lens-agent-governed-review',
                riskLevel: 'HIGH',
                humanJudgmentRequired: true,
                networkAccess: 'REVIEW_ONLY',
                filesystemAccess: 'READ_ONLY',
                isDefault: true,
                createdById,
            },
        }),
    ]);

    // ── Human seed users ──────────────────────────────────────────────────────
    const seedEmails = ['admin', 'doer', 'reviewer', 'client'].map((name) => `${name}@${domain}`);
    const existingUsers = await prisma.user.findMany({
        where: { email: { in: seedEmails } },
        select: { email: true },
    });
    const existingEmails = new Set(existingUsers.map((user) => user.email));
    const credentials = seedEmails.map((email) => ({ email, password: generatePassword() }));
    const [adminHash, doerHash, reviewerHash, clientHash] = await Promise.all(
        credentials.map(({ password }) => bcrypt.hash(password, 10)),
    );

    const [admin, doer, reviewer, client] = await Promise.all([
        prisma.user.upsert({
            where:  { email: `admin@${domain}` },
            update: { role: 'ADMIN', emailVerified: true },
            create: {
                email: `admin@${domain}`,
                passwordHash: adminHash,
                firstName: 'Admin',
                lastName: 'User',
                role: 'ADMIN',
                orgId,
                emailVerified: true,
            },
        }),
        prisma.user.upsert({
            where:  { email: `doer@${domain}` },
            update: { role: 'DOER', emailVerified: true },
            create: {
                email: `doer@${domain}`,
                passwordHash: doerHash,
                firstName: 'Doer',
                lastName: 'User',
                role: 'DOER',
                orgId,
                emailVerified: true,
            },
        }),
        prisma.user.upsert({
            where:  { email: `reviewer@${domain}` },
            update: { role: 'REVIEWER', emailVerified: true },
            create: {
                email: `reviewer@${domain}`,
                passwordHash: reviewerHash,
                firstName: 'Reviewer',
                lastName: 'User',
                role: 'REVIEWER',
                orgId,
                emailVerified: true,
            },
        }),
        prisma.user.upsert({
            where:  { email: `client@${domain}` },
            update: { role: 'CLIENT', emailVerified: true },
            create: {
                email: `client@${domain}`,
                passwordHash: clientHash,
                firstName: 'Client',
                lastName: 'User',
                role: 'CLIENT',
                orgId,
                emailVerified: true,
            },
        }),
    ]);

    // ── Agent personas + cluster membership ───────────────────────────────────
    const personas = await agentPersonaService.ensureDefaultPersonas(orgId, team.id);

    // Add human doer and reviewer to cluster (idempotent on the active tenure —
    // the teamId_userId unique was replaced by a partial unique on active rows).
    const seedMember = async (userId: string, isReviewer: boolean) => {
        const active = await prisma.teamMember.findFirst({
            where: { teamId: team.id, userId, leftAt: null },
            select: { id: true },
        });
        return active
            ? prisma.teamMember.update({ where: { id: active.id }, data: { allocationPct: 100, isReviewer } })
            : prisma.teamMember.create({ data: { teamId: team.id, userId, allocationPct: 100, isReviewer } });
    };
    await Promise.all([
        seedMember(doer.id, false),
        seedMember(reviewer.id, true),
    ]);

    return {
        projectId:       project.id,
        projectName:     project.name,
        teamId:          team.id,
        teamName:        team.name,
        doerPersonaId:   personas.doer.id,
        reviewerPersonaId: personas.reviewer.id,
        users: {
            admin:    admin.email,
            doer:     doer.email,
            reviewer: reviewer.email,
            client:   client.email,
        },
        newCredentials: credentials.filter(({ email }) => !existingEmails.has(email)),
    };
}
