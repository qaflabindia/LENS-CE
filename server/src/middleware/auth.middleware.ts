import { Request, Response, NextFunction } from 'express';
import { AppError } from '../lib/app-error.js';
import prisma from '../lib/prisma.js';
import { verifyAccessToken } from '../lib/jwt.js';
import { runWithTenantContext } from '../lib/tenant-context.js';
import { isSovereignAdminIdentity, resolveEffectiveTenantContext } from '../lib/tenant-access.js';

declare global {
    namespace Express {
        interface Request {
            user?: {
                id: string;
                homeOrgId: string;
                orgId: string;
                email: string;
                role: string;
                firstName: string;
                lastName: string;
                isSovereignAdmin: boolean;
            };
            tenantContext?: {
                homeOrgId: string;
                activeOrgId: string;
                requestedOrgId: string | null;
                isOverride: boolean;
            };
        }
    }
}

const TENANT_HEADER = 'x-lens-tenant-id';

const getRequestedTenantId = (req: Request): string | null => {
    const value = req.headers[TENANT_HEADER];
    const raw = Array.isArray(value) ? value[0] : value;
    const normalized = typeof raw === 'string' ? raw.trim() : '';
    return normalized || null;
};

const authenticateRequest = async (req: Request, allowUnverified: boolean) => {
    let token: string | undefined;
    if (req.headers.authorization?.startsWith('Bearer')) {
        token = req.headers.authorization.split(' ')[1];
    }
    if (!token) {
        throw new AppError('You are not logged in. Please log in to get access.', 401);
    }

    const decoded = verifyAccessToken(token);
    const user = await prisma.user.findUnique({
        where: { id: decoded.userId },
    });
    if (!user) {
        throw new AppError('The user belonging to this token no longer exists.', 401);
    }
    if (user.isActive === false) {
        throw new AppError('Your account is inactive. Please contact admin.', 401);
    }
    if (!allowUnverified && user.verificationRequired && !user.emailVerified && !user.phoneVerified) {
        throw new AppError('Identity verification is required.', 403, { code: 'NOT_VERIFIED' });
    }

    const isSovereignAdmin = isSovereignAdminIdentity(user.role, user.email);
    const tenantContext = await resolveEffectiveTenantContext({
        homeOrgId: user.orgId,
        requestedOrgId: getRequestedTenantId(req),
        isSovereignAdmin,
    });

    req.user = {
        id: user.id,
        homeOrgId: user.orgId,
        orgId: tenantContext.activeOrgId,
        email: user.email,
        role: user.role,
        firstName: user.firstName || '',
        lastName: user.lastName || '',
        isSovereignAdmin,
    };
    req.tenantContext = tenantContext;
};

const protection = (allowUnverified: boolean) => async (req: Request, _res: Response, next: NextFunction) => {
    try {
        await authenticateRequest(req, allowUnverified);
        // Every downstream handler for this request runs inside this context so
        // prisma.ts's RLS-enforcing extension can key SET LOCAL app.current_org_id
        // off it without every controller/service needing to thread orgId through.
        runWithTenantContext(req.user!.orgId, next);
    } catch (error) {
        next(
            error instanceof AppError
                ? error
                : new AppError('Invalid token. Please log in again.', 401),
        );
    }
};

export const protect = protection(false);
export const protectVerification = protection(true);

export const restrictTo = (...roles: string[]) => {
    return (req: Request, _res: Response, next: NextFunction) => {
        if (!req.user) {
            return next(new AppError('You are not logged in. Please log in to get access.', 401));
        }
        if (!roles.includes(req.user.role)) {
            return next(new AppError('You do not have permission to perform this action', 403));
        }
        next();
    };
};
