import { createHash } from 'node:crypto';
import prisma from '../lib/prisma.js';
import { agenticPersonaProfileService } from './agentic-persona-profile.service.js';

// ── Types ─────────────────────────────────────────────────────────────────────

export interface CreatePersonaInput {
    orgId: string;
    name: string;
    role: 'RECEIVER' | 'DOER' | 'REVIEWER';
    title?: string | null;
    reportsToPersonaId?: string | null;
    capabilities?: Record<string, unknown> | null;
    providerConfig?: Record<string, unknown> | null;
    runtimeConfig?: Record<string, unknown> | null;
    heartbeatPolicy?: Record<string, unknown> | null;
    budgetLimit?: number | null;
    creatorUserId?: string;
}

export interface UpdatePersonaInput {
    name?: string;
    title?: string | null;
    role?: 'RECEIVER' | 'DOER' | 'REVIEWER';
    reportsToPersonaId?: string | null;
    capabilities?: Record<string, unknown> | null;
    providerConfig?: Record<string, unknown> | null;
    runtimeConfig?: Record<string, unknown> | null;
    heartbeatPolicy?: Record<string, unknown> | null;
    budgetLimit?: number | null;
}

export interface BudgetCheckResult {
    allowed: boolean;
    reason?: string;
    remainingBudget?: number;
}

type AgenticPersonaRole = 'DOER' | 'REVIEWER';

const DEFAULT_PERSONA_PROFILE: Record<AgenticPersonaRole, { name: string; title: string; isReviewer: boolean }> = {
    DOER: {
        name: 'LENS Doer Persona',
        title: 'Default execution persona for autonomous and delegated task work',
        isReviewer: false,
    },
    REVIEWER: {
        name: 'LENS Reviewer Persona',
        title: 'Default review persona for checker and audit work',
        isReviewer: true,
    },
};

function defaultPersonaId(orgId: string, role: AgenticPersonaRole) {
    const hex = createHash('sha256').update(`lens-default-persona:${orgId}:${role}`).digest('hex');
    const variant = ((parseInt(hex.slice(16, 18), 16) & 0x3f) | 0x80).toString(16).padStart(2, '0');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(18, 20)}-${hex.slice(20, 32)}`;
}

export class AgentPersonaService {

    // ── CRUD ──────────────────────────────────────────────────────────────────

    async create(input: CreatePersonaInput) {
        if (input.reportsToPersonaId) {
            const parent = await prisma.agentPersona.findFirst({
                where: { id: input.reportsToPersonaId, orgId: input.orgId },
                select: { id: true },
            });
            if (!parent) {
                throw new Error('Parent persona not found in this organization.');
            }
        }

        const persona = await prisma.agentPersona.create({
            data: {
                orgId: input.orgId,
                name: input.name,
                role: input.role,
                title: input.title ?? null,
                reportsToPersonaId: input.reportsToPersonaId ?? null,
                capabilities: (input.capabilities ?? undefined) as any,
                providerConfig: (input.providerConfig ?? undefined) as any,
                runtimeConfig: (input.runtimeConfig ?? undefined) as any,
                heartbeatPolicy: (input.heartbeatPolicy ?? undefined) as any,
                budgetLimit: input.budgetLimit ?? null,
            },
        });

        await agenticPersonaProfileService.ensurePassport(input.orgId, persona.id, input.creatorUserId);

        return persona;
    }

    async list(orgId: string) {
        return prisma.agentPersona.findMany({
            where: { orgId },
            orderBy: { createdAt: 'asc' },
            include: {
                reportsToPersona: { select: { id: true, name: true, role: true } },
                clusterMemberships: {
                    include: { team: { select: { id: true, name: true } } },
                },
            },
        });
    }

    async ensureDefaultPersonas(orgId: string, teamId?: string | null) {
        const [doer, reviewer] = await Promise.all([
            this.upsertDefaultPersona(orgId, 'DOER'),
            this.upsertDefaultPersona(orgId, 'REVIEWER'),
        ]);

        if (teamId) {
            await Promise.all([
                this.addToCluster(doer.id, teamId, orgId, { allocationPct: 100, isReviewer: false }),
                this.addToCluster(reviewer.id, teamId, orgId, { allocationPct: 100, isReviewer: true }),
            ]);
        }

        return { doer, reviewer };
    }

    async resolveForDispatch(orgId: string, role: AgenticPersonaRole, teamId?: string | null) {
        const clustered = teamId
            ? await prisma.agentPersona.findFirst({
                where: {
                    orgId,
                    role,
                    status: 'ACTIVE',
                    clusterMemberships: { some: { teamId } },
                },
                orderBy: { createdAt: 'asc' },
            })
            : null;

        if (clustered) return clustered;

        const orgDefault = await prisma.agentPersona.findFirst({
            where: { orgId, role, status: 'ACTIVE' },
            orderBy: { createdAt: 'asc' },
        });

        if (orgDefault) return orgDefault;

        const defaults = await this.ensureDefaultPersonas(orgId, teamId);
        return role === 'REVIEWER' ? defaults.reviewer : defaults.doer;
    }

    async get(id: string, orgId: string) {
        const persona = await prisma.agentPersona.findFirst({
            where: { id, orgId },
            include: {
                reportsToPersona: { select: { id: true, name: true, role: true } },
                directReports: { select: { id: true, name: true, role: true, status: true } },
                clusterMemberships: {
                    include: { team: { select: { id: true, name: true } } },
                },
            },
        });
        if (!persona) throw new Error('Persona not found.');
        return persona;
    }

    async update(id: string, orgId: string, input: UpdatePersonaInput) {
        const existing = await prisma.agentPersona.findFirst({ where: { id, orgId }, select: { id: true } });
        if (!existing) throw new Error('Persona not found.');

        if (input.reportsToPersonaId) {
            if (input.reportsToPersonaId === id) throw new Error('A persona cannot report to itself.');
            const parent = await prisma.agentPersona.findFirst({
                where: { id: input.reportsToPersonaId, orgId },
                select: { id: true },
            });
            if (!parent) throw new Error('Parent persona not found in this organization.');
        }

        return prisma.agentPersona.update({
            where: { id },
            data: {
                ...(input.name !== undefined && { name: input.name }),
                ...(input.title !== undefined && { title: input.title }),
                ...(input.role !== undefined && { role: input.role }),
                ...(input.reportsToPersonaId !== undefined && { reportsToPersonaId: input.reportsToPersonaId }),
                ...(input.capabilities !== undefined && { capabilities: (input.capabilities ?? undefined) as any }),
                ...(input.providerConfig !== undefined && { providerConfig: (input.providerConfig ?? undefined) as any }),
                ...(input.runtimeConfig !== undefined && { runtimeConfig: (input.runtimeConfig ?? undefined) as any }),
                ...(input.heartbeatPolicy !== undefined && { heartbeatPolicy: (input.heartbeatPolicy ?? undefined) as any }),
                ...(input.budgetLimit !== undefined && { budgetLimit: input.budgetLimit }),
            },
        });
    }

    async remove(id: string, orgId: string) {
        const existing = await prisma.agentPersona.findFirst({ where: { id, orgId }, select: { id: true } });
        if (!existing) throw new Error('Persona not found.');
        await prisma.clusterPersonaMember.deleteMany({ where: { personaId: id } });
        await prisma.agentPersona.delete({ where: { id } });
    }

    // ── Cluster membership ────────────────────────────────────────────────────

    async addToCluster(personaId: string, teamId: string, orgId: string, opts?: { allocationPct?: number; isReviewer?: boolean }) {
        const persona = await prisma.agentPersona.findFirst({ where: { id: personaId, orgId }, select: { id: true } });
        if (!persona) throw new Error('Persona not found.');

        const team = await prisma.team.findFirst({ where: { id: teamId, orgId }, select: { id: true } });
        if (!team) throw new Error('Cluster not found.');

        return prisma.clusterPersonaMember.upsert({
            where: { teamId_personaId: { teamId, personaId } },
            create: {
                teamId,
                personaId,
                allocationPct: opts?.allocationPct ?? 100,
                isReviewer: opts?.isReviewer ?? false,
            },
            update: {
                allocationPct: opts?.allocationPct ?? 100,
                isReviewer: opts?.isReviewer ?? false,
            },
        });
    }

    async removeFromCluster(personaId: string, teamId: string, orgId: string) {
        const persona = await prisma.agentPersona.findFirst({ where: { id: personaId, orgId }, select: { id: true } });
        if (!persona) throw new Error('Persona not found.');
        await prisma.clusterPersonaMember.deleteMany({ where: { teamId, personaId } });
    }

    // ── Budget gate ───────────────────────────────────────────────────────────

    async checkBudget(personaId: string, orgId: string): Promise<BudgetCheckResult> {
        const persona = await prisma.agentPersona.findFirst({
            where: { id: personaId, orgId },
            select: { id: true, status: true, budgetLimit: true, spendToDate: true, pauseReason: true },
        });

        if (!persona) return { allowed: false, reason: 'Persona not found.' };

        if (persona.status === 'PAUSED') {
            return { allowed: false, reason: persona.pauseReason ?? 'Persona is paused.' };
        }

        if (persona.status === 'DISABLED') {
            return { allowed: false, reason: 'Persona is disabled.' };
        }

        if (persona.budgetLimit !== null && persona.spendToDate >= persona.budgetLimit) {
            return {
                allowed: false,
                reason: `Persona budget exhausted (spent ${persona.spendToDate.toFixed(4)}, limit ${persona.budgetLimit.toFixed(4)}).`,
                remainingBudget: 0,
            };
        }

        return {
            allowed: true,
            remainingBudget: persona.budgetLimit !== null
                ? Math.max(0, persona.budgetLimit - persona.spendToDate)
                : undefined,
        };
    }

    // ── Pause / resume ────────────────────────────────────────────────────────

    async pause(id: string, orgId: string, reason?: string) {
        const existing = await prisma.agentPersona.findFirst({ where: { id, orgId }, select: { id: true } });
        if (!existing) throw new Error('Persona not found.');
        return prisma.agentPersona.update({
            where: { id },
            data: { status: 'PAUSED', pauseReason: reason ?? null, pausedAt: new Date() },
        });
    }

    async resume(id: string, orgId: string) {
        const existing = await prisma.agentPersona.findFirst({ where: { id, orgId }, select: { id: true } });
        if (!existing) throw new Error('Persona not found.');
        return prisma.agentPersona.update({
            where: { id },
            data: { status: 'ACTIVE', pauseReason: null, pausedAt: null },
        });
    }

    // ── Spend tracking ────────────────────────────────────────────────────────

    async recordSpend(personaId: string, orgId: string, cost: number) {
        await prisma.agentPersona.updateMany({
            where: { id: personaId, orgId },
            data: { spendToDate: { increment: cost } },
        });

        // Auto-pause on budget breach
        const persona = await prisma.agentPersona.findFirst({
            where: { id: personaId, orgId },
            select: { budgetLimit: true, spendToDate: true },
        });
        if (persona?.budgetLimit !== null && persona?.budgetLimit !== undefined &&
            persona.spendToDate >= persona.budgetLimit) {
            await prisma.agentPersona.update({
                where: { id: personaId },
                data: {
                    status: 'PAUSED',
                    pauseReason: `Budget limit of ${persona.budgetLimit} reached.`,
                    pausedAt: new Date(),
                },
            });
        }
    }

    private async upsertDefaultPersona(orgId: string, role: AgenticPersonaRole) {
        const profile = DEFAULT_PERSONA_PROFILE[role];
        return prisma.agentPersona.upsert({
            where: { id: defaultPersonaId(orgId, role) },
            update: {
                name: profile.name,
                title: profile.title,
                role,
                capabilities: {
                    source: 'bootstrap',
                    defaultPersona: true,
                    role,
                },
                runtimeConfig: {
                    profile: role === 'REVIEWER' ? 'lens-agent-governed-review' : 'lens-agent-governed',
                    defaultPersona: true,
                },
                heartbeatPolicy: {
                    source: 'bootstrap',
                    openOnDispatch: true,
                    closeOnTerminalState: true,
                },
            },
            create: {
                id: defaultPersonaId(orgId, role),
                orgId,
                name: profile.name,
                title: profile.title,
                role,
                status: 'ACTIVE',
                capabilities: {
                    source: 'bootstrap',
                    defaultPersona: true,
                    role,
                },
                runtimeConfig: {
                    profile: role === 'REVIEWER' ? 'lens-agent-governed-review' : 'lens-agent-governed',
                    defaultPersona: true,
                },
                heartbeatPolicy: {
                    source: 'bootstrap',
                    openOnDispatch: true,
                    closeOnTerminalState: true,
                },
            },
        });
    }
}

export const agentPersonaService = new AgentPersonaService();
