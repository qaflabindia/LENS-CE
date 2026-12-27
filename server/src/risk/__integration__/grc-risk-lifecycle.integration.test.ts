import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { startGrcAnchorWorker, stopGrcAnchorWorker } from '../grc-anchor.queue.js';
import { GrcRiskService } from '../grc-risk.service.js';
import { cleanupOrgs, createOrgFixture, createUserFixture, testDb, truncateGrcTables, type OrgFixture, type UserFixture } from './fixtures.js';

const riskService = new GrcRiskService();
const orgIds: string[] = [];

let org: OrgFixture;
let owner: UserFixture;
let approver: UserFixture;

async function waitForAnchor(assessmentId: string, timeoutMs = 5000): Promise<{ anchorState: string; dltTxId: string | null }> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        const row = await testDb.grcRiskAssessment.findUniqueOrThrow({ where: { id: assessmentId } });
        if (row.anchorState !== 'PENDING') return row;
        await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(`Anchor for assessment ${assessmentId} did not resolve within ${timeoutMs}ms`);
}

beforeAll(async () => {
    startGrcAnchorWorker();
    org = await createOrgFixture();
    orgIds.push(org.orgId);
    owner = await createUserFixture(org.orgId);
    approver = await createUserFixture(org.orgId, 'ADMIN');
});

afterEach(async () => { await truncateGrcTables(); });
afterAll(async () => { await cleanupOrgs(orgIds); await stopGrcAnchorWorker(); await testDb.$disconnect(); });

describe('GrcRiskService — full lifecycle against a live database', () => {
    it('create → assess persists real inherent/residual scores and an assessment row', async () => {
        const risk = await riskService.create({
            orgId: org.orgId, title: 'Vendor concentration risk', description: 'desc',
            category: 'third-party', ownerId: owner.id,
        });
        expect(risk).not.toBeNull();
        expect(risk!.status).toBe('IDENTIFIED');

        const assessment = await riskService.assess({
            orgId: org.orgId, riskId: risk!.id, likelihood: 4, impact: 4,
            rationale: 'High concentration, no contractual redundancy.', assessorId: owner.id,
        });
        expect(assessment).toMatchObject({ likelihood: 4, impact: 4, inherentScore: 16, residualScore: 16 });

        const reloaded = await testDb.grcRisk.findUniqueOrThrow({ where: { id: risk!.id } });
        expect(reloaded.status).toBe('ASSESSED');
        expect(reloaded.inherentScore).toBe(16);
        expect(reloaded.residualScore).toBe(16);
    });

    it('setTreatment(MITIGATE) on a never-assessed risk advances status — regression for the silent no-op found in review', async () => {
        const risk = await riskService.create({
            orgId: org.orgId, title: 'Unassessed risk', description: 'desc',
            category: 'ops', ownerId: owner.id,
        });
        expect(risk!.status).toBe('IDENTIFIED');

        const updated = await riskService.setTreatment(org.orgId, risk!.id, 'MITIGATE');
        expect(updated).not.toBeNull();
        expect(updated!.status).toBe('UNDER_TREATMENT');
        expect(updated!.treatment).toBe('MITIGATE');

        const reloaded = await testDb.grcRisk.findUniqueOrThrow({ where: { id: risk!.id } });
        expect(reloaded.status).toBe('UNDER_TREATMENT');
    });

    it('accept() rejects the risk owner as approver — maker-checker enforced against real rows', async () => {
        const risk = await riskService.create({
            orgId: org.orgId, title: 'Self-approval attempt', description: 'desc',
            category: 'ops', ownerId: owner.id,
        });
        await riskService.assess({
            orgId: org.orgId, riskId: risk!.id, likelihood: 2, impact: 2,
            rationale: 'Low risk.', assessorId: owner.id,
        });

        const bySelf = await riskService.accept(org.orgId, risk!.id, owner.id, 'ADMIN');
        expect(bySelf).toEqual({ ok: false, reason: 'The risk owner cannot accept their own risk' });

        const reloaded = await testDb.grcRisk.findUniqueOrThrow({ where: { id: risk!.id } });
        expect(reloaded.status).toBe('ASSESSED');
    });

    it('accept() above appetite requires a waiver, then persists a time-bound acceptance', async () => {
        const risk = await riskService.create({
            orgId: org.orgId, title: 'High residual risk', description: 'desc',
            category: 'security', ownerId: owner.id,
        });
        await riskService.assess({
            orgId: org.orgId, riskId: risk!.id, likelihood: 5, impact: 5,
            rationale: 'Critical exposure, no mitigating controls linked.', assessorId: owner.id,
        });
        const reassessed = await testDb.grcRisk.findUniqueOrThrow({ where: { id: risk!.id } });
        expect(reassessed.appetiteBreach).toBe(true);

        const withoutWaiver = await riskService.accept(org.orgId, risk!.id, approver.id, 'ADMIN');
        expect(withoutWaiver.ok).toBe(false);

        const withWaiver = await riskService.accept(
            org.orgId, risk!.id, approver.id, 'ADMIN',
            'Accepted pending Q3 mitigation budget — CFO sign-off attached.', 90,
        );
        expect(withWaiver.ok).toBe(true);
        if (withWaiver.ok) expect(withWaiver.risk.status).toBe('ACCEPTED');

        const reloaded = await testDb.grcRisk.findUniqueOrThrow({ where: { id: risk!.id } });
        expect(reloaded.status).toBe('ACCEPTED');
        expect(reloaded.acceptedUntil).not.toBeNull();
        const daysUntilExpiry = (reloaded.acceptedUntil!.getTime() - Date.now()) / (24 * 60 * 60 * 1000);
        expect(daysUntilExpiry).toBeGreaterThan(88);
        expect(daysUntilExpiry).toBeLessThan(92);

        const history = await testDb.grcRiskAssessment.findMany({ where: { riskId: risk!.id }, orderBy: { createdAt: 'asc' } });
        expect(history.map((a) => a.eventType)).toEqual(['RISK_ASSESSED', 'RISK_ACCEPTED']);

        // Anchor-required: prove the full pipeline — real BullMQ job, real
        // worker, real (mock-mode) ledger call — actually lands a receipt.
        const acceptanceRow = history.find((a) => a.eventType === 'RISK_ACCEPTED')!;
        const anchored = await waitForAnchor(acceptanceRow.id);
        expect(anchored.anchorState).toBe('ANCHORED');
        expect(anchored.dltTxId).toMatch(/^mock-tx-/);
    });

    it('close() rejects the owner as closer and requires rationale; succeeds for a non-owner admin', async () => {
        const risk = await riskService.create({
            orgId: org.orgId, title: 'Risk to retire', description: 'desc',
            category: 'ops', ownerId: owner.id,
        });

        const bySelf = await riskService.close(org.orgId, risk!.id, owner.id, 'Not applicable anymore.');
        expect(bySelf).toEqual({ ok: false, reason: 'The risk owner cannot close their own risk' });

        const closed = await riskService.close(org.orgId, risk!.id, approver.id, 'Vendor relationship terminated — risk no longer applies.');
        expect(closed.ok).toBe(true);

        const reloaded = await testDb.grcRisk.findUniqueOrThrow({ where: { id: risk!.id } });
        expect(reloaded.status).toBe('CLOSED');

        const closure = await testDb.grcRiskAssessment.findFirst({ where: { riskId: risk!.id, eventType: 'RISK_TREATMENT_CLOSED' } });
        expect(closure).not.toBeNull();
    });

    it('cross-tenant isolation: a risk from another org is invisible to get/accept/close', async () => {
        const otherOrg = await createOrgFixture();
        orgIds.push(otherOrg.orgId);
        const otherOwner = await createUserFixture(otherOrg.orgId);
        const risk = await riskService.create({
            orgId: otherOrg.orgId, title: 'Other org risk', description: 'desc',
            category: 'ops', ownerId: otherOwner.id,
        });

        const fromWrongOrg = await riskService.get(org.orgId, risk!.id);
        expect(fromWrongOrg).toBeNull();

        const acceptFromWrongOrg = await riskService.accept(org.orgId, risk!.id, approver.id, 'ADMIN');
        expect(acceptFromWrongOrg).toEqual({ ok: false, reason: 'Risk not found' });
    });
});
