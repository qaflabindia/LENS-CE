import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AgenticLedgerService, type TrustStateTransitionInput } from '../../ledger/agentic-ledger.service.js';
import { GRC_LEDGER_EVENTS } from '../constants.js';
import { getGrcAnchorQueue, retryGrcAnchorJob, startGrcAnchorWorker, stopGrcAnchorWorker } from '../grc-anchor.queue.js';
import { cleanupOrgs, createOrgFixture, createUserFixture, testDb, truncateGrcTables, type OrgFixture, type UserFixture } from './fixtures.js';

const orgIds: string[] = [];
let org: OrgFixture;
let verifier: UserFixture;

function buildReceipt(overrides: Partial<TrustStateTransitionInput> & { id: string; orgId: string }): TrustStateTransitionInput {
    return {
        taskId:        `grc:finding:${overrides.id}`,
        sessionHex:    '',
        delegationId:  '',
        previousState: 'VERIFICATION',
        newState:      'CLOSED',
        eventType:     GRC_LEDGER_EVENTS.FINDING_CLOSED,
        parentHash:    '',
        makerAgent:    'tester',
        checkerAgent:  '',
        authorityScope: [],
        riskLevel:     'MEDIUM',
        policyVersion: '',
        policyHash:    '',
        datasetHash:   '',
        modelVersion:  '',
        confidenceScore: 0,
        actor:         'HUMAN_PROXY',
        signatures:    [],
        ...overrides,
    };
}

async function waitFor(check: () => Promise<boolean>, timeoutMs = 10_000, intervalMs = 100): Promise<void> {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
        if (await check()) return;
        await new Promise((r) => setTimeout(r, intervalMs));
    }
    throw new Error('waitFor timed out');
}

beforeAll(async () => {
    org = await createOrgFixture();
    orgIds.push(org.orgId);
    verifier = await createUserFixture(org.orgId, 'REVIEWER');
    startGrcAnchorWorker();
});

afterEach(async () => {
    await truncateGrcTables();
    vi.restoreAllMocks();
});

afterAll(async () => {
    await stopGrcAnchorWorker();
    await cleanupOrgs(orgIds);
    await testDb.$disconnect();
});

describe('Manual anchor retry (P2) against live Redis + Postgres', () => {
    it('recovers a receipt whose first ledger call failed, once an admin retries it', async () => {
        const finding = await testDb.grcFinding.create({
            data: {
                id: randomUUID(), orgId: org.orgId, title: 'Access review gap', severity: 'HIGH',
                source: 'Internal review', status: 'CLOSED', verifierId: verifier.id,
                anchorState: 'PENDING', closedAt: new Date(),
            },
        });

        const spy = vi.spyOn(AgenticLedgerService, 'recordStateTransition')
            .mockRejectedValueOnce(new Error('simulated ledger outage'));

        const receiptId = randomUUID();
        await getGrcAnchorQueue().add(
            'anchor-receipt',
            {
                receipt: buildReceipt({ id: receiptId, orgId: org.orgId }),
                target:  { model: 'finding', id: finding.id },
            },
            { jobId: `grc-anchor-${receiptId}`, attempts: 1 },
        );

        // Retry-budget exhaustion (attempts: 1, so the very first failure exhausts it)
        // is exactly the real worker.on('failed') path — no fake timers, no mocked queue.
        await waitFor(async () => {
            const row = await testDb.grcFinding.findUniqueOrThrow({ where: { id: finding.id } });
            return row.anchorState === 'FAILED';
        });
        expect(spy).toHaveBeenCalledTimes(1);

        const retried = await retryGrcAnchorJob({ model: 'finding', id: finding.id });
        expect(retried).toBe(true);

        await waitFor(async () => {
            const row = await testDb.grcFinding.findUniqueOrThrow({ where: { id: finding.id } });
            return row.anchorState === 'ANCHORED';
        });
        const finalRow = await testDb.grcFinding.findUniqueOrThrow({ where: { id: finding.id } });
        expect(finalRow.dltTxId).toMatch(/^mock-tx-/);
        expect(spy).toHaveBeenCalledTimes(2);
    }, 20_000);

    it('reports false — nothing to retry — for a finding that never anchored at all', async () => {
        const finding = await testDb.grcFinding.create({
            data: {
                id: randomUUID(), orgId: org.orgId, title: 'Nothing pending', severity: 'LOW',
                source: 'Internal review', status: 'OPEN', anchorState: 'NOT_REQUIRED',
            },
        });
        expect(await retryGrcAnchorJob({ model: 'finding', id: finding.id })).toBe(false);
    });

    it('does not touch an unrelated org\'s finding sharing no target match', async () => {
        const other = await createOrgFixture();
        orgIds.push(other.orgId);
        const otherFinding = await testDb.grcFinding.create({
            data: {
                id: randomUUID(), orgId: other.orgId, title: 'Unrelated', severity: 'LOW',
                source: 'x', status: 'OPEN', anchorState: 'NOT_REQUIRED',
            },
        });
        expect(await retryGrcAnchorJob({ model: 'finding', id: otherFinding.id })).toBe(false);
    });
});
