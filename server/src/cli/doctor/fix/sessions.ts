import type { Profile, FixItem } from '../types.js';
import { stuckRunningSessions } from '../checks/agents.js';

export async function buildSessionFixes(profile: Profile, thresholdMin: number): Promise<FixItem[]> {
    const stuck = await stuckRunningSessions(profile, thresholdMin);
    if (stuck.length === 0) return [];

    return [
        {
            id:          'mark-stuck-sessions-failed',
            description: `Mark ${stuck.length} stuck RUNNING session(s) → FAILED`,
            impact:      'Irreversible per session; agents will need to be re-triggered by workflow.',
            execute:     async () => {
                try {
                    const raw = await profile.dockerExec(
                        'lens_postgres',
                        `psql -U lens_user -d lens_db -t -A -c ` +
                        `"UPDATE \\"AgentSession\\" SET status='FAILED', \\"updatedAt\\"=NOW() ` +
                        `WHERE status='RUNNING' AND \\"updatedAt\\" < NOW() - INTERVAL '${thresholdMin} minutes'"`,
                    );
                    const match = raw.match(/UPDATE (\d+)/);
                    const count = match ? parseInt(match[1], 10) : stuck.length;
                    return { fixed: count, message: `${count} session(s) marked FAILED` };
                } catch (e: any) {
                    return { fixed: 0, message: 'failed', error: e.message };
                }
            },
        },
    ];
}

export async function buildLeaseFixes(profile: Profile): Promise<FixItem[]> {
    const count = await orphanedLeaseCount(profile);
    if (count === 0) return [];

    return [
        {
            id:          'release-orphaned-leases',
            description: `Release ${count} orphaned execution lease(s)`,
            impact:      'Safe — expired leases are already preventing new runs from starting.',
            execute:     async () => {
                try {
                    const raw = await profile.dockerExec(
                        'lens_postgres',
                        `psql -U lens_user -d lens_db -t -A -c ` +
                        `"UPDATE \\"ExecutionLease\\" SET \\"releasedAt\\"=NOW() ` +
                        `WHERE \\"expiresAt\\" < NOW() AND \\"releasedAt\\" IS NULL"`,
                    );
                    const match = raw.match(/UPDATE (\d+)/);
                    const fixed = match ? parseInt(match[1], 10) : count;
                    return { fixed, message: `${fixed} lease(s) released` };
                } catch (e: any) {
                    return { fixed: 0, message: 'failed', error: e.message };
                }
            },
        },
    ];
}

async function orphanedLeaseCount(profile: Profile): Promise<number> {
    try {
        const raw = await profile.dockerExec(
            'lens_postgres',
            `psql -U lens_user -d lens_db -t -A -c "SELECT COUNT(*) FROM \\"ExecutionLease\\" WHERE \\"expiresAt\\" < NOW() AND \\"releasedAt\\" IS NULL"`,
        );
        return parseInt(raw.trim(), 10) || 0;
    } catch {
        return 0;
    }
}
