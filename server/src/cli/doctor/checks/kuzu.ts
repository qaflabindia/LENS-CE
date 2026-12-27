import type { Profile, CheckResult } from '../types.js';

const KUZU_PATH = '/app/data/kuzu';

export async function checkKuzu(profile: Profile): Promise<CheckResult[]> {
    const results: CheckResult[] = [];

    // ── Directory accessible ──────────────────────────────────────────────────
    try {
        await profile.dockerExec('lens_api', `ls ${KUZU_PATH}`);
    } catch {
        return [{
            service: 'KUZU',
            severity: 'critical',
            summary: 'data directory not accessible',
            suggestion: 'Check lens_api volume mount for /app/data/kuzu',
        }];
    }

    // ── Size ──────────────────────────────────────────────────────────────────
    try {
        const raw = await profile.dockerExec('lens_api', `du -sh ${KUZU_PATH} 2>/dev/null`);
        const size = raw.split('\t')[0].trim();
        results.push({ service: 'KUZU', severity: 'ok', summary: `graph DB accessible · ${size} on disk` });
    } catch {
        results.push({ service: 'KUZU', severity: 'unknown', summary: 'could not read graph DB size' });
    }

    // ── Lock file (detects crash without clean shutdown) ──────────────────────
    try {
        const lock = await profile.dockerExec(
            'lens_api',
            `find ${KUZU_PATH} -name ".lock" -newer ${KUZU_PATH} 2>/dev/null | wc -l`,
        );
        if (parseInt(lock.trim(), 10) > 0) {
            results.push({
                service: 'KUZU',
                severity: 'warn',
                summary: 'stale lock file detected — possible unclean shutdown',
                suggestion: 'Restart lens_api; if issue persists inspect /app/data/kuzu/.lock',
            });
        }
    } catch { /* non-fatal */ }

    // ── Node / edge count via embedded query ──────────────────────────────────
    try {
        const script = [
            `const kuzu = require('/app/node_modules/kuzu');`,
            `(async () => {`,
            `  const db = new kuzu.Database('${KUZU_PATH}', 0, true);`,
            `  const conn = new kuzu.Connection(db);`,
            `  const r = await conn.query('MATCH (n) RETURN count(n) AS c');`,
            `  const rows = await r.getAll();`,
            `  console.log(JSON.stringify(rows));`,
            `  db.close();`,
            `})().catch(e => { console.log(JSON.stringify([])); });`,
        ].join(' ');

        const raw = await profile.dockerExec('lens_api', `node -e "${script.replace(/"/g, '\\"')}"`);
        const rows = JSON.parse(raw.trim());
        const nodeCount = rows[0]?.c ?? 0;

        results.push({
            service: 'KUZU',
            severity: 'ok',
            summary: `${Number(nodeCount).toLocaleString()} nodes in graph`,
        });
    } catch {
        // Query failure isn't critical — the API itself handles graceful KuzuDB errors
        results.push({ service: 'KUZU', severity: 'unknown', summary: 'could not query node count (non-fatal)' });
    }

    return results;
}
