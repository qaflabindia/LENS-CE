import { Request, Response, NextFunction } from 'express';
import prisma from '../lib/prisma.js';
import { AppError } from '../lib/app-error.js';
import { AgentProvisioningService } from '../agents/control/agent-provisioning.service.js';
import { TenantSecretVaultService } from '../services/tenant-secret-vault.service.js';
import { defaultProviderAuthReference, defaultProviderModel, normalizeProviderKey } from '../utils/provider-auth.js';
import { assertSafeProviderBaseUrl } from '../utils/provider-base-url.js';
import { seedTenantDefaults } from '../services/tenant-seed.service.js';
import { isSovereignAdminIdentity } from '../lib/tenant-access.js';
import { SYSTEM_ORG_DOMAIN } from '../lib/roles.js';
import { licenseService } from '../licensing/index.js';
import { AGENT_PROVIDER_KEYS, isAgentProviderKey } from '../agents/constants.js';
import { readStoredOrgToolPolicies, validateOrgToolPolicies } from '../agents/governance/tool-policy-hooks.js';

const resolveMaxTenants = (): number => {
    const raw = process.env.LENS_MAX_TENANTS ?? '1';
    const value = Number(raw);
    if (!Number.isInteger(value) || value < -1) {
        throw new AppError('LENS_MAX_TENANTS must be -1 or a non-negative integer', 500);
    }
    return value;
};

const isOrgSelfSignupEnabled = (settings: unknown): boolean => {
    if (!settings || typeof settings !== 'object') {
        return false;
    }
    const record = settings as Record<string, unknown>;
    const directFlag = record.allowSelfSignup === true;
    const authRecord = (record.auth && typeof record.auth === 'object')
        ? (record.auth as Record<string, unknown>)
        : null;
    const authFlag = authRecord?.allowSelfSignup === true;
    return directFlag || authFlag;
};

export const getPublicOrganizations = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const globalSelfSignupEnabled = process.env.LENS_ALLOW_SELF_SIGNUP === 'true';
        const orgs = await prisma.organization.findMany({
            where: { isActive: true, domain: { not: SYSTEM_ORG_DOMAIN } },
            select: {
                id: true,
                name: true,
                domain: true,
                settings: true,
            }
        });

        const visibleOrgs = orgs
            .filter((org) => globalSelfSignupEnabled || isOrgSelfSignupEnabled(org.settings))
            .map((org) => ({
                id: org.id,
                name: org.name,
                domain: org.domain,
            }));

        res.status(200).json({
            status: 'success',
            data: visibleOrgs,
        });
    } catch (error) {
        next(error);
    }
};

export const getAllOrganizations = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const requester = req.user!;
        const sovereignDomain = process.env.SOVEREIGN_DOMAIN;

        if (!sovereignDomain) {
            throw new AppError('SOVEREIGN_DOMAIN is not configured', 500);
        }

        const isSovereignAdmin = isSovereignAdminIdentity(requester.role, requester.email);

        // Sovereign Admin sees all real tenants; Tenant Admin sees only their org
        // SYSTEM root org is never shown to anyone
        const orgs = await prisma.organization.findMany({
            where: isSovereignAdmin
                ? { isActive: true, domain: { not: SYSTEM_ORG_DOMAIN } }
                : { id: requester.orgId, isActive: true, domain: { not: SYSTEM_ORG_DOMAIN } },
            select: {
                id: true,
                name: true,
                domain: true,
                isActive: true,
                createdAt: true,
                fiscalYear: true,
                fiscalYearStart: true,
                fiscalYearEnd: true
            }
        });

        res.status(200).json({
            status: 'success',
            data: orgs,
        });
    } catch (error) {
        next(error);
    }
};

export const createOrganization = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const requester = req.user!;
        const {
            name,
            domain,
            fiscalYear,
            fiscalYearStart,
            fiscalYearEnd,
            providerKind,
            providerModel,
            providerBaseUrl,
            providerAuthReference,
            providerSecretValue,
        } = req.body;
        const sovereignDomain = process.env.SOVEREIGN_DOMAIN;

        if (!sovereignDomain) {
            throw new AppError('SOVEREIGN_DOMAIN is not configured', 500);
        }

        if (!isSovereignAdminIdentity(requester.role, requester.email)) {
            throw new AppError('Only Sovereign Administrators can create organizations', 403);
        }

        if (!name) {
            throw new AppError('Organization name is required', 400);
        }

        const resolvedProviderKind = normalizeProviderKey(providerKind);
        if (!isAgentProviderKey(resolvedProviderKind)) {
            throw new AppError(
                `Unsupported provider "${providerKind}". Supported: ${AGENT_PROVIDER_KEYS.join(', ')}`,
                400,
            );
        }

        if (domain && domain !== 'lens.com' && !String(providerSecretValue || '').trim()) {
            throw new AppError('Tenant provider API key is required during organization initiation', 400);
        }

        assertSafeProviderBaseUrl(resolvedProviderKind, providerBaseUrl);

        const maxTenants = resolveMaxTenants();
        if (maxTenants !== -1) {
            const activeTenantCount = await prisma.organization.count({
                where: { isActive: true, domain: { not: SYSTEM_ORG_DOMAIN } },
            });
            if (activeTenantCount >= maxTenants) {
                throw new AppError(
                    `Community Edition includes ${maxTenants} tenant. Upgrade your LENS license to add more tenants.`,
                    402,
                );
            }
        }

        const now = new Date();
        const currentYear = now.getFullYear();

        const defaultStart = new Date(Date.UTC(currentYear, 3, 1, 0, 0, 0));
        const defaultEnd = new Date(Date.UTC(currentYear + 1, 2, 31, 23, 59, 59));

        const result = await prisma.$transaction(async (tx) => {
            const newOrg = await tx.organization.create({
                data: {
                    name,
                    domain,
                    fiscalYear: fiscalYear || `${currentYear}-${(currentYear + 1).toString().slice(-2)}`,
                    fiscalYearStart: fiscalYearStart ? new Date(fiscalYearStart) : defaultStart,
                    fiscalYearEnd: fiscalYearEnd ? new Date(fiscalYearEnd) : defaultEnd,
                    settings: {},
                }
            });

            const provisioner = new AgentProvisioningService(tx);
            const agents = await provisioner.provisionAgentUsers(newOrg.id, newOrg.domain);
            const tenantVault = new TenantSecretVaultService(tx as any);

            const resolvedAuthReference = providerAuthReference || defaultProviderAuthReference(resolvedProviderKind);
            const providerSettings = String(providerBaseUrl || '').trim()
                ? { baseUrl: String(providerBaseUrl).trim() }
                : undefined;

            if (providerSecretValue && resolvedAuthReference) {
                await tenantVault.upsertSecret(newOrg.id, resolvedAuthReference, providerSecretValue, requester.id);
            }

            await (tx as any).agentProviderConfig.upsert({
                where: { orgId_providerKey: { orgId: newOrg.id, providerKey: resolvedProviderKind } },
                create: {
                    orgId: newOrg.id,
                    providerKey: resolvedProviderKind,
                    model: providerModel || defaultProviderModel(resolvedProviderKind),
                    enabled: true,
                    settings: providerSettings,
                    secretReference: resolvedAuthReference || null,
                },
                update: {
                    model: providerModel || defaultProviderModel(resolvedProviderKind),
                    enabled: true,
                    settings: providerSettings,
                    secretReference: resolvedAuthReference || null,
                },
            });

            return { newOrg, agents };
        });

        await licenseService.provisionCommunity(result.newOrg.id, requester.id);

        const tenantDefaults = await seedTenantDefaults(prisma, result.newOrg.id, result.newOrg.domain || '', requester.id);

        res.status(201).json({
            status: 'success',
            data: {
                ...result.newOrg,
                agentUsers: result.agents,
                defaults: tenantDefaults,
            },
        });
    } catch (error) {
        next(error);
    }
};

export const getRegistrationPolicy = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const requester = req.user!;
        const { id } = req.params;
        const isSovereign = isSovereignAdminIdentity(requester.role, requester.email);
        if (!isSovereign && requester.role !== 'ADMIN') {
            throw new AppError('Admin access required', 403);
        }
        if (requester.role === 'ADMIN' && !isSovereign && id !== requester.orgId) {
            throw new AppError('You can only view your own organization settings', 403);
        }
        const org = await prisma.organization.findUnique({ where: { id }, select: { settings: true } });
        if (!org) throw new AppError('Organization not found', 404);
        const reg = ((org.settings as Record<string, unknown> | null)?.registration ?? {}) as Record<string, unknown>;
        res.status(200).json({
            status: 'success',
            data: {
                allowSelfSignup:      reg.allowSelfSignup      ?? false,
                allowedEmailDomains:  reg.allowedEmailDomains  ?? [],
                requireDomainMatch:   reg.requireDomainMatch   ?? false,
            },
        });
    } catch (error) {
        next(error);
    }
};

export const updateRegistrationPolicy = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const requester = req.user!;
        const { id } = req.params;
        const isSovereign = isSovereignAdminIdentity(requester.role, requester.email);
        if (!isSovereign && requester.role !== 'ADMIN') {
            throw new AppError('Admin access required', 403);
        }
        if (requester.role === 'ADMIN' && !isSovereign && id !== requester.orgId) {
            throw new AppError('You can only update your own organization settings', 403);
        }

        const { allowSelfSignup, allowedEmailDomains, requireDomainMatch } = req.body;
        const org = await prisma.organization.findUnique({ where: { id }, select: { settings: true } });
        if (!org) throw new AppError('Organization not found', 404);

        const existing = (org.settings as Record<string, unknown> | null) ?? {};
        const updated = await prisma.organization.update({
            where: { id },
            data: {
                settings: {
                    ...existing,
                    allowSelfSignup: allowSelfSignup ?? (existing as any).allowSelfSignup,
                    registration: {
                        allowSelfSignup:      Boolean(allowSelfSignup),
                        allowedEmailDomains:  Array.isArray(allowedEmailDomains) ? allowedEmailDomains : [],
                        requireDomainMatch:   Boolean(requireDomainMatch),
                    },
                },
            },
            select: { settings: true },
        });

        const reg = ((updated.settings as Record<string, unknown> | null)?.registration ?? {}) as Record<string, unknown>;
        res.status(200).json({
            status: 'success',
            data: {
                allowSelfSignup:      reg.allowSelfSignup      ?? false,
                allowedEmailDomains:  reg.allowedEmailDomains  ?? [],
                requireDomainMatch:   reg.requireDomainMatch   ?? false,
            },
        });
    } catch (error) {
        next(error);
    }
};

export const getRiskPolicy = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const requester = req.user!;
        const { id } = req.params;
        const isSovereign = isSovereignAdminIdentity(requester.role, requester.email);
        if (!isSovereign && requester.role !== 'ADMIN') {
            throw new AppError('Admin access required', 403);
        }
        if (requester.role === 'ADMIN' && !isSovereign && id !== requester.orgId) {
            throw new AppError('You can only view your own organization settings', 403);
        }
        const org = await prisma.organization.findUnique({ where: { id }, select: { settings: true } });
        if (!org) throw new AppError('Organization not found', 404);
        const risk = ((org.settings as Record<string, unknown> | null)?.risk ?? {}) as Record<string, unknown>;
        res.status(200).json({
            status: 'success',
            data: { enabled: risk.enabled === true },
        });
    } catch (error) {
        next(error);
    }
};

export const updateRiskPolicy = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const requester = req.user!;
        const { id } = req.params;
        const isSovereign = isSovereignAdminIdentity(requester.role, requester.email);
        if (!isSovereign && requester.role !== 'ADMIN') {
            throw new AppError('Admin access required', 403);
        }
        if (requester.role === 'ADMIN' && !isSovereign && id !== requester.orgId) {
            throw new AppError('You can only update your own organization settings', 403);
        }

        const { enabled } = req.body;
        const org = await prisma.organization.findUnique({ where: { id }, select: { settings: true } });
        if (!org) throw new AppError('Organization not found', 404);

        const existing = (org.settings as Record<string, unknown> | null) ?? {};
        const existingRisk = (existing.risk ?? {}) as Record<string, unknown>;
        const updated = await prisma.organization.update({
            where: { id },
            data: {
                settings: {
                    ...existing,
                    risk: {
                        ...existingRisk,
                        enabled: Boolean(enabled),
                    },
                },
            },
            select: { settings: true },
        });

        const risk = ((updated.settings as Record<string, unknown> | null)?.risk ?? {}) as Record<string, unknown>;
        res.status(200).json({
            status: 'success',
            data: { enabled: risk.enabled === true },
        });
    } catch (error) {
        next(error);
    }
};

function assertOrgAdmin(requester: NonNullable<Request['user']>, orgId: string, action: 'view' | 'update'): void {
    const isSovereign = isSovereignAdminIdentity(requester.role, requester.email);
    if (!isSovereign && requester.role !== 'ADMIN') {
        throw new AppError('Admin access required', 403);
    }
    if (requester.role === 'ADMIN' && !isSovereign && orgId !== requester.orgId) {
        throw new AppError(`You can only ${action} your own organization settings`, 403);
    }
}

/** Org rules that tighten the agent's tool decisions (deny or ask); see tool-policy-hooks.ts. */
export const getAgentToolPolicies = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const { id } = req.params;
        assertOrgAdmin(req.user!, id, 'view');
        const org = await prisma.organization.findUnique({ where: { id }, select: { settings: true } });
        if (!org) throw new AppError('Organization not found', 404);
        res.status(200).json({ status: 'success', data: { rules: readStoredOrgToolPolicies(org.settings) } });
    } catch (error) {
        next(error);
    }
};

export const updateAgentToolPolicies = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const { id } = req.params;
        assertOrgAdmin(req.user!, id, 'update');
        const validated = validateOrgToolPolicies((req.body as { rules?: unknown } | undefined)?.rules);
        if (!validated.ok) {
            res.status(400).json({ status: 'fail', message: 'Agent tool policy rules are invalid.', errors: validated.errors });
            return;
        }
        const org = await prisma.organization.findUnique({ where: { id }, select: { settings: true } });
        if (!org) throw new AppError('Organization not found', 404);
        const existing = (org.settings as Record<string, unknown> | null) ?? {};
        await prisma.organization.update({
            where: { id },
            data: { settings: { ...existing, agentToolPolicies: validated.rules } as object },
        });
        res.status(200).json({ status: 'success', data: { rules: validated.rules } });
    } catch (error) {
        next(error);
    }
};

export const updateOrganization = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const requester = req.user!;
        const { id } = req.params;
        const { name, domain, fiscalYear, fiscalYearStart, fiscalYearEnd } = req.body;

        const isSovereign = isSovereignAdminIdentity(requester.role, requester.email);
        const isTenantAdmin = requester.role === 'ADMIN';

        if (!isSovereign && !isTenantAdmin) {
            throw new AppError('Admin access required to update organization settings', 403);
        }

        if (isTenantAdmin && !isSovereign && id !== requester.orgId) {
            throw new AppError('You can only update your own organization', 403);
        }

        const updatedOrg = await prisma.organization.update({
            where: { id },
            data: {
                name,
                domain,
                fiscalYear,
                fiscalYearStart: fiscalYearStart ? new Date(fiscalYearStart) : undefined,
                fiscalYearEnd: fiscalYearEnd ? new Date(fiscalYearEnd) : undefined
            }
        });

        res.status(200).json({
            status: 'success',
            data: updatedOrg,
        });
    } catch (error) {
        next(error);
    }
};
