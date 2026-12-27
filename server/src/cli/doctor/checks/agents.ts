import type { Profile, CheckResult } from '../types.js';

const PSQL = (sql: string) =>
    `psql -U lens_user -d lens_db -t -A -c "${sql.replace(/"/g, '\\"')}"`;

export interface AgentHealth {
    stuckRunning:   number;
    stuckQueued:    number;
    orphanedLeases: number;
    failedToday:    number;
    guardrailToday: number;
}

export async function checkAgents(
    profile: Profile,
    stuckThresholdMin = 120,
): Promise<CheckResult[]> {
    const results: CheckResult[] = [];

    try {
        const h = await agentHealth(profile, stuckThresholdMin);

        // Stuck RUNNING sessions
        results.push({
            service: 'AGENTS',
            severity: h.stuckRunning > 0 ? 'critical' : 'ok',
            summary:  h.stuckRunning > 0
                ? `${h.stuckRunning} session(s) stuck RUNNING > ${stuckThresholdMin}min`
                : `0 sessions stuck RUNNING`,
            ...(h.stuckRunning > 0 ? { suggestion: 'Run --fix to mark them FAILED' } : {}),
        });

        // Stuck QUEUED sessions
        if (h.stuckQueued > 0) {
            results.push({
                service: 'AGENTS',
                severity: 'warn',
                summary: `${h.stuckQueued} session(s) stuck QUEUED > ${stuckThresholdMin}min`,
                suggestion: 'Check BullMQ agent-tasks queue for blocked jobs',
            });
        }

        // Orphaned leases
        results.push({
            service: 'AGENTS',
            severity: h.orphanedLeases > 0 ? 'warn' : 'ok',
            summary:  h.orphanedLeases > 0
                ? `${h.orphanedLeases} orphaned execution lease(s)`
                : `0 orphaned leases`,
            ...(h.orphanedLeases > 0 ? { suggestion: 'Run --fix to release orphaned leases' } : {}),
        });

        // Today's failure stats
        const failSev = h.failedToday > 10 ? 'critical' : h.failedToday > 3 ? 'warn' : 'ok';
        results.push({
            service: 'AGENTS',
            severity: failSev,
            summary: `${h.failedToday} FAILED sessions today · ${h.guardrailToday} guardrail triggers`,
        });
    } catch (err: any) {
        results.push({ service: 'AGENTS', severity: 'unknown', summary: `could not read agent state: ${err.message}` });
    }

    return results;
}

export async function agentHealth(
    profile: Profile,
    stuckThresholdMin: number,
): Promise<AgentHealth> {
    const threshold = `NOW() - INTERVAL '${stuckThresholdMin} minutes'`;

    const [stuckRunning, stuckQueued, orphanedLeases, failedToday, guardrailToday] =
        await Promise.all([
            queryInt(profile, `SELECT COUNT(*) FROM "AgentSession" WHERE status='RUNNING' AND "updatedAt" < ${threshold}`),
            queryInt(profile, `SELECT COUNT(*) FROM "AgentSession" WHERE status='QUEUED' AND "updatedAt" < ${threshold}`),
            queryInt(profile, `SELECT COUNT(*) FROM "ExecutionLease" WHERE "expiresAt" < NOW() AND "releasedAt" IS NULL`),
            queryInt(profile, `SELECT COUNT(*) FROM "AgentSession" WHERE status='FAILED' AND "updatedAt" > NOW() - INTERVAL '24 hours'`),
            queryInt(profile, `SELECT COUNT(*) FROM "AgentEvent" WHERE "eventType"='guardrail_triggered' AND "createdAt" > NOW() - INTERVAL '24 hours'`),
        ]);

    return { stuckRunning, stuckQueued, orphanedLeases, failedToday, guardrailToday };
}

export async function stuckRunningSessions(profile: Profile, thresholdMin: number): Promise<string[]> {
    try {
        const raw = await profile.dockerExec('lens_postgres',
            PSQL(`SELECT id FROM "AgentSession" WHERE status='RUNNING' AND "updatedAt" < NOW() - INTERVAL '${thresholdMin} minutes'`));
        return raw.trim().split('\n').filter(Boolean);
    } catch {
        return [];
    }
}

async function queryInt(profile: Profile, sql: string): Promise<number> {
    try {
        const raw = await profile.dockerExec('lens_postgres', PSQL(sql));
        return parseInt(raw.trim(), 10) || 0;
    } catch {
        return 0;
    }
}
