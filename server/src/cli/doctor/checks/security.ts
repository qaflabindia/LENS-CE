import { exec } from 'child_process';
import { promisify } from 'util';
import type { Profile, CheckResult } from '../types.js';

const execAsync = promisify(exec);

const WEAK_PATTERNS = [
    /^changeme$/i, /^secret$/i, /^password$/i, /^12345/, /^admin$/i,
    /^lens-secret$/, /^your[_-]/, /^replace[_-]/, /^todo/i, /^fixme/i,
];

const REQUIRED_ENV_VARS = [
    'JWT_SECRET', 'JWT_REFRESH_SECRET', 'LENS_SECRET_VAULT_KEY',
    'DATABASE_URL', 'REDIS_URL',
];

const MINIMUM_SECRET_LENGTH = 32;

export async function checkSecurity(profile: Profile): Promise<CheckResult[]> {
    const results: CheckResult[] = [];

    // ── npm audit ─────────────────────────────────────────────────────────────
    try {
        const serverDir = new URL('../../../../..', import.meta.url).pathname;
        const { stdout } = await execAsync(
            `cd "${serverDir}" && npm audit --audit-level=high --json 2>/dev/null || true`,
        );
        const report = JSON.parse(stdout);
        const vulns  = report.metadata?.vulnerabilities ?? {};
        const critical = (vulns.critical ?? 0);
        const high     = (vulns.high ?? 0);
        const total    = Object.values(vulns as Record<string, number>).reduce((a, b) => a + b, 0);

        if (critical > 0) {
            results.push({ service: 'SECURITY', severity: 'critical', summary: `npm audit: ${critical} critical, ${high} high (${total} total)`, suggestion: 'npm audit fix --force (review before applying in prod)' });
        } else if (high > 0) {
            results.push({ service: 'SECURITY', severity: 'warn', summary: `npm audit: ${high} high severity (${total} total)` });
        } else {
            results.push({ service: 'SECURITY', severity: 'ok', summary: 'npm audit: no critical/high vulnerabilities' });
        }
    } catch {
        results.push({ service: 'SECURITY', severity: 'unknown', summary: 'npm audit could not run' });
    }

    // ── JWT secret entropy ────────────────────────────────────────────────────
    try {
        const envVars = await readContainerEnv(profile);

        for (const key of ['JWT_SECRET', 'JWT_REFRESH_SECRET', 'LENS_SECRET_VAULT_KEY']) {
            const val = envVars[key] ?? '';
            if (!val) {
                results.push({ service: 'SECURITY', severity: 'critical', summary: `${key} is not set` });
            } else if (val.length < MINIMUM_SECRET_LENGTH) {
                results.push({ service: 'SECURITY', severity: 'critical', summary: `${key} too short (${val.length} chars, min ${MINIMUM_SECRET_LENGTH})` });
            } else if (WEAK_PATTERNS.some((p) => p.test(val))) {
                results.push({ service: 'SECURITY', severity: 'critical', summary: `${key} is a placeholder / weak value` });
            } else {
                results.push({ service: 'SECURITY', severity: 'ok', summary: `${key}: adequate entropy` });
            }
        }

        // ── Required vars present ─────────────────────────────────────────────
        const missingVars = REQUIRED_ENV_VARS.filter((v) => !envVars[v]);
        if (missingVars.length) {
            results.push({ service: 'SECURITY', severity: 'critical', summary: `missing required env vars: ${missingVars.join(', ')}` });
        }
    } catch {
        results.push({ service: 'SECURITY', severity: 'unknown', summary: 'could not read container environment' });
    }

    // ── Exposed ports audit ───────────────────────────────────────────────────
    try {
        const raw = await profile.exec(`docker ps --format "{{.Names}}\\t{{.Ports}}" 2>/dev/null`);
        const lines = raw.stdout.trim().split('\n');
        const dangerous: string[] = [];

        for (const line of lines) {
            const [name, ports] = line.split('\t');
            // Postgres and Kafka should NOT be 0.0.0.0 (only 127.0.0.1 for dev is ok)
            if ((name?.includes('postgres') || name?.includes('kafka')) && ports?.includes('0.0.0.0')) {
                dangerous.push(`${name}: ${ports} — should not be publicly bound`);
            }
        }

        if (dangerous.length) {
            results.push({ service: 'SECURITY', severity: 'warn', summary: 'potentially exposed ports', details: dangerous });
        } else {
            results.push({ service: 'SECURITY', severity: 'ok', summary: 'no dangerous port exposures detected' });
        }
    } catch {
        results.push({ service: 'SECURITY', severity: 'unknown', summary: 'could not inspect exposed ports' });
    }

    return results;
}

async function readContainerEnv(profile: Profile): Promise<Record<string, string>> {
    try {
        const raw = await profile.dockerExec('lens_api', `env`);
        const env: Record<string, string> = {};
        for (const line of raw.split('\n')) {
            const idx = line.indexOf('=');
            if (idx > 0) env[line.slice(0, idx)] = line.slice(idx + 1);
        }
        return env;
    } catch {
        return {};
    }
}
