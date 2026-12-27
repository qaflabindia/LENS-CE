import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { GrcControlTestService } from '../grc-control-test.service.js';
import { GrcReportPdfService } from '../grc-report-pdf.service.js';
import { GrcReportService } from '../grc-report.service.js';
import { cleanupOrgs, createOrgFixture, createUserFixture, testDb, truncateGrcTables, type OrgFixture, type UserFixture } from './fixtures.js';

const controlTestService = new GrcControlTestService();
const orgIds: string[] = [];

let org: OrgFixture;
let owner: UserFixture;
let auditor: UserFixture;

async function setInternalAuditor(orgId: string, auditorId: string | null) {
    await testDb.organization.update({
        where: { id: orgId },
        data:  { settings: { risk: { enabled: true, internalAuditorId: auditorId } } },
    });
}

async function makeControl(overrides: { auditIntervalDays?: number | null } = {}) {
    const auditIntervalDays = 'auditIntervalDays' in overrides ? overrides.auditIntervalDays : 90;
    return testDb.grcControl.create({
        data: {
            id: randomUUID(), orgId: org.orgId, name: 'Encryption at rest', description: 'd', domain: 'Data protection',
            ownerId: owner.id, auditIntervalDays,
        },
    });
}

beforeAll(async () => {
    org = await createOrgFixture();
    orgIds.push(org.orgId);
    owner = await createUserFixture(org.orgId, 'DOER');
    auditor = await createUserFixture(org.orgId, 'REVIEWER');
});

afterEach(async () => { await truncateGrcTables(); await setInternalAuditor(org.orgId, null); });
afterAll(async () => { await cleanupOrgs(orgIds); await testDb.$disconnect(); });

describe('Independent-audit sweep (P4) against a live database', () => {
    it('dispatches nothing when no internal auditor is named', async () => {
        await makeControl();
        const dispatched = await controlTestService.runIndependentAuditSweep();
        expect(dispatched).toBe(0);
    });

    it('dispatches an independent-audit Mission for a control with no prior test, once named', async () => {
        await setInternalAuditor(org.orgId, auditor.id);
        const control = await makeControl();

        const dispatched = await controlTestService.runIndependentAuditSweep();
        expect(dispatched).toBe(1);

        const dispatch = await testDb.grcDispatch.findFirstOrThrow({
            where: { orgId: org.orgId, subjectType: 'INDEPENDENT_AUDIT', subjectId: control.id },
        });
        const task = await testDb.task.findUniqueOrThrow({ where: { id: dispatch.taskId } });
        expect(task.assignedTo).toBe(auditor.id);
    });

    it('does not re-dispatch while the Mission from the last sweep is still open', async () => {
        await setInternalAuditor(org.orgId, auditor.id);
        await makeControl();

        expect(await controlTestService.runIndependentAuditSweep()).toBe(1);
        expect(await controlTestService.runIndependentAuditSweep()).toBe(0);
    });

    it('does not dispatch when a recent operating test already covers the cycle', async () => {
        await setInternalAuditor(org.orgId, auditor.id);
        const control = await makeControl({ auditIntervalDays: 90 });

        await controlTestService.record({
            orgId: org.orgId, controlId: control.id, testType: 'OPERATING', result: 'EFFECTIVE',
            periodStart: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000), periodEnd: new Date(),
            testerId: auditor.id, rationale: 'Recent independent test already on file.',
        });

        expect(await controlTestService.runIndependentAuditSweep()).toBe(0);
    });

    it('ignores controls outside the audit universe (auditIntervalDays null)', async () => {
        await setInternalAuditor(org.orgId, auditor.id);
        await makeControl({ auditIntervalDays: null });
        expect(await controlTestService.runIndependentAuditSweep()).toBe(0);
    });
});

describe('Assurance map — provider attribution against a live database', () => {
    it('distinguishes the named internal auditor from an ad-hoc independent test and from no test at all', async () => {
        await setInternalAuditor(org.orgId, auditor.id);
        const testedByAuditor = await makeControl();
        const testedAdHoc = await makeControl();
        const untested = await makeControl();
        const adHocTester = await createUserFixture(org.orgId, 'REVIEWER');

        await controlTestService.record({
            orgId: org.orgId, controlId: testedByAuditor.id, testType: 'OPERATING', result: 'EFFECTIVE',
            periodStart: new Date(), periodEnd: new Date(), testerId: auditor.id, rationale: 'Independent audit test.',
        });
        await controlTestService.record({
            orgId: org.orgId, controlId: testedAdHoc.id, testType: 'OPERATING', result: 'INEFFECTIVE',
            periodStart: new Date(), periodEnd: new Date(), testerId: adHocTester.id, rationale: 'Ad hoc reviewer test.',
        });

        const map = await GrcReportService.assuranceMap(org.orgId);
        const byId = new Map(map.map((m) => [m.controlId, m]));

        expect(byId.get(testedByAuditor.id)?.lastTest?.provider).toBe('Internal Audit');
        expect(byId.get(testedAdHoc.id)?.lastTest?.provider).toBe('Independent (ad hoc)');
        expect(byId.get(testedAdHoc.id)?.lastTest?.result).toBe('INEFFECTIVE');
        expect(byId.get(untested.id)?.lastTest).toBeNull();
        expect(byId.get(untested.id)?.inAuditUniverse).toBe(true);
    });
});

describe('Posture pack PDF export against a live database', () => {
    it('renders a real, non-trivial PDF covering an org with actual posture data', async () => {
        await setInternalAuditor(org.orgId, auditor.id);
        const control = await makeControl();
        await controlTestService.record({
            orgId: org.orgId, controlId: control.id, testType: 'OPERATING', result: 'INEFFECTIVE',
            periodStart: new Date(), periodEnd: new Date(), testerId: auditor.id, rationale: 'Sampled 10 records, 4 failed.',
        });

        const pdf = await GrcReportPdfService.posturePackPdf(org.orgId, 'Test Hub for PDF');

        expect(Buffer.isBuffer(pdf)).toBe(true);
        expect(pdf.subarray(0, 4).toString('ascii')).toBe('%PDF');
        expect(pdf.length).toBeGreaterThan(1000); // more than a blank-page stub
    });

    it('renders without throwing for an org with zero posture data', async () => {
        const emptyOrg = await createOrgFixture();
        orgIds.push(emptyOrg.orgId);
        const pdf = await GrcReportPdfService.posturePackPdf(emptyOrg.orgId, 'Empty Hub');
        expect(pdf.subarray(0, 4).toString('ascii')).toBe('%PDF');
    });
});
