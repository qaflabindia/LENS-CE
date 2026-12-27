import prisma from '../lib/prisma.js';
import { NotificationService } from '../services/notification.service.js';
import { TaskService } from '../services/task.service.js';
import { GRC_LEDGER_EVENTS } from './constants.js';
import { remediationDueDate } from './grc-assurance.js';
import { GrcAttestationService, hashCanonical } from './grc-attestation.service.js';
import { evaluateFindingClosure, type ClosureVerdict } from './grc-closure.js';
import { GrcEvidenceService } from './grc-evidence.service.js';

export interface GrcCreateFindingParams {
    orgId:       string;
    title:       string;
    severity:    'LOW' | 'MEDIUM' | 'HIGH';
    source:      string;
    verifierId:  string;
    controlId?:  string;
    description?: string;
    rootCause?:  string;
}

export interface GrcDispatchRemediationParams {
    orgId:       string;
    findingId:   string;
    title:       string;
    assigneeId:  string;
    createdById: string;
    description?: string;
    dueDate?:    Date;
}

export class GrcVerifierConflictError extends Error {}

export class GrcFindingService {
    constructor(
        private readonly attestation = new GrcAttestationService(),
        private readonly evidenceService = new GrcEvidenceService(),
    ) {}

    async create(params: GrcCreateFindingParams) {
        if (params.controlId) {
            const control = await prisma.grcControl.findFirst({
                where:  { id: params.controlId, orgId: params.orgId },
                select: { id: true },
            });
            if (!control) return null;
        }
        const finding = await prisma.grcFinding.create({
            data: {
                orgId:       params.orgId,
                controlId:   params.controlId ?? null,
                title:       params.title,
                description: params.description ?? null,
                rootCause:   params.rootCause ?? null,
                severity:    params.severity,
                source:      params.source,
                verifierId:  params.verifierId,
            },
        });
        if (params.controlId) {
            await this.evidenceService.recomputeControlStatus(params.orgId, params.controlId);
        }
        return finding;
    }

    async list(orgId: string, status?: 'OPEN' | 'REMEDIATION' | 'VERIFICATION' | 'CLOSED') {
        return prisma.grcFinding.findMany({
            where:   { orgId, ...(status ? { status } : {}) },
            include: { control: { select: { id: true, name: true, status: true } } },
            orderBy: { createdAt: 'desc' },
        });
    }

    async get(orgId: string, findingId: string) {
        const finding = await prisma.grcFinding.findFirst({
            where:   { id: findingId, orgId },
            include: { control: { select: { id: true, name: true, status: true } } },
        });
        if (!finding) return null;
        const tasks = await this.remediationTasks(orgId, findingId);
        return {
            ...finding,
            remediationTasks: tasks,
            closureReady:     tasks.length > 0 && tasks.every((t) => t.status === 'COMPLETED'),
        };
    }

    async dispatchRemediation(params: GrcDispatchRemediationParams) {
        const finding = await prisma.grcFinding.findFirst({
            where:  { id: params.findingId, orgId: params.orgId, status: { not: 'CLOSED' } },
            select: { id: true, title: true, verifierId: true, severity: true },
        });
        if (!finding) return null;
        if (params.assigneeId === finding.verifierId) {
            throw new GrcVerifierConflictError('The verifier cannot be assigned remediation work on this finding');
        }

        // Explicit due date wins; otherwise the severity-graded SLA applies.
        const dueDate = params.dueDate ?? remediationDueDate(finding.severity, new Date());
        const task = await TaskService.createRequest(params.orgId, params.createdById, {
            title:       params.title,
            description: params.description
                ?? `Remediation for finding "${finding.title}". The finding closes once every remediation task is completed and the verifier signs off.`,
            type:        'ADHOC',
            priority:    finding.severity === 'HIGH' ? 'HIGH' : 'MEDIUM',
            assignedTo:  params.assigneeId,
            dueDate:     dueDate.toISOString(),
        });
        if (!('id' in task)) {
            throw new Error('Remediation dispatch must create a one-off task, not a schedule');
        }
        // The verifier reviews every remediation task, so sign-off rides the
        // existing Audit Queue maker-checker instead of a module-private flow.
        await prisma.task.update({
            where: { id: task.id },
            data:  { reviewerId: finding.verifierId },
        });
        await prisma.grcDispatch.create({
            data: {
                orgId:       params.orgId,
                taskId:      task.id,
                subjectType: 'REMEDIATION',
                subjectId:   finding.id,
            },
        });
        await prisma.grcFinding.update({
            where: { id: finding.id },
            data:  { status: 'REMEDIATION' },
        });
        return task;
    }

    async close(orgId: string, findingId: string, callerId: string): Promise<
        | { ok: true; finding: { id: string; status: string; anchorState: string } }
        | { ok: false; reason: string }
    > {
        const finding = await prisma.grcFinding.findFirst({
            where:  { id: findingId, orgId },
            select: { id: true, status: true, severity: true, verifierId: true, controlId: true },
        });
        if (!finding) return { ok: false, reason: 'Finding not found' };

        const tasks = await this.remediationTasks(orgId, findingId);
        const verdict: ClosureVerdict = evaluateFindingClosure({
            callerId,
            verifierId:    finding.verifierId,
            findingStatus: finding.status,
            tasks,
        });
        if (!verdict.ok) return verdict;

        const closedAt = new Date();
        const updated = await prisma.grcFinding.update({
            where: { id: finding.id },
            data:  { status: 'CLOSED', closedAt },
        });

        const makers = [...new Set(tasks.flatMap((t) => (t.assignedTo ? [t.assignedTo] : [])))];
        await this.attestation.attest({
            orgId,
            eventType:     GRC_LEDGER_EVENTS.FINDING_CLOSED,
            subject:       { entity: 'finding', id: finding.id },
            previousState: finding.status,
            newState:      'CLOSED',
            maker:         makers.length > 0 ? makers.join(',') : 'unremediated',
            checker:       callerId,
            actor:         'HUMAN_PROXY',
            riskLevel:     finding.severity,
            payloadHash:   hashCanonical({
                findingId: finding.id,
                taskIds:   tasks.map((t) => t.id).sort(),
                closedAt:  closedAt.toISOString(),
            }),
            anchorTarget:  { model: 'finding', id: finding.id },
        });

        if (finding.controlId) {
            await this.evidenceService.recomputeControlStatus(orgId, finding.controlId);
        }
        return { ok: true, finding: updated };
    }

    /**
     * session:ended seam: when a remediation-dispatched task's run ends, check
     * whether the finding is ready for verification; the REMEDIATION →
     * VERIFICATION transition dedupes the verifier notification.
     */
    async handleTaskSessionEnded(taskId: string): Promise<void> {
        const dispatch = await prisma.grcDispatch.findFirst({
            where:  { taskId, subjectType: 'REMEDIATION' },
            select: { orgId: true, subjectId: true },
        });
        if (!dispatch) return;

        const finding = await prisma.grcFinding.findFirst({
            where:  { id: dispatch.subjectId, orgId: dispatch.orgId, status: 'REMEDIATION' },
            select: { id: true, title: true, verifierId: true },
        });
        if (!finding?.verifierId) return;

        const tasks = await this.remediationTasks(dispatch.orgId, finding.id);
        if (tasks.length === 0 || tasks.some((t) => t.status !== 'COMPLETED')) return;

        await prisma.grcFinding.update({
            where: { id: finding.id },
            data:  { status: 'VERIFICATION' },
        });
        await NotificationService.notify(
            finding.verifierId,
            dispatch.orgId,
            taskId,
            'REVIEW_REQUESTED',
            `[GRC_FINDING_READY] All remediation tasks for finding "${finding.title}" are complete — verify and close it.`,
        );
    }

    private async remediationTasks(orgId: string, findingId: string) {
        const dispatches = await prisma.grcDispatch.findMany({
            where:  { orgId, subjectType: 'REMEDIATION', subjectId: findingId },
            select: { taskId: true },
        });
        if (dispatches.length === 0) return [];
        return prisma.task.findMany({
            where:  { id: { in: dispatches.map((d) => d.taskId) } },
            select: { id: true, title: true, status: true, assignedTo: true, dueDate: true },
        });
    }
}
