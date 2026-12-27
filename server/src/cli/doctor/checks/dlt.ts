import type { Profile, CheckResult } from '../types.js';

// Containers in the dlt profile
const PEER_CONTAINER     = 'peer0.org1.example.com';
const ORDERER_CONTAINER  = 'orderer.example.com';
const PEER_OPS_PORT      = '9444';
const ORDERER_OPS_PORT   = '9443';

export async function checkDlt(profile: Profile): Promise<CheckResult[]> {
    const results: CheckResult[] = [];

    // ── Check if DLT stack is enabled at all ──────────────────────────────────
    const ledgerMock = await isDltMocked(profile);
    if (ledgerMock) {
        results.push({ service: 'DLT', severity: 'ok', summary: 'mock mode enabled (ENABLE_LEDGER_MOCK=true)' });
        return results;
    }

    // ── Peer operations endpoint (healthz) ───────────────────────────────────
    const peerOk = await checkOpsEndpoint(profile, PEER_CONTAINER, PEER_OPS_PORT, 'peer');
    results.push(peerOk);

    // ── Orderer operations endpoint ──────────────────────────────────────────
    const ordererOk = await checkOpsEndpoint(profile, ORDERER_CONTAINER, ORDERER_OPS_PORT, 'orderer');
    results.push(ordererOk);

    // ── CouchDB state dbs ────────────────────────────────────────────────────
    try {
        const raw = await profile.dockerExec(
            'lens_api',
            `curl -sf http://couchdb0:5984/_up 2>/dev/null || echo "down"`,
        );
        results.push({
            service: 'DLT',
            severity: raw.includes('ok') ? 'ok' : 'critical',
            summary:  raw.includes('ok') ? 'CouchDB healthy' : 'CouchDB unreachable',
        });
    } catch {
        results.push({ service: 'DLT', severity: 'unknown', summary: 'CouchDB status unknown' });
    }

    // ── Anchoring queue (via Postgres agentLedgerAnchor table if exists) ─────
    try {
        const raw = await profile.dockerExec(
            'lens_postgres',
            `psql -U lens_user -d lens_db -t -A -c "SELECT COUNT(*) FROM \\"AgentLedgerAnchor\\" WHERE status='PENDING'" 2>/dev/null || echo "0"`,
        );
        const pending = parseInt(raw.trim(), 10) || 0;
        const sev = pending > 500 ? 'critical' : pending > 50 ? 'warn' : 'ok';
        results.push({
            service: 'DLT',
            severity: sev,
            summary: `anchoring queue: ${pending} pending events`,
            ...(pending > 50 ? { suggestion: 'Run --fix to flush anchoring retry queue' } : {}),
        });
    } catch {
        results.push({ service: 'DLT', severity: 'unknown', summary: 'anchoring queue not readable' });
    }

    // ── Last successful anchor ────────────────────────────────────────────────
    try {
        const raw = await profile.dockerExec(
            'lens_postgres',
            `psql -U lens_user -d lens_db -t -A -c "SELECT extract(epoch from (now()-MAX(\\"updatedAt\\"))) FROM \\"AgentLedgerAnchor\\" WHERE status='CONFIRMED'" 2>/dev/null || echo ""`,
        );
        const secs = parseFloat(raw.trim());
        if (!isNaN(secs)) {
            const hours = secs / 3600;
            const label = hours < 1 ? `${Math.round(secs / 60)}min ago` : `${hours.toFixed(1)}h ago`;
            const sev   = hours > 4 ? 'critical' : hours > 2 ? 'warn' : 'ok';
            results.push({ service: 'DLT', severity: sev, summary: `last anchor: ${label}` });
        }
    } catch { /* non-fatal */ }

    return results;
}

async function isDltMocked(profile: Profile): Promise<boolean> {
    try {
        const raw = await profile.dockerExec(
            'lens_api',
            `sh -c 'echo $ENABLE_LEDGER_MOCK'`,
        );
        return raw.trim() === 'true';
    } catch {
        return true;  // default: treat as mocked if we can't determine
    }
}

async function checkOpsEndpoint(
    profile: Profile,
    container: string,
    port: string,
    label: string,
): Promise<CheckResult> {
    try {
        // Check if container exists and is running first
        const state = await profile.dockerExec('lens_api',
            `docker inspect --format '{{.State.Status}}' ${container} 2>/dev/null || echo "absent"`);
        if (state !== 'running') {
            return { service: 'DLT', severity: 'critical', summary: `${label} container not running (${state})`, suggestion: 'docker compose --profile dlt up -d' };
        }
        // Ping ops healthz
        const health = await profile.dockerExec(container,
            `curl -sf http://localhost:${port}/healthz 2>/dev/null || echo "fail"`);
        if (health.includes('fail')) {
            return { service: 'DLT', severity: 'warn', summary: `${label} container running but ops endpoint unhealthy` };
        }
        return { service: 'DLT', severity: 'ok', summary: `${label} healthy` };
    } catch {
        return { service: 'DLT', severity: 'critical', summary: `${label} unreachable` };
    }
}

export async function dltQueueDepth(profile: Profile): Promise<number> {
    try {
        const raw = await profile.dockerExec(
            'lens_postgres',
            `psql -U lens_user -d lens_db -t -A -c "SELECT COUNT(*) FROM \\"AgentLedgerAnchor\\" WHERE status='PENDING'" 2>/dev/null || echo "0"`,
        );
        return parseInt(raw.trim(), 10) || 0;
    } catch {
        return 0;
    }
}
