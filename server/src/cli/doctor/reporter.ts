import type { CheckResult, EtaAlert, LogDigest, CausalChain, Severity } from './types.js';

// ── ANSI colours ──────────────────────────────────────────────────────────────
const C = {
    reset:  '\x1b[0m',
    bold:   '\x1b[1m',
    red:    '\x1b[31m',
    green:  '\x1b[32m',
    yellow: '\x1b[33m',
    cyan:   '\x1b[36m',
    gray:   '\x1b[90m',
    white:  '\x1b[97m',
    dim:    '\x1b[2m',
};

const noColor = process.env.NO_COLOR === '1' || !process.stdout.isTTY;
const col = (s: string, code: string) => (noColor ? s : `${code}${s}${C.reset}`);

const SEV_ICON: Record<Severity, string> = {
    ok:      col('✓', C.green),
    warn:    col('⚠', C.yellow),
    critical:col('✗', C.red),
    unknown: col('•', C.gray),
};

const SEV_ETA_ICON: Record<'ok' | 'warn' | 'critical', string> = {
    ok:       col('✓', C.green),
    warn:     col('🟡', C.yellow),
    critical: col('🔴', C.red),
};

// ── Dashboard ─────────────────────────────────────────────────────────────────

export function renderDashboard(
    results:  CheckResult[],
    env:      string,
    jsonMode: boolean,
): void {
    if (jsonMode) {
        console.log(JSON.stringify({ type: 'dashboard', env, results }, null, 2));
        return;
    }

    const now   = new Date().toLocaleString('en-IN', { hour12: false });
    const width = 60;
    const line  = '─'.repeat(width);

    console.log(`\n${col('LENS Health', C.bold)}  ${now}  ${col(`[${env}]`, C.cyan)}`);
    console.log(line);

    // Group by service
    const byService = new Map<string, CheckResult[]>();
    for (const r of results) {
        if (!byService.has(r.service)) byService.set(r.service, []);
        byService.get(r.service)!.push(r);
    }

    const serviceOrder = ['API', 'POSTGRES', 'REDIS', 'BULLMQ', 'KAFKA', 'KUZU', 'DLT', 'AGENTS', 'SECURITY'];
    const seen = new Set<string>();

    for (const svc of [...serviceOrder, ...byService.keys()]) {
        if (seen.has(svc) || !byService.has(svc)) continue;
        seen.add(svc);
        const group  = byService.get(svc)!;
        const worstSev = worstOf(group.map((r) => r.severity));
        const summaries = group.map((r) => r.summary).join(' · ');
        console.log(`${SEV_ICON[worstSev]}  ${col(svc.padEnd(12), C.bold)} ${col(summaries, worstSev === 'critical' ? C.red : worstSev === 'warn' ? C.yellow : C.reset)}`);
        for (const r of group) {
            if (r.details) for (const d of r.details) console.log(`   ${col('↳', C.gray)} ${d}`);
            if (r.suggestion) console.log(`   ${col('→', C.cyan)} ${r.suggestion}`);
        }
    }

    console.log(line);

    const critCount = results.filter((r) => r.severity === 'critical').length;
    const warnCount = results.filter((r) => r.severity === 'warn').length;
    const statusLine = critCount === 0 && warnCount === 0
        ? col('All systems healthy', C.green)
        : [
            critCount > 0 ? col(`${critCount} critical`, C.red) : '',
            warnCount > 0 ? col(`${warnCount} warnings`, C.yellow) : '',
          ].filter(Boolean).join('  ·  ');

    console.log(statusLine);
    if (critCount > 0 || warnCount > 0) {
        console.log(col('Run with --fix to remediate  ·  --deep for full trace', C.dim));
    }
    console.log();
}

// ── ETA block ─────────────────────────────────────────────────────────────────

export function renderEta(alerts: EtaAlert[], jsonMode: boolean): void {
    if (jsonMode) {
        console.log(JSON.stringify({ type: 'eta', alerts }, null, 2));
        return;
    }

    const width = 60;
    console.log(`\n${col('ETA Alerts', C.bold)}`);
    console.log('─'.repeat(width));

    for (const a of alerts) {
        if (a.stable && a.severity === 'ok') {
            console.log(`${SEV_ETA_ICON.ok}   ${col(a.name.padEnd(30), C.gray)} stable`);
            continue;
        }
        const icon  = SEV_ETA_ICON[a.severity === 'critical' ? 'critical' : a.severity === 'warn' ? 'warn' : 'ok'];
        const label = a.etaHours !== null
            ? col(a.etaLabel.padEnd(12), a.severity === 'critical' ? C.red : C.yellow)
            : col('stable      ', C.green);

        console.log(`${icon}  ${col(a.name.padEnd(30), C.bold)} ${label}`);
        console.log(`   ${col('Current:', C.gray)} ${a.current}  ${col('Cap:', C.gray)} ${a.capacity}  ${col('Trend:', C.gray)} ${a.trend}`);
        if (a.severity !== 'ok') console.log(`   ${col('→', C.cyan)} ${a.action}`);
    }

    console.log('─'.repeat(width));
    const readingNote = col('ETA accuracy improves with more readings — run doctor periodically', C.dim);
    console.log(readingNote);
    console.log();
}

// ── Log digest ────────────────────────────────────────────────────────────────

export function renderLogs(
    digests:  LogDigest[],
    chains:   CausalChain[],
    since:    string,
    jsonMode: boolean,
): void {
    if (jsonMode) {
        console.log(JSON.stringify({ type: 'logs', since, digests, chains }, null, 2));
        return;
    }

    const width = 60;
    console.log(`\n${col(`Log Digest  [last ${since}]`, C.bold)}`);
    console.log('─'.repeat(width));

    for (const d of digests) {
        const hasIssue = d.errorCount > 0 || d.anomaly;
        const icon = hasIssue ? SEV_ICON.critical : d.warnCount > 0 ? SEV_ICON.warn : SEV_ICON.ok;
        console.log(`\n${icon}  ${col(d.service, C.bold)}`);

        if (d.errorCount === 0 && d.warnCount === 0) {
            console.log(`   ${col('No errors or warnings', C.gray)}`);
        }
        if (d.errorCount > 0) {
            const anomalyFlag = d.anomaly ? col('  ← ANOMALY', C.red) : '';
            console.log(`   ${col('ERROR', C.red)} ×${d.errorCount}${anomalyFlag}`);
        }
        if (d.warnCount > 0) {
            console.log(`   ${col('WARN', C.yellow)} ×${d.warnCount}`);
        }
        for (const e of d.topErrors) {
            console.log(`   ${col('↳', C.gray)} "${e.message.slice(0, 100)}" ×${e.count}  rate:${e.ratePerHour}/hr  first:${e.first}  last:${e.last}`);
        }
    }

    if (chains.length > 0) {
        console.log(`\n${col('Causal Chains Detected:', C.bold)}`);
        for (const chain of chains) {
            console.log(`\n  ${col(chain.anchorTs, C.gray)} — ${chain.description}`);
            for (const evt of chain.events) {
                console.log(`    ${col('└─►', C.cyan)} ${evt.ts}  ${col(evt.service, C.bold)}  ${evt.msg}`);
            }
        }
    }

    console.log('\n' + '─'.repeat(width));
    console.log();
}

// ── Fix plan ──────────────────────────────────────────────────────────────────

export function renderFixPlan(items: { id: string; description: string; impact: string }[]): void {
    if (items.length === 0) {
        console.log(col('\nNothing to fix — all checks passed.', C.green));
        return;
    }
    console.log(`\n${col('Fix Plan', C.bold)}`);
    console.log('─'.repeat(60));
    items.forEach((item, i) => {
        console.log(`  [${i + 1}] ${item.description}`);
        console.log(`      ${col(item.impact, C.dim)}`);
    });
    console.log('─'.repeat(60));
    console.log(col('  VM / container changes require: --config (separate command)', C.dim));
    console.log(col('  Secrets / env changes: manual only', C.dim));
}

export function renderFixResult(id: string, result: { fixed: number; message: string; error?: string }): void {
    const icon = result.error ? SEV_ICON.critical : SEV_ICON.ok;
    console.log(`  ${icon} [${id}] ${result.message}`);
    if (result.error) console.log(`      ${col(result.error, C.red)}`);
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function worstOf(severities: Severity[]): Severity {
    if (severities.includes('critical')) return 'critical';
    if (severities.includes('warn'))     return 'warn';
    if (severities.includes('unknown'))  return 'unknown';
    return 'ok';
}
