import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        globals: true,
        environment: 'node',
        include: ['src/**/*.test.ts', 'src/**/*.spec.ts'],
        // DB-backed integration tests need a live Postgres and run only via
        // `npm run test:integration` (vitest.integration.config.ts) — never
        // as part of the default suite, which must stay DB-independent.
        exclude: ['**/node_modules/**', '**/__integration__/**'],
        coverage: {
            provider: 'v8',
            reporter: ['text', 'json', 'html'],
        },
    },
});
