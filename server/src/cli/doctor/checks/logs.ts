import type { Profile, LogDigest, LogEvent, CausalChain } from '../types.js';

// ── Per-service log pattern definitions ───────────────────────────────────────

interface ServicePattern {
    container:    string;
    errorRe:      RegExp;
    warnRe:       RegExp;
    topErrorRe:   RegExp[];
}

const SERVICE_PATTERNS: Record<string, ServicePattern> = {
    API: {
        container: 'lens_api',
        errorRe: /\b(ERROR|FATAL|Error:|UnhandledPromiseRejection)\b/i,
        warnRe:  /\b(WARN|Warning)\b/i,
        topErrorRe: [
            /Cannot read propert/,
            /ECONNREFUSED/,
            /prisma/i,
            /UnhandledPromiseRejection/,
            /agentSession.*FAILED/,
        ],
    },
    KAFKA: {
        container: 'lens_kafka',
        errorRe: /\[ERROR\]|\bERROR\b/,
        warnRe:  /\[WARN\]|\bWARN\b/,
        topErrorRe: [
            /LeaderNotAvailableException/,
            /OffsetOutOfRange/,
            /under.replicated/i,
            /ERROR.*NullPointerException/,
        ],
    },
    POSTGRES: {
        container: 'lens_postgres',
        errorRe: /\bERROR\b/,
        warnRe:  /\bWARN\b|\bFATAL\b/,
        topErrorRe: [
            /duration: \d{4}/,   // slow queries > 1000ms
            /out of shared memory/i,
            /deadlock detected/i,
            /connection.*refused/i,
        ],
    },
    REDIS: {
        container: 'lens_redis',
        errorRe: /\bWARNING\b|\bERROR\b/i,
        warnRe:  /\bNOTICE\b/i,
        topErrorRe: [
            /maxmemory-policy/i,
            /Can't save in background/i,
            /OOM/,
        ],
    },
    DLT: {
        container: 'peer0.org1.example.com',
        errorRe: /\bERRO\b|\bCRIT\b/,
        warnRe:  /\bWARN\b/,
        topErrorRe: [
            /failed to connect to orderer/i,
            /endorsement failure/i,
            /ledger.*error/i,
            /gossip.*error/i,
        ],
    },
    KUZU: {
        container: 'lens_api',
        errorRe: /kuzu.*error|KuzuError/i,
        warnRe:  /kuzu.*warn/i,
        topErrorRe: [/KuzuError/, /kuzu.*timeout/i],
    },
};

// ── Main log analysis entry point ─────────────────────────────────────────────

export interface LogAnalysis {
    digests:        LogDigest[];
    causalChains:   CausalChain[];
    rawEvents:      LogEvent[];
}

export async function analyzeLogs(
    profile: Profile,
    since: string,
    serviceFilter?: string,
    errorsOnly = false,
): Promise<LogAnalysis> {
    const digests:    LogDigest[]    = [];
    const allEvents:  LogEvent[]     = [];

    const services = serviceFilter
        ? Object.entries(SERVICE_PATTERNS).filter(([k]) => k.toLowerCase() === serviceFilter.toLowerCase())
        : Object.entries(SERVICE_PATTERNS);

    await Promise.all(
        services.map(async ([label, pat]) => {
            try {
                const raw = await profile.dockerLogs(pat.container, since);
                const digest = parseServiceLogs(label, raw, pat, errorsOnly);
                digests.push(digest);
                allEvents.push(...extractEvents(label, raw, pat));
            } catch {
                digests.push({
                    service: label, errorCount: 0, warnCount: 0,
                    topErrors: [], baselineErrors: 0, anomaly: false,
                });
            }
        }),
    );

    const causalChains = detectCausalChains(allEvents);
    return { digests, causalChains, rawEvents: allEvents };
}

// ── Log parsing helpers ───────────────────────────────────────────────────────

function parseServiceLogs(
    label: string,
    raw: string,
    pat: ServicePattern,
    errorsOnly: boolean,
): LogDigest {
    const lines      = raw.split('\n');
    let errorCount   = 0;
    let warnCount    = 0;
    const errorMsgs: Map<string, { count: number; first: string; last: string }> = new Map();

    const ts = () => new Date().toISOString().slice(11, 19);

    for (const line of lines) {
        if (!line.trim()) continue;
        const lineTs = extractTimestamp(line) ?? ts();

        if (pat.errorRe.test(line)) {
            errorCount++;
            const key = normalizeError(line);
            const existing = errorMsgs.get(key);
            if (existing) {
                existing.count++;
                existing.last = lineTs;
            } else {
                errorMsgs.set(key, { count: 1, first: lineTs, last: lineTs });
            }
        } else if (!errorsOnly && pat.warnRe.test(line)) {
            warnCount++;
        }
    }

    // Estimate rate per hour based on log window
    const windowHours = parseWindowHours(raw) || 1;
    const topErrors = Array.from(errorMsgs.entries())
        .sort((a, b) => b[1].count - a[1].count)
        .slice(0, 5)
        .map(([message, data]) => ({
            message: message.slice(0, 120),
            count: data.count,
            first: data.first,
            last: data.last,
            ratePerHour: Math.round(data.count / windowHours),
        }));

    return { service: label, errorCount, warnCount, topErrors, baselineErrors: 0, anomaly: errorCount > 50 };
}

function extractEvents(label: string, raw: string, pat: ServicePattern): LogEvent[] {
    const events: LogEvent[] = [];
    for (const line of raw.split('\n').slice(-500)) {
        if (!line.trim()) continue;
        const ts = extractTimestamp(line) ?? new Date().toISOString();
        if (pat.errorRe.test(line)) {
            events.push({ ts, service: label, level: 'error', message: line.slice(0, 200), count: 1 });
        }
    }
    return events;
}

function detectCausalChains(events: LogEvent[]): CausalChain[] {
    const chains: CausalChain[] = [];

    // Known causal patterns
    const causalRules: { trigger: RegExp; triggerService: string; consequent: RegExp; consequentService: string; description: string }[] = [
        {
            trigger: /OOM.kill|killed.*kafka|Out of memory/i,
            triggerService: 'VM',
            consequent: /ECONNREFUSED.*kafka|kafka.*ECONNREFUSED/i,
            consequentService: 'API',
            description: 'VM OOM killer killed Kafka → API lost Kafka connection',
        },
        {
            trigger: /failed to connect to orderer/i,
            triggerService: 'DLT',
            consequent: /endorsement failure|anchor.*fail/i,
            consequentService: 'DLT',
            description: 'Orderer connection lost → DLT endorsements failing',
        },
        {
            trigger: /FATAL|out of shared memory/i,
            triggerService: 'POSTGRES',
            consequent: /ECONNREFUSED.*postgres|prisma.*connect/i,
            consequentService: 'API',
            description: 'Postgres crash → API database connection failure',
        },
    ];

    for (const rule of causalRules) {
        const root = events.find((e) => e.service === rule.triggerService && rule.trigger.test(e.message));
        if (!root) continue;
        const rootTime = new Date(root.ts).getTime();
        const consequents = events.filter(
            (e) =>
                e.service === rule.consequentService &&
                rule.consequent.test(e.message) &&
                Math.abs(new Date(e.ts).getTime() - rootTime) < 5 * 60 * 1000,
        );
        if (consequents.length > 0) {
            chains.push({
                anchorTs: root.ts,
                description: rule.description,
                events: [root, ...consequents].map((e) => ({ ts: e.ts, service: e.service, msg: e.message.slice(0, 120) })),
            });
        }
    }

    return chains;
}

// ── Utility ───────────────────────────────────────────────────────────────────

function extractTimestamp(line: string): string | null {
    // ISO: 2026-06-18T08:52:14
    const m = line.match(/(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})/);
    return m ? m[1] : null;
}

function normalizeError(line: string): string {
    // Strip timestamps, memory addresses, IDs for grouping
    return line
        .replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z?/g, '')
        .replace(/0x[0-9a-f]+/gi, '0xADDR')
        .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, 'UUID')
        .replace(/\b\d{5,}\b/g, 'N')
        .trim()
        .slice(0, 150);
}

function parseWindowHours(raw: string): number {
    const lines = raw.split('\n').filter((l) => l.trim());
    if (lines.length < 2) return 1;
    const first = extractTimestamp(lines[0]);
    const last  = extractTimestamp(lines[lines.length - 1]);
    if (!first || !last) return 1;
    const diff = (new Date(last).getTime() - new Date(first).getTime()) / 3_600_000;
    return Math.max(diff, 0.01);
}
