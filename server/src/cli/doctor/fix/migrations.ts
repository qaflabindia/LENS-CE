import type { Profile, FixItem } from '../types.js';

export async function buildMigrationFixes(
    profile: Profile,
    runMigrations: boolean,
): Promise<FixItem[]> {
    const pending = await pendingMigrationCount(profile);
    if (pending === 0) return [];

    return [
        {
            id:          'run-pending-migrations',
            description: `Apply ${pending} pending Prisma migration(s)`,
            impact:      runMigrations
                ? 'Will run prisma migrate deploy inside lens_api container.'
                : 'Skipped — pass --run-migrations to enable auto-apply.',
            execute:     async () => {
                if (!runMigrations) {
                    return {
                        fixed:   0,
                        message: 'Migration apply skipped — re-run with --run-migrations flag',
                    };
                }
                try {
                    const out = await profile.dockerExec(
                        'lens_api',
                        `npx prisma migrate deploy`,
                    );
                    if (out.includes('All migrations have been successfully applied')) {
                        return { fixed: pending, message: `${pending} migration(s) applied successfully` };
                    }
                    return { fixed: 0, message: `Migration output: ${out.slice(0, 200)}` };
                } catch (e: any) {
                    return { fixed: 0, message: 'migration failed', error: e.message };
                }
            },
        },
    ];
}

async function pendingMigrationCount(profile: Profile): Promise<number> {
    try {
        const raw = await profile.dockerExec(
            'lens_postgres',
            `psql -U lens_user -d lens_db -t -A -c "SELECT COUNT(*) FROM \\"_prisma_migrations\\" WHERE \\"finished_at\\" IS NULL"`,
        );
        return parseInt(raw.trim(), 10) || 0;
    } catch {
        return 0;
    }
}
