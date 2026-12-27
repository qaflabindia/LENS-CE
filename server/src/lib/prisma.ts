import { PrismaClient, Prisma } from '@prisma/client';
import { currentTenantOrgId } from './tenant-context.js';

const prismaClient = new PrismaClient({
    log: process.env.PRISMA_LOG_QUERIES === 'true'
        ? ['query', 'error', 'warn']
        : ['error'],
});

/**
 * SOVEREIGN TENANT ISOLATION — Row Level Security enforcement.
 *
 * Gated behind LENS_ENFORCE_DB_TENANT_ISOLATION (default: off). Turning this
 * on is a NO-OP for security unless the database connection in DATABASE_URL
 * has ALSO been switched to a role that is NOT a superuser and does NOT have
 * BYPASSRLS — verified empirically against this project's own default
 * docker-compose Postgres: POSTGRES_USER (lens_user) is created as a
 * superuser by the official postgres image, and Postgres superusers bypass
 * every RLS policy unconditionally, regardless of FORCE ROW LEVEL SECURITY or
 * anything else done at the application layer. See prisma/rls-policies.sql's
 * header for the full enablement checklist.
 *
 * `withTenantTransaction` below sets `app.current_org_id` (from
 * tenant-context.ts, populated by auth.middleware.ts) as the first statement
 * of a real transaction, via `SELECT set_config(..., true)` so it never
 * leaks across connections under PgBouncer transaction pooling. This is what
 * prisma/rls-policies.sql's `USING (orgId = current_setting('app.current_org_id'))`
 * policies key off.
 *
 * DELIBERATELY NOT WIRED into the default `prisma` export below: attaching a
 * Prisma Client Extension to it — even a read-only query hook with no
 * behavior change — makes its type no longer structurally assignable to
 * `PrismaClient` (extended clients drop `$on`/`$use`), which broke type
 * compilation at every one of the ~15 places across the codebase that type a
 * parameter as `PrismaClient` explicitly, plus caused a genuine `$transaction`
 * overload-resolution regression in scheduler.service.ts. That's a real,
 * codebase-wide type migration, not a safe, mechanical one-file change, so it
 * isn't done here. New code that wants enforcement should call
 * `withTenantTransaction` explicitly; migrating the ~90 existing call sites to
 * something that gets this automatically is its own follow-up project.
 */

async function setTenantSessionVar(client: Prisma.TransactionClient, orgId: string): Promise<void> {
    await client.$executeRaw`SELECT set_config('app.current_org_id', ${orgId}, true)`;
}

/**
 * Runs `fn` inside a real interactive transaction whose first statement sets
 * app.current_org_id from the current tenant context — a no-op when
 * LENS_ENFORCE_DB_TENANT_ISOLATION is off (default), or when there's no
 * tenant context (background jobs, cron ticks, unauthenticated routes, or a
 * call wrapped in tenant-context.ts's withPlatformScope).
 */
export async function withTenantTransaction<T>(
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
    options?: Parameters<PrismaClient['$transaction']>[1],
): Promise<T> {
    const enforcementEnabled = process.env.LENS_ENFORCE_DB_TENANT_ISOLATION === 'true';
    const orgId = enforcementEnabled ? currentTenantOrgId() : undefined;
    return prismaClient.$transaction(async (tx) => {
        if (orgId) await setTenantSessionVar(tx, orgId);
        return fn(tx);
    }, options);
}

/**
 * @deprecated use withTenantTransaction, which is enforcement-flag-aware.
 * Kept only so any external reference doesn't break; new code should not
 * call this directly.
 */
export const withRLS = async (orgId: string, callback: (tx: Prisma.TransactionClient) => Promise<any>) => {
    return prismaClient.$transaction(async (tx) => {
        await setTenantSessionVar(tx, orgId);
        return callback(tx);
    });
};

export default prismaClient;
