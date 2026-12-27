import type { Profile, ConfigWarning, WarnTier } from '../types.js';

// ── Minimums that are constitutionally blocked — never negotiable ─────────────
const HARD_MINIMUMS: Record<string, { minMb: number; reason: string }> = {
    lens_postgres:            { minMb: 512,  reason: 'Postgres shared_buffers + active connections require at least 512 MB' },
    'peer0.org1.example.com': { minMb: 512,  reason: 'Hyperledger Fabric peer minimum operating floor is 512 MB' },
    'peer0.org2.example.com': { minMb: 512,  reason: 'Hyperledger Fabric peer minimum operating floor is 512 MB' },
    lens_kafka:               { minMb: 512,  reason: 'Kafka broker needs at least 512 MB for JVM heap + OS page cache' },
    lens_kuzu:                { minMb: 256,  reason: 'KuzuDB graph engine minimum working set is 256 MB' },
};

// ── Active session drain required before VM resize ────────────────────────────
const VM_RESIZE_SERVICES_AFFECTED = [
    'lens_api → all HTTP requests fail',
    'lens_kafka → in-flight messages lost (not yet persisted)',
    'lens_redis → active BullMQ jobs become orphaned',
    'DLT peer → open gRPC streams terminated; resync needed on restart',
    'KuzuDB → WAL flushed on clean shutdown (data safe)',
    'Postgres → clean shutdown (data safe)',
];

// ── Main warning builder ──────────────────────────────────────────────────────

export interface ResourceCurrent {
    usedMb:   number;
    maxMb:    number;
    cpuPct:   number;
}

export async function buildMemoryWarning(
    _profile: Profile,
    container: string,
    toMb: number,
    current: ResourceCurrent,
): Promise<ConfigWarning> {

    // BLOCKED: below hard minimum
    const hardMin = HARD_MINIMUMS[container];
    if (hardMin && toMb < hardMin.minMb) {
        return {
            tier:        'blocked',
            headline:    `BLOCKED: ${container} memory below safe minimum`,
            bullets: [
                `Proposed: ${toMb} MB`,
                `Minimum:  ${hardMin.minMb} MB`,
                hardMin.reason,
                'lens-doctor will not apply this value.',
            ],
            blockReason: `${container} cannot run below ${hardMin.minMb} MB`,
        };
    }

    // CRITICAL: below current usage
    if (current.usedMb > 0 && toMb < current.usedMb) {
        return {
            tier:          'critical',
            headline:      `CRITICAL — PROPOSED LIMIT IS BELOW CURRENT USAGE`,
            bullets: [
                `Current usage:    ${current.usedMb} MB`,
                `Proposed limit:   ${toMb} MB  ← BELOW current usage`,
                `This will cause an immediate OOM kill the next time ${container} exceeds ${toMb} MB.`,
                `${container} does not have a graceful degradation mode — it will crash.`,
                `Recommended minimum: ${Math.round(current.usedMb * 1.5)} MB (1.5× current)`,
            ],
            confirmPhrase: `I accept oom risk for ${container}`,
        };
    }

    // WARNING: free margin < 20%
    if (current.usedMb > 0 && (toMb - current.usedMb) / toMb < 0.20) {
        return {
            tier:    'warning',
            headline: `WARNING — LOW MEMORY MARGIN`,
            bullets: [
                `Current usage:  ${current.usedMb} MB`,
                `Proposed limit: ${toMb} MB   (only ${toMb - current.usedMb} MB margin)`,
                `Recommendation: Set limit to at least ${Math.round(current.usedMb * 1.5)} MB (1.5× current).`,
                `Under load, ${container} may approach the limit and trigger eviction / OOM.`,
                container === 'lens_redis'
                    ? 'Redis eviction policy will remove BullMQ job data if memory is exceeded.'
                    : '',
            ].filter(Boolean),
        };
    }

    // Kafka-specific: buffer / page cache warning
    if (container === 'lens_kafka' && toMb < 1024) {
        return {
            tier:    'warning',
            headline: `WARNING — KAFKA BUFFER RISK`,
            bullets: [
                `Proposed: ${toMb} MB`,
                'Kafka relies on OS page cache for performance.',
                'Below 1 GB, consumer lag spikes and producer backpressure are likely.',
                'Recommended minimum for this partition count: 1024 MB',
            ],
        };
    }

    // DLT peer: any change requires container restart warning
    if (container.startsWith('peer0.') || container.startsWith('orderer.')) {
        return {
            tier:          'critical',
            headline:      `CRITICAL — DLT PEER RESOURCE CHANGE`,
            bullets: [
                'Changing Fabric peer resources requires a container restart.',
                'Any block currently being committed will be interrupted.',
                'Peer will need to re-sync from orderer on restart (duration: unknown).',
                'During re-sync, DLT anchoring will fail silently — events will queue.',
                'Only change Fabric peer resources during a maintenance window with no active task submissions.',
            ],
            confirmPhrase: `restart ${container}`,
        };
    }

    // ADVISORY: safe change
    return {
        tier:    'advisory',
        headline: `ADVISORY — container will be recreated`,
        bullets: [
            `${container} will be stopped and restarted with new limits.`,
            'Brief service interruption (< 5 seconds typically).',
        ],
    };
}

export async function buildCpuWarning(
    container: string,
    toCpus: number,
    current: ResourceCurrent,
): Promise<ConfigWarning> {
    if (current.cpuPct > 0 && toCpus * 100 < current.cpuPct * 1.2) {
        return {
            tier:    'warning',
            headline: `WARNING — CPU REDUCTION NEAR CURRENT USAGE`,
            bullets: [
                `Current CPU usage (5min avg): ${current.cpuPct.toFixed(1)}%`,
                `Proposed limit: ${toCpus} CPUs (=${(toCpus * 100).toFixed(0)}%)`,
                'CPU throttling is live — no container restart required.',
                'Agent tool-call loops are CPU-sensitive; heavy concurrent runs may time out.',
            ],
        };
    }
    return {
        tier:    'advisory',
        headline: 'ADVISORY — CPU throttle applied live',
        bullets: [
            `${container} will be CPU-limited to ${toCpus} CPUs.`,
            'No container restart required.',
            `Current CPU usage: ${current.cpuPct.toFixed(1)}% — within proposed limit.`,
        ],
    };
}

export async function buildVmResizeWarning(
    activeSessions: number,
    _vmCpu: number,
    _vmRamGb: number,
): Promise<ConfigWarning> {
    const bullets = [
        `This will STOP the entire VM (lens-vm · asia-south1-a).`,
        `All services will be offline for approximately 3–8 minutes.`,
        '',
        'Impact during downtime:',
        ...VM_RESIZE_SERVICES_AFFECTED.map((s) => `  • ${s}`),
        '',
        'Recovery risk:',
        '  If GCP resize fails, the VM may not restart automatically.',
        '  You will need to access the GCP console to diagnose.',
        '',
        'There is no rollback once the VM stop command is issued.',
    ];

    if (activeSessions > 0) {
        return {
            tier:        'blocked',
            headline:    `BLOCKED: ${activeSessions} active agent session(s) running`,
            bullets: [
                `A VM stop will orphan ${activeSessions} active session(s).`,
                'Run --fix first to drain active sessions, then retry --config.',
            ],
            blockReason: 'Active sessions must be drained before VM resize.',
        };
    }

    return {
        tier:          'critical',
        headline:      `CRITICAL — VM RESIZE (FULL STACK DOWNTIME)`,
        bullets,
        confirmPhrase: 'resize lens-vm',
    };
}

// ── Pre-flight gating ─────────────────────────────────────────────────────────

export interface PreflightResult {
    passed:   boolean;
    warnings: string[];
    blockers: string[];
}

export async function preflightConfig(profile: Profile): Promise<PreflightResult> {
    const warnings: string[] = [];
    const blockers: string[] = [];

    // Pending migrations
    try {
        const raw = await profile.dockerExec('lens_postgres',
            `psql -U lens_user -d lens_db -t -A -c "SELECT COUNT(*) FROM \\"_prisma_migrations\\" WHERE \\"finished_at\\" IS NULL"`);
        const pending = parseInt(raw.trim(), 10) || 0;
        if (pending > 0) warnings.push(`${pending} pending migrations — run --fix first`);
    } catch { /* non-fatal */ }

    // Active BullMQ jobs
    try {
        const raw = await profile.dockerExec('lens_redis', `redis-cli llen bull:agent-tasks:active`);
        const active = parseInt(raw.trim(), 10) || 0;
        if (active > 0) warnings.push(`${active} active BullMQ job(s) — may be disrupted`);
    } catch { /* non-fatal */ }

    // Active agent sessions
    try {
        const raw = await profile.dockerExec('lens_postgres',
            `psql -U lens_user -d lens_db -t -A -c "SELECT COUNT(*) FROM \\"AgentSession\\" WHERE status='RUNNING'"`);
        const running = parseInt(raw.trim(), 10) || 0;
        if (running > 0) blockers.push(`${running} RUNNING agent session(s) — drain with --fix before VM resize`);
    } catch { /* non-fatal */ }

    return { passed: blockers.length === 0, warnings, blockers };
}

// ── Tier display helpers ──────────────────────────────────────────────────────

export function tierLabel(tier: WarnTier): string {
    return { advisory: '⚡ ADVISORY', warning: '⚠  WARNING', critical: '⛔ CRITICAL', blocked: '🚫 BLOCKED' }[tier];
}
