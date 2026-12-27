import { beforeAll, describe, expect, it, vi } from 'vitest';
import { ANCHOR_REQUIRED_EVENTS, GRC_LEDGER_EVENTS, grcSubjectKey } from './constants.js';
import { processGrcAnchorJob, type GrcAnchorJobData, type GrcAttestationDb } from './grc-anchor.jobs.js';
import { GrcAttestationService, hashCanonical, type GrcAttestParams } from './grc-attestation.service.js';

interface RecordedUpdate {
    delegate: 'riskAssessment' | 'finding';
    where:    { id: string };
    data:     { anchorState: string; dltTxId?: string };
}

const makeDb = (riskEnabled: boolean) => {
    const updates: RecordedUpdate[] = [];
    const db: GrcAttestationDb = {
        organization: {
            findUnique: async () => ({ settings: { risk: { enabled: riskEnabled } } }),
        },
        grcRiskAssessment: {
            update: async (args) => {
                updates.push({ delegate: 'riskAssessment', where: args.where, data: args.data });
                return {};
            },
        },
        grcFinding: {
            update: async (args) => {
                updates.push({ delegate: 'finding', where: args.where, data: args.data });
                return {};
            },
        },
    };
    return { db, updates };
};

const baseParams: GrcAttestParams = {
    orgId:         'org-1',
    eventType:     GRC_LEDGER_EVENTS.EVIDENCE_ATTACHED,
    subject:       { entity: 'evidence', id: 'EV-1' },
    previousState: 'DRAFT',
    newState:      'ATTACHED',
    maker:         'user-1',
    actor:         'HUMAN_PROXY',
};

describe('GRC attestation', () => {
    beforeAll(() => {
        process.env.ENABLE_LEDGER_MOCK = 'true';
    });

    it('builds the grc: subject key convention', () => {
        expect(grcSubjectKey('risk', 'R-14')).toBe('grc:risk:R-14');
    });

    it('requires anchoring for exactly the governance-terminal events', () => {
        expect([...ANCHOR_REQUIRED_EVENTS].sort()).toEqual(['FINDING_CLOSED', 'RISK_ACCEPTED']);
    });

    it('is a no-op when the org flag is off', async () => {
        const { db, updates } = makeDb(false);
        const enqueue = vi.fn(async () => {});
        const service = new GrcAttestationService(db, enqueue);

        const result = await service.attest(baseParams);

        expect(result).toBeNull();
        expect(enqueue).not.toHaveBeenCalled();
        expect(updates).toEqual([]);
    });

    it('anchors best-effort events directly and lands dltTxId on the target', async () => {
        const { db, updates } = makeDb(true);
        const enqueue = vi.fn(async () => {});
        const service = new GrcAttestationService(db, enqueue);

        const result = await service.attest({
            ...baseParams,
            anchorTarget: { model: 'riskAssessment', id: 'assess-1' },
        });

        expect(result?.mode).toBe('direct');
        expect(result && 'dltTxId' in result && result.dltTxId).toMatch(/^mock-tx-/);
        expect(enqueue).not.toHaveBeenCalled();
        expect(updates).toEqual([
            expect.objectContaining({
                delegate: 'riskAssessment',
                where:    { id: 'assess-1' },
                data:     expect.objectContaining({ anchorState: 'ANCHORED' }),
            }),
        ]);
    });

    it('queues anchor-required events and marks the target PENDING', async () => {
        const { db, updates } = makeDb(true);
        const enqueued: GrcAnchorJobData[] = [];
        const service = new GrcAttestationService(db, async (data) => { enqueued.push(data); });

        const result = await service.attest({
            ...baseParams,
            eventType:    GRC_LEDGER_EVENTS.RISK_ACCEPTED,
            subject:      { entity: 'risk', id: 'R-14' },
            checker:      'approver-1',
            anchorTarget: { model: 'riskAssessment', id: 'assess-2' },
        });

        expect(result?.mode).toBe('queued');
        expect(enqueued).toHaveLength(1);
        expect(enqueued[0].receipt.eventType).toBe('RISK_ACCEPTED');
        expect(enqueued[0].receipt.taskId).toBe('grc:risk:R-14');
        expect(enqueued[0].receipt.checkerAgent).toBe('approver-1');
        expect(updates).toEqual([
            expect.objectContaining({ data: expect.objectContaining({ anchorState: 'PENDING' }) }),
        ]);
    });

    it('processGrcAnchorJob lands the receipt and flips the target to ANCHORED', async () => {
        const { db, updates } = makeDb(true);
        const service = new GrcAttestationService(db, async () => {});
        const queuedResult = await service.attest({
            ...baseParams,
            eventType:    GRC_LEDGER_EVENTS.FINDING_CLOSED,
            subject:      { entity: 'finding', id: 'FND-9' },
            anchorTarget: { model: 'finding', id: 'FND-9' },
        });
        expect(queuedResult?.mode).toBe('queued');

        const job: GrcAnchorJobData = {
            receipt: {
                id: 'receipt-1', orgId: 'org-1', taskId: grcSubjectKey('finding', 'FND-9'),
                sessionHex: '', delegationId: '', previousState: 'VERIFICATION', newState: 'CLOSED',
                eventType: 'FINDING_CLOSED', parentHash: '', makerAgent: 'user-1', checkerAgent: 'verifier-1',
                authorityScope: [], riskLevel: 'HIGH', policyVersion: '', policyHash: '',
                datasetHash: '', modelVersion: '', confidenceScore: 0, actor: 'HUMAN_PROXY', signatures: [],
            },
            target: { model: 'finding', id: 'FND-9' },
        };

        const dltTxId = await processGrcAnchorJob(job, db);

        expect(dltTxId).toMatch(/^mock-tx-/);
        expect(updates.at(-1)).toEqual(
            expect.objectContaining({
                delegate: 'finding',
                data:     expect.objectContaining({ anchorState: 'ANCHORED', dltTxId }),
            }),
        );
    });

    it('hashCanonical is stable across key order', () => {
        const a = hashCanonical({ likelihood: 4, impact: 3, methodVersion: '1.0' });
        const b = hashCanonical({ methodVersion: '1.0', impact: 3, likelihood: 4 });
        expect(a).toBe(b);
        expect(a).toMatch(/^[0-9a-f]{64}$/);
    });

    // P3 (regression): a naive `JSON.stringify(payload, Object.keys(payload).sort())`
    // filters EVERY nesting level to the top-level key allowlist, so a nested
    // object's own keys — never in that allowlist — vanish, collapsing to `{}`.
    // The runtime-signal evidence payload (grc-runtime-evidence.service.ts,
    // byRiskLevel) is exactly this shape.
    it('hashCanonical does not silently drop nested object content', () => {
        const withData = hashCanonical({ signal: 'x', byRiskLevel: { HIGH: 3, LOW: 1 } });
        const empty = hashCanonical({ signal: 'x', byRiskLevel: {} });
        const differentData = hashCanonical({ signal: 'x', byRiskLevel: { HIGH: 1, LOW: 3 } });
        expect(withData).not.toBe(empty);
        expect(withData).not.toBe(differentData);
    });

    it('hashCanonical is stable across nested key order too', () => {
        const a = hashCanonical({ signal: 'x', byRiskLevel: { HIGH: 3, LOW: 1 } });
        const b = hashCanonical({ byRiskLevel: { LOW: 1, HIGH: 3 }, signal: 'x' });
        expect(a).toBe(b);
    });
});
