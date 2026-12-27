import prisma from '../lib/prisma.js';
import { TaskService } from '../services/task.service.js';
import { GRC_LEDGER_EVENTS } from './constants.js';
import { GrcAttestationService, hashCanonical } from './grc-attestation.service.js';
import { GrcEvidenceService } from './grc-evidence.service.js';
import { getInternalAuditorId } from './risk-flag.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const OPEN_TASK_STATUSES = ['PENDING', 'IN_PROGRESS', 'REVIEW', 'PENDING_REVIEW', 'ON_HOLD'] as const;

export interface GrcRecordControlTestParams {
    orgId:        string;
    controlId:    string;
    testType:     'DESIGN' | 'OPERATING';
    result:       'EFFECTIVE' | 'INEFFECTIVE';
    periodStart:  Date;
    periodEnd:    Date;
    testerId:     string;
    rationale:    string;
    samplingNote?: string;
}

export class GrcTesterConflictError extends Error {}

export class GrcControlTestService {
    constructor(
        private readonly attestation = new GrcAttestationService(),
        private readonly evidenceService = new GrcEvidenceService(),
    ) {}

    async record(params: GrcRecordControlTestParams) {
        const control = await prisma.grcControl.findFirst({
            where:  { id: params.controlId, orgId: params.orgId },
            select: { id: true, ownerId: true },
        });
        if (!control) return null;
        // Assurance independence: whoever tests a control must not own it.
        if (control.ownerId && control.ownerId === params.testerId) {
            throw new GrcTesterConflictError('The control owner cannot test their own control');
        }
        if (params.periodEnd.getTime() < params.periodStart.getTime()) {
            throw new RangeError('periodEnd must not precede periodStart');
        }

        const payloadHash = hashCanonical({
            controlId:   control.id,
            testType:    params.testType,
            result:      params.result,
            periodStart: params.periodStart.toISOString(),
            periodEnd:   params.periodEnd.toISOString(),
        });

        const test = await prisma.grcControlTest.create({
            data: {
                orgId:        params.orgId,
                controlId:    control.id,
                testType:     params.testType,
                result:       params.result,
                periodStart:  params.periodStart,
                periodEnd:    params.periodEnd,
                testerId:     params.testerId,
                samplingNote: params.samplingNote ?? null,
                rationale:    params.rationale,
                payloadHash,
            },
        });

        const attestResult = await this.attestation.attest({
            orgId:         params.orgId,
            eventType:     GRC_LEDGER_EVENTS.CONTROL_TESTED,
            subject:       { entity: 'control', id: control.id },
            previousState: params.testType,
            newState:      params.result,
            maker:         params.testerId,
            actor:         'HUMAN_PROXY',
            riskLevel:     params.result === 'INEFFECTIVE' ? 'HIGH' : 'LOW',
            payloadHash,
        });
        const withAnchor = attestResult?.mode === 'direct' && attestResult.dltTxId
            ? await prisma.grcControlTest.update({ where: { id: test.id }, data: { dltTxId: attestResult.dltTxId } })
            : test;

        await this.evidenceService.recomputeControlStatus(params.orgId, control.id);
        return withAnchor;
    }

    async list(orgId: string, controlId: string) {
        return prisma.grcControlTest.findMany({
            where:   { orgId, controlId },
            orderBy: { createdAt: 'desc' },
        });
    }

    /**
     * Attestation campaigns (R4): controls with a review interval get a
     * periodic owner-attestation Mission — "confirm the control still operates
     * as described, flag what changed". Deduped per cycle via GrcDispatch.
     */
    async runAttestationSweep(now = new Date()): Promise<number> {
        const orgs = await prisma.organization.findMany({
            where:  { settings: { path: ['risk', 'enabled'], equals: true } },
            select: { id: true },
        });

        let dispatched = 0;
        for (const org of orgs) {
            const controls = await prisma.grcControl.findMany({
                where:  { orgId: org.id, reviewIntervalDays: { not: null }, ownerId: { not: null } },
                select: { id: true, name: true, ownerId: true, reviewIntervalDays: true },
            });
            for (const control of controls) {
                const last = await prisma.grcDispatch.findFirst({
                    where:   { orgId: org.id, subjectType: 'CONTROL_ATTESTATION', subjectId: control.id },
                    orderBy: { createdAt: 'desc' },
                    select:  { createdAt: true, taskId: true },
                });
                if (last) {
                    const cycleMs = control.reviewIntervalDays! * DAY_MS;
                    if (now.getTime() - last.createdAt.getTime() < cycleMs) continue;
                    const open = await prisma.task.count({
                        where: {
                            id:     last.taskId,
                            status: { in: [...OPEN_TASK_STATUSES] },
                        },
                    });
                    if (open > 0) continue;
                }

                const task = await TaskService.createRequest(org.id, control.ownerId!, {
                    title:       `Attest control — ${control.name}`,
                    description: `Periodic attestation for "${control.name}": confirm the control still operates as described, refresh evidence where stale, and flag anything that changed since the last cycle.`,
                    type:        'ADHOC',
                    priority:    'MEDIUM',
                    assignedTo:  control.ownerId,
                });
                if (!('id' in task)) continue;
                await prisma.grcDispatch.create({
                    data: {
                        orgId:       org.id,
                        taskId:      task.id,
                        subjectType: 'CONTROL_ATTESTATION',
                        subjectId:   control.id,
                    },
                });
                dispatched += 1;
            }
        }
        return dispatched;
    }

    /**
     * Independent-audit sweep (P4 — "a formal internal-audit persona with its
     * own assurance universe"): controls with auditIntervalDays set are the
     * universe. Due date is measured from the last OPERATING test on record
     * (any tester), not from the last dispatch — so a control that was tested
     * ad-hoc by a Reviewer resets the independent-audit clock too, same as a
     * real audit plan would credit an interim test. Dispatches to the Hub's
     * named internal auditor (settings.risk.internalAuditorId); a Hub that
     * hasn't named one gets zero dispatches, never a wrong assignee.
     */
    async runIndependentAuditSweep(now = new Date()): Promise<number> {
        const orgs = await prisma.organization.findMany({
            where:  { settings: { path: ['risk', 'enabled'], equals: true } },
            select: { id: true },
        });

        let dispatched = 0;
        for (const org of orgs) {
            const auditorId = await getInternalAuditorId(org.id);
            if (!auditorId) continue;

            const controls = await prisma.grcControl.findMany({
                where:  { orgId: org.id, auditIntervalDays: { not: null } },
                select: {
                    id: true, name: true, auditIntervalDays: true,
                    tests: { where: { testType: 'OPERATING' }, orderBy: { createdAt: 'desc' }, take: 1, select: { createdAt: true } },
                },
            });

            for (const control of controls) {
                const lastTestedAt = control.tests[0]?.createdAt ?? null;
                const cycleMs = control.auditIntervalDays! * DAY_MS;
                if (lastTestedAt && now.getTime() - lastTestedAt.getTime() < cycleMs) continue;

                const openDispatch = await prisma.grcDispatch.findFirst({
                    where:   { orgId: org.id, subjectType: 'INDEPENDENT_AUDIT', subjectId: control.id },
                    orderBy: { createdAt: 'desc' },
                    select:  { taskId: true },
                });
                if (openDispatch) {
                    const open = await prisma.task.count({
                        where: { id: openDispatch.taskId, status: { in: [...OPEN_TASK_STATUSES] } },
                    });
                    if (open > 0) continue;
                    // A dispatch exists but its Mission closed without a test
                    // landing (e.g. rejected) — only re-dispatch once the cycle
                    // has elapsed again, checked above via lastTestedAt; if
                    // there was never a test, fall through and re-dispatch now.
                }

                const task = await TaskService.createRequest(org.id, auditorId, {
                    title:       `Independent audit test — ${control.name}`,
                    description: `Control "${control.name}" is due for independent testing under the internal-audit plan. Record a test of design and/or operating effectiveness; the tester must not be the control owner.`,
                    type:        'ADHOC',
                    priority:    'MEDIUM',
                    assignedTo:  auditorId,
                });
                if (!('id' in task)) continue;
                await prisma.grcDispatch.create({
                    data: { orgId: org.id, taskId: task.id, subjectType: 'INDEPENDENT_AUDIT', subjectId: control.id },
                });
                dispatched += 1;
            }
        }
        return dispatched;
    }
}
