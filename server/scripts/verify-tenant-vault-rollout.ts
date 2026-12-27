import prisma from '../src/lib/prisma.js';

const TARGET_MIGRATION = '20260405080000_add_tenant_secret_vault';

type ExistsRow = { exists: boolean };
type MigrationRow = { applied: boolean };

const isProductionLike = () => {
    const value = String(process.env.NODE_ENV || 'development').trim().toLowerCase();
    return !['development', 'dev', 'test'].includes(value);
};

const run = async () => {
    let ok = true;

    try {
        const tableRows = await prisma.$queryRaw<ExistsRow[]>`
            SELECT EXISTS (
                SELECT 1
                FROM information_schema.tables
                WHERE table_schema = 'public'
                  AND table_name = 'tenant_secret_vault_entries'
            ) AS "exists"
        `;
        const tableExists = Boolean(tableRows[0]?.exists);

        const migrationRows = await prisma.$queryRaw<MigrationRow[]>`
            SELECT EXISTS (
                SELECT 1
                FROM "_prisma_migrations"
                WHERE migration_name = ${TARGET_MIGRATION}
                  AND finished_at IS NOT NULL
            ) AS "applied"
        `;
        const migrationApplied = Boolean(migrationRows[0]?.applied);

        // Touch the model to prove Prisma can query it after migration.
        const vaultEntryCount = await prisma.tenantSecretVaultEntry.count();

        if (!tableExists) {
            ok = false;
            console.error('FAIL: table "tenant_secret_vault_entries" does not exist.');
        } else {
            console.log('PASS: table "tenant_secret_vault_entries" exists.');
        }

        if (!migrationApplied) {
            ok = false;
            console.error(`FAIL: migration "${TARGET_MIGRATION}" is not marked as applied.`);
        } else {
            console.log(`PASS: migration "${TARGET_MIGRATION}" is marked as applied.`);
        }

        console.log(`INFO: tenant secret vault entry count = ${vaultEntryCount}`);

        if (isProductionLike() && !process.env.LENS_SECRET_VAULT_KEY?.trim()) {
            ok = false;
            console.error('FAIL: LENS_SECRET_VAULT_KEY is not configured for production-like environment.');
        } else {
            console.log('PASS: LENS_SECRET_VAULT_KEY check is satisfied for current NODE_ENV.');
        }
    } catch (error: any) {
        ok = false;
        console.error('FAIL: tenant vault rollout verification encountered an error.');
        console.error(error?.message || error);
    } finally {
        await prisma.$disconnect();
    }

    if (!ok) {
        process.exitCode = 1;
        return;
    }

    console.log('SUCCESS: tenant vault rollout verification completed.');
};

run();
