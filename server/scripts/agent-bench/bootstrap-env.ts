import { existsSync, mkdtempSync, realpathSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import dotenv from 'dotenv';
import { DEFAULT_BENCH_DATABASE } from './args.js';

/**
 * Must be the first import of run.ts. The product modules read process.env
 * (DATABASE_URL, LENS_SHARED_PATH, ...) when they are first evaluated, so the
 * benchmark's isolation has to be in place before any of them is imported.
 */

function scanFlag(name: string): string | null {
    const argv = process.argv.slice(2);
    const index = argv.indexOf(name);
    if (index < 0) return null;
    const value = argv[index + 1];
    return value && !value.startsWith('--') ? value : null;
}

const envFile = scanFlag('--env-file') ?? process.env.BENCH_ENV_FILE ?? path.resolve(process.cwd(), '.env');
if (existsSync(envFile)) {
    dotenv.config({ path: envFile });
}

// The benchmark only talks to Postgres, Redis (context store) and the chosen LLM
// provider. Anything that would reach another system is switched off. Empty
// strings, not deletes: dotenv never overrides a key that is already present, so
// a later dotenv.config() inside a product module cannot bring them back.
const OUTBOUND_INTEGRATIONS = [
    'MSG91_API_KEY',
    'MSG91_EMAIL_FROM',
    'RESEND_API_KEY',
    'RAZORPAY_KEY_ID',
    'RAZORPAY_KEY_SECRET',
    'APNS_BUNDLE_ID',
    'APNS_ENV',
    'APNS_KEY_BASE64',
    'APNS_KEY_ID',
    'APNS_TEAM_ID',
    'KAFKA_BROKERS',
    'FABRIC_CONNECTION_PROFILE',
    'LIXEDIN_API_URL',
    'LIXEDIN_PRIVATE_KEY_PEM',
    'LIXEDIN_TENANT_DID',
];
for (const key of OUTBOUND_INTEGRATIONS) process.env[key] = '';
process.env.ENABLE_LEDGER_MOCK = 'true';
process.env.CCR_TTL_SECONDS = process.env.CCR_TTL_SECONDS || '3600';
process.env.LENS_ALLOW_GLOBAL_PROVIDER_KEYS = 'false';

const helpOnly = process.argv.includes('--help') || process.argv.includes('-h');
const dryRun = process.argv.includes('--dry-run');

const sourceDatabaseUrl = process.env.DATABASE_URL;
if (!sourceDatabaseUrl && !helpOnly && !dryRun) {
    throw new Error(
        `DATABASE_URL is not set. Pass --env-file <path to server/.env> or export DATABASE_URL (looked in ${envFile}).`,
    );
}

const databaseName = scanFlag('--database') ?? DEFAULT_BENCH_DATABASE;
let sourceDatabaseName = '';
let sharedDir = '';

if (sourceDatabaseUrl) {
    const benchUrl = new URL(sourceDatabaseUrl);
    sourceDatabaseName = decodeURIComponent(benchUrl.pathname.replace(/^\//, ''));
    benchUrl.pathname = `/${databaseName}`;
    benchUrl.search = '';

    process.env.BENCH_SOURCE_DATABASE_URL = sourceDatabaseUrl;
    process.env.BENCH_SOURCE_DATABASE_NAME = sourceDatabaseName;
    process.env.BENCH_DATABASE_NAME = databaseName;
    process.env.DATABASE_URL = benchUrl.toString();
}

if (!helpOnly && !dryRun) {
    const tmpRoot = process.env.BENCH_TMP_DIR || os.tmpdir();
    // The file capabilities build relative paths between realpath()'d targets and this root, so it must
    // already be canonical; os.tmpdir() on macOS goes through the /var -> /private/var symlink.
    sharedDir = realpathSync(mkdtempSync(path.join(tmpRoot, 'lens-bench-shared-')));
    process.env.LENS_SHARED_PATH = sharedDir;
    process.env.BENCH_SHARED_DIR = sharedDir;
}

export const benchEnv = {
    envFile: existsSync(envFile) ? envFile : null,
    sharedDir,
    databaseName,
    sourceDatabaseName,
};
