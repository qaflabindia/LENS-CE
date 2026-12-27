import bcrypt from 'bcryptjs';
import { PrismaClient, Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { VeramoService } from '../../services/veramo.service.js';

type PrismaExecutor = PrismaClient | Prisma.TransactionClient;

export class AgentProvisioningService {
    constructor(private prisma: PrismaExecutor) {}

    async provisionAgentUsers(orgId: string, domain?: string | null) {
        const agentDomain = this.resolveAgentDomain(orgId, domain);
        const salt = await bcrypt.genSalt(12);
        const passwordHash = await bcrypt.hash(randomUUID(), salt);

        const [doer, reviewer] = await Promise.all([
            this.prisma.user.upsert({
                where: { email: `agent-doer@${agentDomain}` },
                update: {
                    orgId,
                    isActive: true,
                    role: 'DOER',
                },
                create: {
                    orgId,
                    email: `agent-doer@${agentDomain}`,
                    passwordHash,
                    firstName: 'LENS',
                    lastName: 'Doer Agent',
                    role: 'DOER',
                    isActive: true,
                },
            }),
            this.prisma.user.upsert({
                where: { email: `agent-reviewer@${agentDomain}` },
                update: {
                    orgId,
                    isActive: true,
                    role: 'REVIEWER',
                },
                create: {
                    orgId,
                    email: `agent-reviewer@${agentDomain}`,
                    passwordHash,
                    firstName: 'LENS',
                    lastName: 'Reviewer Agent',
                    role: 'REVIEWER',
                    isActive: true,
                },
            })
        ]);

        // Ensure DIDs exist for agents
        if (!doer.did || !reviewer.did) {
            const [doerIden, reviewerIden] = await Promise.all([
                doer.did ? null : VeramoService.createDid(),
                reviewer.did ? null : VeramoService.createDid(),
            ]);

            await Promise.all([
                doerIden ? this.prisma.user.update({ where: { id: doer.id }, data: { did: doerIden.did } }) : null,
                reviewerIden ? this.prisma.user.update({ where: { id: reviewer.id }, data: { did: reviewerIden.did } }) : null,
            ]);
        }

        return {
            doerId: doer.id,
            reviewerId: reviewer.id,
            domain: agentDomain,
        };
    }

    private resolveAgentDomain(orgId: string, domain?: string | null) {
        const normalized = domain?.trim().toLowerCase();
        if (normalized) {
            return normalized;
        }

        return `${orgId}.agents.lens.local`;
    }
}
