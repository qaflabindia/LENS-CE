import prisma from '../lib/prisma.js';

export interface RiskFlagDb {
    organization: {
        findUnique(args: { where: { id: string }; select: { settings: true } }): Promise<{ settings: unknown } | null>;
    };
}

async function riskSettings(orgId: string, db: RiskFlagDb): Promise<Record<string, unknown>> {
    const org = await db.organization.findUnique({ where: { id: orgId }, select: { settings: true } });
    const settings = (org?.settings ?? {}) as Record<string, unknown>;
    return (settings.risk ?? {}) as Record<string, unknown>;
}

export async function isRiskModuleEnabled(orgId: string, db: RiskFlagDb = prisma): Promise<boolean> {
    return (await riskSettings(orgId, db)).enabled === true;
}

const numberOr = (value: unknown, fallback: number): number =>
    typeof value === 'number' && Number.isFinite(value) ? value : fallback;

/**
 * Appetite is resolvable per risk category (R1): `settings.risk.appetite =
 * { default, statement?, categories: { [category]: { threshold, statement? } } }`.
 * The legacy flat `settings.risk.appetiteThreshold` stays honored as default.
 */
export async function getAppetiteThreshold(
    orgId: string,
    fallback: number,
    category?: string,
    db: RiskFlagDb = prisma,
): Promise<number> {
    const risk = await riskSettings(orgId, db);
    const appetite = (risk.appetite ?? {}) as Record<string, unknown>;
    if (category) {
        const categories = (appetite.categories ?? {}) as Record<string, unknown>;
        const entry = (categories[category] ?? {}) as Record<string, unknown>;
        const catThreshold = typeof entry === 'object' ? entry.threshold : undefined;
        if (typeof catThreshold === 'number' && Number.isFinite(catThreshold)) return catThreshold;
    }
    return numberOr(appetite.default, numberOr(risk.appetiteThreshold, fallback));
}

/**
 * Acceptance authority band (R6): residuals above
 * `settings.risk.sovereignAcceptanceAbove` may only be accepted by a
 * Sovereign Admin. Null (unset) means no band — any Admin ≠ owner may accept.
 */
export async function getSovereignAcceptanceBand(
    orgId: string,
    db: RiskFlagDb = prisma,
): Promise<number | null> {
    const value = (await riskSettings(orgId, db)).sovereignAcceptanceAbove;
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * The internal-audit persona (P4): a named user (human or agent-backed) who
 * performs independent control testing, distinct from both the control
 * owner's self-attestation (R4) and ad-hoc Reviewer testing (R2). Unset by
 * default — the independent-audit sweep dispatches nothing until a Hub
 * names one, the same "off means no effect" shape as the appetite band.
 */
export async function getInternalAuditorId(
    orgId: string,
    db: RiskFlagDb = prisma,
): Promise<string | null> {
    const value = (await riskSettings(orgId, db)).internalAuditorId;
    return typeof value === 'string' && value.length > 0 ? value : null;
}
