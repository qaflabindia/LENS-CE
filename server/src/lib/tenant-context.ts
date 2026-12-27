import { AsyncLocalStorage } from 'node:async_hooks';

interface TenantContextStore {
    orgId: string | undefined;
}

const storage = new AsyncLocalStorage<TenantContextStore>();

/**
 * Request-scoped tenant context, populated by auth.middleware.ts after
 * req.user is resolved. prisma.ts's RLS-enforcing client extension reads this
 * to set the database session variable that prisma/rls-policies.sql's
 * policies key off (app.current_org_id).
 *
 * An empty/missing store (background jobs, cron ticks, unauthenticated
 * routes) means no enforcement is applied — those code paths run exactly as
 * they did before this existed.
 */
export function runWithTenantContext<T>(orgId: string | undefined, fn: () => T): T {
    return storage.run({ orgId }, fn);
}

export function currentTenantOrgId(): string | undefined {
    return storage.getStore()?.orgId;
}

/**
 * Explicitly suspend RLS enforcement for the duration of `fn` — for the small,
 * audited set of Sovereign Admin "platform scope" reads that intentionally
 * span every tenant (e.g. admin.controller.ts's getEvidenceRecords with
 * ?scope=platform, which joins through agentSession -> task). Every call site
 * using this must already be gated by an explicit isSovereignAdmin check
 * before reaching here — this function does not perform authorization itself.
 */
export function withPlatformScope<T>(fn: () => T): T {
    return storage.run({ orgId: undefined }, fn);
}
