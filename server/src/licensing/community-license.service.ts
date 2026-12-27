import prisma from '../lib/prisma.js';
import { AppError } from '../lib/app-error.js';

export const COMMUNITY_MEMBER_LIMIT = 10;

export interface LicenseGate {
    checkMemberAllowed(orgId: string): Promise<void>;
    provisionCommunity(orgId: string, issuedBy?: string): Promise<unknown>;
}

// The Community limit applies whatever plan the database row names.
class CommunityLicenseService implements LicenseGate {
    async provisionCommunity(orgId: string, issuedBy?: string) {
        return prisma.orgLicense.upsert({
            where: { orgId },
            update: {},
            create: { orgId, maxMembers: COMMUNITY_MEMBER_LIMIT, issuedBy },
        });
    }

    async describe(orgId: string) {
        const license = await this.provisionCommunity(orgId);
        const memberCount = await prisma.user.count({
            where: { orgId, isActive: true, NOT: { email: { startsWith: 'agent-' } } },
        });
        return {
            license: { ...license, plan: 'COMMUNITY' as const, maxMembers: COMMUNITY_MEMBER_LIMIT },
            memberCount,
            isAtLimit: memberCount >= COMMUNITY_MEMBER_LIMIT,
        };
    }

    async checkMemberAllowed(orgId: string): Promise<void> {
        const { isAtLimit } = await this.describe(orgId);
        if (isAtLimit) {
            throw new AppError(
                `Community Edition allows ${COMMUNITY_MEMBER_LIMIT} active people in a Hub. Deactivate someone, or contact QAF Lab India for a larger licence.`,
                402,
            );
        }
    }

    async describeAll() {
        const orgs = await prisma.organization.findMany({
            where: { license: { isNot: null } },
            select: { id: true, name: true, domain: true },
            orderBy: { name: 'asc' },
        });
        return Promise.all(orgs.map(async (organization) => {
            const { license, ...usage } = await this.describe(organization.id);
            return { ...license, ...usage, organization };
        }));
    }
}

export const communityLicenseService = new CommunityLicenseService();
