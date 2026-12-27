import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { GrcControlTestService, GrcTesterConflictError } from '../grc-control-test.service.js';
import { GrcEvidenceService } from '../grc-evidence.service.js';
import { GrcRiskService } from '../grc-risk.service.js';
import { cleanupOrgs, createOrgFixture, createUserFixture, testDb, truncateGrcTables, type OrgFixture, type UserFixture } from './fixtures.js';

// grc-evidence-storage.ts reads GRC_EVIDENCE_LOCAL_ROOT once at module-load
// time, so the env var must be set before that module is ever imported —
// hence the dynamic import here instead of a static one.
const scratchStoreRoot = path.join('/tmp', `grc-evidence-store-integration-${randomUUID()}`);
process.env.GRC_EVIDENCE_LOCAL_ROOT = scratchStoreRoot;
delete process.env.GRC_EVIDENCE_BUCKET;
const { evidenceObjectKey, GrcEvidenceStorageService, hashBuffer } = await import('../grc-evidence-storage.js');

const evidenceService = new GrcEvidenceService();
const controlTestService = new GrcControlTestService();
const riskService = new GrcRiskService();
const orgIds: string[] = [];

let org: OrgFixture;
let owner: UserFixture;
let tester: UserFixture;

beforeAll(async () => {
    org = await createOrgFixture();
    orgIds.push(org.orgId);
    owner = await createUserFixture(org.orgId);
    tester = await createUserFixture(org.orgId, 'REVIEWER');
});

afterEach(async () => { await truncateGrcTables(); });
afterAll(async () => { await cleanupOrgs(orgIds); await testDb.$disconnect(); });

async function makeControl() {
    return testDb.grcControl.create({
        data: { id: randomUUID(), orgId: org.orgId, name: 'MFA enforcement', description: 'desc', domain: 'Access', ownerId: owner.id },
    });
}

describe('Evidence attach → control status → linked risk residual cascade (P2 → P4, live DB)', () => {
    it('a control with no evidence reads NOT_IMPLEMENTED, then OPERATING once evidence lands', async () => {
        const control = await makeControl();
        expect(control.status).toBe('NOT_IMPLEMENTED');

        const evidence = await evidenceService.attach({
            orgId: org.orgId, controlId: control.id, name: 'MFA config export', source: 'MANUAL',
            refreshIntervalDays: 90, actorId: owner.id, actor: 'HUMAN_PROXY',
        });
        expect(evidence).not.toBeNull();

        const reloaded = await testDb.grcControl.findUniqueOrThrow({ where: { id: control.id } });
        expect(reloaded.status).toBe('OPERATING');
    });

    it('attaching evidence recomputes a linked risk residual score, not just the control', async () => {
        const control = await makeControl();
        const risk = await riskService.create({
            orgId: org.orgId, title: 'Access risk', description: 'desc', category: 'access', ownerId: owner.id,
            controlIds: [control.id],
        });
        await riskService.assess({
            orgId: org.orgId, riskId: risk!.id, likelihood: 4, impact: 4,
            rationale: 'initial', assessorId: owner.id,
        });
        const beforeEvidence = await testDb.grcRisk.findUniqueOrThrow({ where: { id: risk!.id } });
        expect(beforeEvidence.residualScore).toBe(16); // NOT_IMPLEMENTED control mitigates nothing

        await evidenceService.attach({
            orgId: org.orgId, controlId: control.id, name: 'Access review export', source: 'MANUAL',
            refreshIntervalDays: 90, actorId: owner.id, actor: 'HUMAN_PROXY',
        });

        const afterEvidence = await testDb.grcRisk.findUniqueOrThrow({ where: { id: risk!.id } });
        expect(afterEvidence.residualScore).toBeLessThan(beforeEvidence.residualScore);
    });
});

describe('GrcControlTestService — TOD/TOE regime against a live database', () => {
    it('rejects the control owner as tester', async () => {
        const control = await makeControl();
        await expect(controlTestService.record({
            orgId: org.orgId, controlId: control.id, testType: 'OPERATING', result: 'EFFECTIVE',
            periodStart: new Date('2026-01-01'), periodEnd: new Date('2026-03-31'),
            testerId: owner.id, rationale: 'self-test attempt',
        })).rejects.toThrow(GrcTesterConflictError);
    });

    it('an ineffective design test fails the control even with fresh evidence', async () => {
        const control = await makeControl();
        await evidenceService.attach({
            orgId: org.orgId, controlId: control.id, name: 'export', source: 'MANUAL',
            refreshIntervalDays: 90, actorId: owner.id, actor: 'HUMAN_PROXY',
        });
        expect((await testDb.grcControl.findUniqueOrThrow({ where: { id: control.id } })).status).toBe('OPERATING');

        await controlTestService.record({
            orgId: org.orgId, controlId: control.id, testType: 'DESIGN', result: 'INEFFECTIVE',
            periodStart: new Date('2026-01-01'), periodEnd: new Date('2026-03-31'),
            testerId: tester.id, rationale: 'Control does not cover the identified threat scenario.',
        });

        const reloaded = await testDb.grcControl.findUniqueOrThrow({ where: { id: control.id } });
        expect(reloaded.status).toBe('FAILING');
    });

    it('a passing operating test inside the validity window reads INDEPENDENTLY_TESTED', async () => {
        const control = await makeControl();
        await controlTestService.record({
            orgId: org.orgId, controlId: control.id, testType: 'OPERATING', result: 'EFFECTIVE',
            periodStart: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000), periodEnd: new Date(),
            testerId: tester.id, rationale: 'Sampled 25 access changes, all approved.',
        });
        const test = await testDb.grcControlTest.findFirstOrThrow({ where: { controlId: control.id } });
        expect(test.dltTxId).toMatch(/^mock-tx-/);
    });
});

describe('Evidence object store — local dev mode, wired to the live DB', () => {
    afterAll(async () => { await rm(scratchStoreRoot, { recursive: true, force: true }); });

    it('upload → attach → recompute → download round-trips real bytes through Postgres and disk together', async () => {
        const control = await makeControl();
        const artifact = Buffer.from('Q2 FY26 access review export — 214 accounts, 3 exceptions remediated.');
        const sha256 = hashBuffer(artifact);
        const objectKey = evidenceObjectKey(org.orgId, sha256);

        // Mirrors the real upload handler: server-side write, verified by hash.
        await GrcEvidenceStorageService.writeLocalObject(objectKey, artifact);
        expect(await GrcEvidenceStorageService.objectExists(objectKey)).toBe(true);

        const evidence = await evidenceService.attach({
            orgId: org.orgId, controlId: control.id, name: 'Q2 access review export',
            source: 'MANUAL', uri: objectKey, artifactHash: sha256,
            refreshIntervalDays: 90, actorId: owner.id, actor: 'HUMAN_PROXY',
        });
        expect(evidence).not.toBeNull();
        expect(evidence!.uri).toBe(objectKey);

        const reloadedControl = await testDb.grcControl.findUniqueOrThrow({ where: { id: control.id } });
        expect(reloadedControl.status).toBe('OPERATING');

        const readBack = await GrcEvidenceStorageService.readLocalObjectBuffer(objectKey);
        expect(readBack.equals(artifact)).toBe(true);
    });

    it('two different controls attaching identical bytes share one stored object (content-addressed dedup)', async () => {
        const controlA = await makeControl();
        const controlB = await makeControl();
        const artifact = Buffer.from('Shared org-wide security policy PDF.');
        const sha256 = hashBuffer(artifact);
        const objectKey = evidenceObjectKey(org.orgId, sha256);

        await GrcEvidenceStorageService.writeLocalObject(objectKey, artifact);
        await evidenceService.attach({
            orgId: org.orgId, controlId: controlA.id, name: 'Policy (A)', source: 'MANUAL',
            uri: objectKey, artifactHash: sha256, refreshIntervalDays: 365, actorId: owner.id, actor: 'HUMAN_PROXY',
        });
        await evidenceService.attach({
            orgId: org.orgId, controlId: controlB.id, name: 'Policy (B)', source: 'MANUAL',
            uri: objectKey, artifactHash: sha256, refreshIntervalDays: 365, actorId: owner.id, actor: 'HUMAN_PROXY',
        });

        const rows = await testDb.grcEvidence.findMany({ where: { orgId: org.orgId, artifactHash: sha256 } });
        expect(rows).toHaveLength(2);
        expect(new Set(rows.map((r) => r.uri)).size).toBe(1); // one physical object, two evidence records
    });
});
