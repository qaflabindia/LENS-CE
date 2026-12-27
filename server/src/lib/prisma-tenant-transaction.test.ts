import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const executeRawCalls: unknown[] = [];
const transactionCalls: Array<{ fn: unknown }> = [];

vi.mock('@prisma/client', () => {
    class FakeTxClient {
        $executeRaw(strings: TemplateStringsArray, ...values: unknown[]) {
            executeRawCalls.push({ strings: strings.join('?'), values });
            return Promise.resolve(1);
        }
    }
    class PrismaClient {
        async $transaction(fn: (tx: FakeTxClient) => Promise<unknown>) {
            transactionCalls.push({ fn });
            return fn(new FakeTxClient());
        }
    }
    return { PrismaClient, Prisma: {} };
});

describe('withTenantTransaction', () => {
    const ORIGINAL_ENV = { ...process.env };

    beforeEach(() => {
        executeRawCalls.length = 0;
        transactionCalls.length = 0;
        vi.resetModules();
    });

    afterEach(() => {
        process.env = { ...ORIGINAL_ENV };
    });

    it('does not set the session var when LENS_ENFORCE_DB_TENANT_ISOLATION is unset (default off)', async () => {
        delete process.env.LENS_ENFORCE_DB_TENANT_ISOLATION;
        const { runWithTenantContext } = await import('./tenant-context.js');
        const { withTenantTransaction } = await import('./prisma.js');
        await runWithTenantContext('org-a', async () => {
            await withTenantTransaction(async () => 'result');
        });
        expect(executeRawCalls.length).toBe(0);
    });

    it('does not set the session var when there is no tenant context, even with enforcement on', async () => {
        process.env.LENS_ENFORCE_DB_TENANT_ISOLATION = 'true';
        const { withTenantTransaction } = await import('./prisma.js');
        await withTenantTransaction(async () => 'result');
        expect(executeRawCalls.length).toBe(0);
    });

    it('sets app.current_org_id as the first statement when enforcement is on and a tenant context is present', async () => {
        process.env.LENS_ENFORCE_DB_TENANT_ISOLATION = 'true';
        const { runWithTenantContext } = await import('./tenant-context.js');
        const { withTenantTransaction } = await import('./prisma.js');
        await runWithTenantContext('org-a', async () => {
            await withTenantTransaction(async () => 'result');
        });
        expect(executeRawCalls.length).toBe(1);
        expect((executeRawCalls[0] as { values: unknown[] }).values).toEqual(['org-a']);
    });

    it('returns the callback result', async () => {
        process.env.LENS_ENFORCE_DB_TENANT_ISOLATION = 'true';
        const { runWithTenantContext } = await import('./tenant-context.js');
        const { withTenantTransaction } = await import('./prisma.js');
        const result = await runWithTenantContext('org-a', () =>
            withTenantTransaction(async () => ({ ok: true })),
        );
        expect(result).toEqual({ ok: true });
    });
});
