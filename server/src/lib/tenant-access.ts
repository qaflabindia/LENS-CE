import { AppError } from './app-error.js';
import prisma from './prisma.js';

export const isSovereignAdminIdentity = (role: string, _email: string) => {
    return role === 'SOVEREIGN_ADMIN';
};

export const resolveEffectiveTenantContext = async (params: {
    homeOrgId: string;
    requestedOrgId: string | null;
    isSovereignAdmin: boolean;
}) => {
    const requestedOrgId = params.requestedOrgId;
    if (!requestedOrgId || requestedOrgId === params.homeOrgId) {
        return {
            homeOrgId: params.homeOrgId,
            activeOrgId: params.homeOrgId,
            requestedOrgId,
            isOverride: false,
        };
    }

    if (!params.isSovereignAdmin) {
        throw new AppError('Tenant switch is allowed only for Sovereign Administrators', 403);
    }

    const activeOrg = await prisma.organization.findUnique({
        where: { id: requestedOrgId },
        select: { id: true, isActive: true },
    });

    if (!activeOrg || !activeOrg.isActive) {
        throw new AppError('Selected tenant is unavailable', 404);
    }

    return {
        homeOrgId: params.homeOrgId,
        activeOrgId: activeOrg.id,
        requestedOrgId,
        isOverride: true,
    };
};
