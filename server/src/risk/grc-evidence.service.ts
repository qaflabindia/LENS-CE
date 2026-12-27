import prisma from '../lib/prisma.js';
import { TaskService } from '../services/task.service.js';
import { GRC_LEDGER_EVENTS } from './constants.js';
import { GrcAttestationService, hashCanonical } from './grc-attestation.service.js';
import {
    computeControlStatus,
    deriveFreshness,
    evidenceExpiresAt,
    planRefreshDispatch,
    type GrcFreshness,
} from './grc-freshness.js';
import { recomputeRisksForControl } from './grc-risk-recompute.js';

export interface GrcAttachEvidenceParams {
    orgId:               string;
    controlId:           string;
    name:                string;
    source:              'MANUAL' | 'LINK' | 'AGENT';
    refreshIntervalDays: number;
    uri?:                string;
    artifactHash?:       string;
    collectedAt?:        Date;
    ownerId?:            string;
    actorId:             string;
    actor:               'AI_AGENT' | 'HUMAN_PROXY';
    taskId?:             string;
}

export interface GrcFreshnessScanSummary {
    orgsScanned:        number;
    stateTransitions:   number;
    tasksDispatched:    number;
    controlsRecomputed: number;
}

const OPEN_TASK_STATUSES = ['PENDING', 'IN_PROGRESS', 'REVIEW', 'PENDING_REVIEW', 'ON_HOLD'] as const;

export class GrcEvidenceService {
    constructor(private readonly attestation = new GrcAttestationService()) {}

    async attach(params: GrcAttachEvidenceParams) {
        const control = await prisma.grcControl.findFirst({
            where:  { id: params.controlId, orgId: params.orgId },
            select: { id: true },
        });
        if (!control) return null;

        const now = new Date();
        const collectedAt = params.collectedAt ?? now;
        const evidence = await prisma.grcEvidence.create({
            data: {
                orgId:               params.orgId,
                controlId:           params.controlId,
                name:                params.name,
                source:              params.source,
                uri:                 params.uri ?? null,
                artifactHash:        params.artifactHash ?? null,
                collectedAt,
                refreshIntervalDays: params.refreshIntervalDays,
                state:               deriveFreshness(collectedAt, params.refreshIntervalDays, now),
                ownerId:             params.ownerId ?? null,
            },
        });

        const result = await this.attestation.attest({
            orgId:         params.orgId,
            eventType:     GRC_LEDGER_EVENTS.EVIDENCE_ATTACHED,
            subject:       { entity: 'evidence', id: evidence.id },
            previousState: 'NONE',
            newState:      evidence.state,
            maker:         params.actorId,
            actor:         params.actor,
            riskLevel:     'LOW',
            payloadHash:   params.artifactHash ?? hashCanonical({
                controlId:   params.controlId,
                name:        params.name,
                uri:         params.uri ?? null,
                collectedAt: collectedAt.toISOString(),
            }),
            taskId:        params.taskId,
        });

        const withAnchor = result?.mode === 'direct' && result.dltTxId
            ? await prisma.grcEvidence.update({ where: { id: evidence.id }, data: { dltTxId: result.dltTxId } })
            : evidence;

        await this.recomputeControlStatus(params.orgId, params.controlId);
        return withAnchor;
    }

    async list(orgId: string, state?: GrcFreshness) {
        return prisma.grcEvidence.findMany({
            where:   { orgId, ...(state ? { state } : {}) },
            include: { control: { select: { id: true, name: true, status: true } } },
            orderBy: { collectedAt: 'desc' },
        });
    }

    async recomputeControlStatus(orgId: string, controlId: string): Promise<boolean> {
        const control = await prisma.grcControl.findFirst({
            where:  { id: controlId, orgId },
            select: {
                id:       true,
                status:   true,
                evidence: { select: { state: true } },
                findings: {
                    where:  { severity: 'HIGH', status: { not: 'CLOSED' } },
                    select: { id: true },
                },
                tests: {
                    orderBy: { createdAt: 'desc' },
                    select:  { testType: true, result: true },
                },
            },
        });
        if (!control) return false;

        const next = computeControlStatus({
            evidenceStates:        control.evidence.map((e) => e.state),
            hasOpenHighFinding:    control.findings.length > 0,
            latestDesignResult:    control.tests.find((t) => t.testType === 'DESIGN')?.result ?? null,
            latestOperatingResult: control.tests.find((t) => t.testType === 'OPERATING')?.result ?? null,
        });
        if (next === control.status) return false;
        await prisma.grcControl.update({ where: { id: control.id }, data: { status: next } });
        await recomputeRisksForControl(orgId, control.id);
        return true;
    }

    /**
     * Periodic sweep: persists freshness transitions, dispatches refresh tasks
     * to evidence owners (T-30 via the EXPIRING window; reminders ride the
     * existing task rails), and recomputes affected control statuses. Only orgs
     * with the risk module enabled are touched.
     */
    async runFreshnessScan(now = new Date()): Promise<GrcFreshnessScanSummary> {
        const orgs = await prisma.organization.findMany({
            where:  { settings: { path: ['risk', 'enabled'], equals: true } },
            select: { id: true },
        });

        const summary: GrcFreshnessScanSummary = {
            orgsScanned:        orgs.length,
            stateTransitions:   0,
            tasksDispatched:    0,
            controlsRecomputed: 0,
        };

        for (const org of orgs) {
            const evidence = await prisma.grcEvidence.findMany({
                where:  { orgId: org.id },
                select: {
                    id: true, name: true, state: true, ownerId: true,
                    collectedAt: true, refreshIntervalDays: true, controlId: true,
                },
            });

            const touchedControls = new Set<string>();
            for (const e of evidence) {
                const derived = deriveFreshness(e.collectedAt, e.refreshIntervalDays, now);
                if (derived !== e.state) {
                    await prisma.grcEvidence.update({ where: { id: e.id }, data: { state: derived } });
                    summary.stateTransitions += 1;
                    touchedControls.add(e.controlId);
                }

                const decision = planRefreshDispatch({
                    state:              derived,
                    ownerId:            e.ownerId,
                    hasOpenRefreshTask: await this.hasOpenRefreshTask(org.id, e.id),
                });
                if (decision.dispatch && e.ownerId) {
                    await this.dispatchRefreshTask(org.id, e, decision.priority, now);
                    summary.tasksDispatched += 1;
                }
            }

            for (const controlId of touchedControls) {
                if (await this.recomputeControlStatus(org.id, controlId)) {
                    summary.controlsRecomputed += 1;
                }
            }
        }
        return summary;
    }

    private async hasOpenRefreshTask(orgId: string, evidenceId: string): Promise<boolean> {
        const dispatches = await prisma.grcDispatch.findMany({
            where:  { orgId, subjectType: 'EVIDENCE_REFRESH', subjectId: evidenceId },
            select: { taskId: true },
        });
        if (dispatches.length === 0) return false;
        const open = await prisma.task.count({
            where: {
                id:     { in: dispatches.map((d) => d.taskId) },
                status: { in: [...OPEN_TASK_STATUSES] },
            },
        });
        return open > 0;
    }

    private async dispatchRefreshTask(
        orgId: string,
        evidence: { id: string; name: string; ownerId: string | null; collectedAt: Date; refreshIntervalDays: number },
        priority: 'HIGH' | 'MEDIUM',
        now: Date,
    ): Promise<void> {
        const expiresAt = evidenceExpiresAt(evidence.collectedAt, evidence.refreshIntervalDays);
        const task = await TaskService.createRequest(orgId, evidence.ownerId!, {
            title:       `Refresh evidence — ${evidence.name}`,
            description: `Evidence "${evidence.name}" ${expiresAt.getTime() <= now.getTime() ? 'has expired' : `expires ${expiresAt.toDateString()}`}. Collect a current artifact and attach it to the control; the control status recomputes on attachment.`,
            type:        'ADHOC',
            priority,
            assignedTo:  evidence.ownerId,
            dueDate:     expiresAt.toISOString(),
        });
        if (!('id' in task)) return;
        await prisma.grcDispatch.create({
            data: {
                orgId,
                taskId:      task.id,
                subjectType: 'EVIDENCE_REFRESH',
                subjectId:   evidence.id,
            },
        });
    }
}
