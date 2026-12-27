import prisma from '../lib/prisma.js';
import { GrcEvidenceService } from './grc-evidence.service.js';
import { hashCanonical } from './grc-attestation.service.js';

// Runtime-signal auto-evidence (adaptation plan §5.6): LENS's own governance
// machinery produces compliance evidence. Controls opt in by carrying one of
// these templateKeys; the sweep snapshots the live signal, hashes it, and
// attaches it as AGENT evidence — anchored provenance included. The agent
// runtime is the connector.
export const RUNTIME_SIGNAL_TEMPLATES = {
    'lens-audit-anchoring': {
        name:        'DLT audit-anchor continuity snapshot',
        collect:     collectAuditAnchoring,
    },
    'lens-execution-policies': {
        name:        'Runtime execution policies in force',
        collect:     collectExecutionPolicies,
    },
} as const;

export type RuntimeSignalKey = keyof typeof RUNTIME_SIGNAL_TEMPLATES;

export const RUNTIME_COLLECT_INTERVAL_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Collect when no agent-collected artifact exists yet or the last one has aged out. */
export function shouldCollectRuntimeEvidence(input: {
    lastCollectedAt: Date | null;
    now:             Date;
    intervalDays?:   number;
}): boolean {
    if (!input.lastCollectedAt) return true;
    const interval = (input.intervalDays ?? RUNTIME_COLLECT_INTERVAL_DAYS) * DAY_MS;
    return input.now.getTime() - input.lastCollectedAt.getTime() >= interval;
}

async function collectAuditAnchoring(orgId: string): Promise<Record<string, unknown>> {
    const [count, latest] = await Promise.all([
        prisma.auditAnchor.count({ where: { orgId } }),
        prisma.auditAnchor.findFirst({
            where:   { orgId },
            orderBy: { anchoredAt: 'desc' },
            select:  { merkleRoot: true, txHash: true, anchoredAt: true },
        }),
    ]);
    return {
        signal:           'lens-audit-anchoring',
        anchorCount:      count,
        latestMerkleRoot: latest?.merkleRoot ?? null,
        latestTxHash:     latest?.txHash ?? null,
        latestAnchoredAt: latest?.anchoredAt?.toISOString() ?? null,
    };
}

async function collectExecutionPolicies(orgId: string): Promise<Record<string, unknown>> {
    const profiles = await prisma.executionPolicyProfile.findMany({
        where:  { orgId, isActive: true },
        select: { name: true, agentRole: true, riskLevel: true, humanJudgmentRequired: true },
    });
    return {
        signal:         'lens-execution-policies',
        activeProfiles: profiles.length,
        byRiskLevel:    profiles.reduce<Record<string, number>>((acc, p) => {
            acc[p.riskLevel] = (acc[p.riskLevel] ?? 0) + 1;
            return acc;
        }, {}),
        humanCheckpointed: profiles.filter((p) => p.humanJudgmentRequired).length,
    };
}

export class GrcRuntimeEvidenceService {
    constructor(private readonly evidenceService = new GrcEvidenceService()) {}

    /**
     * Sweep shared with the periodic scan: for every enabled org, every control
     * carrying a runtime-signal templateKey gets a fresh, hashed, ledger-attested
     * snapshot of the live signal once the previous one ages out.
     */
    async runSweep(now = new Date()): Promise<number> {
        const orgs = await prisma.organization.findMany({
            where:  { settings: { path: ['risk', 'enabled'], equals: true } },
            select: { id: true },
        });

        let collected = 0;
        for (const org of orgs) {
            const controls = await prisma.grcControl.findMany({
                where:  { orgId: org.id, templateKey: { in: Object.keys(RUNTIME_SIGNAL_TEMPLATES) } },
                select: { id: true, ownerId: true, templateKey: true },
            });
            for (const control of controls) {
                const signal = RUNTIME_SIGNAL_TEMPLATES[control.templateKey as RuntimeSignalKey];
                const last = await prisma.grcEvidence.findFirst({
                    where:   { orgId: org.id, controlId: control.id, source: 'AGENT' },
                    orderBy: { collectedAt: 'desc' },
                    select:  { collectedAt: true },
                });
                if (!shouldCollectRuntimeEvidence({ lastCollectedAt: last?.collectedAt ?? null, now })) {
                    continue;
                }

                const payload = await signal.collect(org.id);
                await this.evidenceService.attach({
                    orgId:               org.id,
                    controlId:           control.id,
                    name:                `${signal.name} — ${now.toISOString().slice(0, 10)}`,
                    source:              'AGENT',
                    artifactHash:        hashCanonical(payload),
                    refreshIntervalDays: RUNTIME_COLLECT_INTERVAL_DAYS + 30,
                    ownerId:             control.ownerId ?? undefined,
                    actorId:             'system:grc-runtime-collector',
                    actor:               'AI_AGENT',
                });
                collected += 1;
            }
        }
        return collected;
    }
}
