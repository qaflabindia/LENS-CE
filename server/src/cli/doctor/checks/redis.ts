import type { Profile, CheckResult } from '../types.js';

const redisCli = (cmd: string) => `redis-cli ${cmd}`;

export async function checkRedis(profile: Profile): Promise<CheckResult[]> {
    const results: CheckResult[] = [];

    // ── PING ──────────────────────────────────────────────────────────────────
    try {
        const pong = await profile.dockerExec('lens_redis', redisCli('ping'));
        if (!pong.includes('PONG')) throw new Error('no PONG');
        results.push({ service: 'REDIS', severity: 'ok', summary: 'responsive' });
    } catch {
        return [{ service: 'REDIS', severity: 'critical', summary: 'unreachable', suggestion: 'docker compose up -d redis' }];
    }

    // ── Memory usage ──────────────────────────────────────────────────────────
    try {
        const usedRaw = await profile.dockerExec('lens_redis', redisCli('info memory'));
        const usedMb  = parseInfoBytes(usedRaw, 'used_memory:');
        const maxMb   = parseInfoBytes(usedRaw, 'maxmemory:');
        const policy  = parseInfoField(usedRaw, 'maxmemory_policy');

        if (maxMb === 0) {
            results.push({ service: 'REDIS', severity: 'warn', summary: `${usedMb}MB used · no maxmemory limit set`, suggestion: 'Set a maxmemory limit in docker-compose.yml or redis.conf' });
        } else {
            const pct = Math.round((usedMb / maxMb) * 100);
            const sev = pct > 85 ? 'critical' : pct > 70 ? 'warn' : 'ok';
            results.push({ service: 'REDIS', severity: sev, summary: `${usedMb}MB / ${maxMb}MB (${pct}%)  policy: ${policy}` });
        }
    } catch {
        results.push({ service: 'REDIS', severity: 'unknown', summary: 'could not read memory info' });
    }

    // ── Client connections ────────────────────────────────────────────────────
    try {
        const raw  = await profile.dockerExec('lens_redis', redisCli('info clients'));
        const conn = parseInt(parseInfoField(raw, 'connected_clients'), 10);
        results.push({ service: 'REDIS', severity: 'ok', summary: `${conn} client connections` });
    } catch { /* non-fatal */ }

    return results;
}

// ── Used by state/ETA ─────────────────────────────────────────────────────────
export async function redisUsedMb(profile: Profile): Promise<number> {
    try {
        const raw = await profile.dockerExec('lens_redis', redisCli('info memory'));
        return parseInfoBytes(raw, 'used_memory:');
    } catch {
        return 0;
    }
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function parseInfoBytes(info: string, key: string): number {
    const line = info.split('\n').find((l) => l.startsWith(key));
    if (!line) return 0;
    return Math.round(parseInt(line.split(':')[1], 10) / (1024 * 1024));
}

function parseInfoField(info: string, key: string): string {
    const line = info.split('\n').find((l) => l.startsWith(key + ':'));
    return line ? line.split(':')[1].trim() : '';
}
