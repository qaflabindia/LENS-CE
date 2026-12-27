import type { Profile, CheckResult } from '../types.js';

const PSQL = (sql: string) =>
    `psql -U lens_user -d lens_db -t -A -c "${sql.replace(/"/g, '\\"')}"`;

export async function checkPostgres(profile: Profile): Promise<CheckResult[]> {
    const results: CheckResult[] = [];

    // ── Connectivity ──────────────────────────────────────────────────────────
    try {
        await profile.dockerExec('lens_postgres', `pg_isready -U lens_user -d lens_db`);
        results.push({ service: 'POSTGRES', severity: 'ok', summary: 'connected' });
    } catch {
        return [{ service: 'POSTGRES', severity: 'critical', summary: 'unreachable', suggestion: 'docker compose up -d postgres' }];
    }

    // ── Pending migrations ────────────────────────────────────────────────────
    try {
        const raw = await profile.dockerExec('lens_postgres',
            PSQL(`SELECT COUNT(*) FROM "_prisma_migrations" WHERE "finished_at" IS NULL`));
        const pending = parseInt(raw.trim(), 10);
        results.push(
            pending === 0
                ? { service: 'POSTGRES', severity: 'ok', summary: '0 pending migrations' }
                : { service: 'POSTGRES', severity: 'critical', summary: `${pending} pending migrations`, suggestion: 'npx prisma migrate deploy' },
        );
    } catch {
        results.push({ service: 'POSTGRES', severity: 'unknown', summary: 'could not read migration state' });
    }

    // ── Slow queries ──────────────────────────────────────────────────────────
    try {
        const raw = await profile.dockerExec('lens_postgres',
            PSQL(`SELECT COUNT(*) FROM pg_stat_activity WHERE state='active' AND now()-query_start > interval '5 seconds'`));
        const slow = parseInt(raw.trim(), 10);
        results.push(
            slow === 0
                ? { service: 'POSTGRES', severity: 'ok', summary: '0 slow queries' }
                : { service: 'POSTGRES', severity: 'warn', summary: `${slow} queries running > 5s`, suggestion: 'Check pg_stat_activity for offending queries' },
        );
    } catch {
        results.push({ service: 'POSTGRES', severity: 'unknown', summary: 'could not read pg_stat_activity' });
    }

    // ── Connection count ──────────────────────────────────────────────────────
    try {
        const raw = await profile.dockerExec('lens_postgres',
            PSQL(`SELECT count(*) FROM pg_stat_activity`));
        const maxRaw = await profile.dockerExec('lens_postgres',
            PSQL(`SHOW max_connections`));
        const used = parseInt(raw.trim(), 10);
        const max  = parseInt(maxRaw.trim(), 10);
        const pct  = Math.round((used / max) * 100);
        const sev  = pct > 80 ? 'critical' : pct > 60 ? 'warn' : 'ok';
        results.push({ service: 'POSTGRES', severity: sev, summary: `${used} / ${max} connections (${pct}%)` });
    } catch {
        results.push({ service: 'POSTGRES', severity: 'unknown', summary: 'could not read connection count' });
    }

    // ── Key table sizes ───────────────────────────────────────────────────────
    try {
        const raw = await profile.dockerExec('lens_postgres',
            PSQL(`SELECT relname, n_live_tup FROM pg_stat_user_tables WHERE relname IN ('AgentEvent','AgentSession','Task') ORDER BY n_live_tup DESC`));
        const lines = raw.trim().split('\n').filter(Boolean);
        const details = lines.map((l) => {
            const [name, cnt] = l.split('|');
            return `${name?.trim()}: ${Number(cnt?.trim()).toLocaleString()} rows`;
        });
        if (details.length) {
            const eventCount = lines.find((l) => l.includes('AgentEvent'));
            const count = eventCount ? parseInt(eventCount.split('|')[1], 10) : 0;
            results.push({
                service: 'POSTGRES',
                severity: count > 8_000_000 ? 'warn' : 'ok',
                summary: 'table row counts',
                details,
            });
        }
    } catch { /* non-fatal */ }

    return results;
}

export async function postgresConnectionCount(profile: Profile): Promise<number> {
    try {
        const raw = await profile.dockerExec('lens_postgres',
            PSQL(`SELECT count(*) FROM pg_stat_activity`));
        return parseInt(raw.trim(), 10);
    } catch {
        return 0;
    }
}

export async function agentEventRowCount(profile: Profile): Promise<number> {
    try {
        const raw = await profile.dockerExec('lens_postgres',
            PSQL(`SELECT n_live_tup FROM pg_stat_user_tables WHERE relname='AgentEvent'`));
        return parseInt(raw.trim(), 10) || 0;
    } catch {
        return 0;
    }
}
