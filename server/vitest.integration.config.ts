import { defineConfig } from 'vitest/config';

// DB-backed integration tests. Requires a live Postgres reachable via
// DATABASE_URL, with all migrations applied (`npx prisma migrate deploy`).
// Run with: npm run test:integration
export default defineConfig({
    test: {
        globals: true,
        environment: 'node',
        include: [
            'src/risk/__integration__/**/*.test.ts',
            'src/agents/__integration__/**/*.test.ts',
            'src/services/__integration__/**/*.test.ts',
        ],
        testTimeout: 20_000,
        fileParallelism: false,
        // Prisma loads server/.env without overriding variables already set, so
        // these hold even when that .env points the ledger at a real Fabric. The
        // prefix keeps a locally running API's GRC anchor worker off test jobs.
        env: {
            GRC_ANCHOR_QUEUE_PREFIX: 'bull-integration',
            ENABLE_LEDGER_MOCK:      'true',
        },
    },
});
