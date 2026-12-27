import type { GrcAuditRequestMessage } from '@prisma/client';
import prisma from '../lib/prisma.js';
import { AgenticLedgerService } from '../ledger/agentic-ledger.service.js';
import { TaskService } from '../services/task.service.js';
import { grcSubjectKey } from './constants.js';
import { evaluateAuditorAccess, projectRequestState, type GrcRequestState } from './grc-engagement-access.js';

export interface GrcCreateEngagementParams {
    orgId:            string;
    name:             string;
    firm:             string;
    periodStart:      Date;
    periodEnd:        Date;
    auditorUserId?:   string;
    accessExpiresAt?: Date;
}

export interface GrcCreateAuditRequestParams {
    orgId:        string;
    engagementId: string;
    title:        string;
    assigneeId:   string;
    createdById:  string;
    ref?:         string;
    description?: string;
    dueAt?:       Date;
}

interface RequestWithState {
    id:              string;
    ref:             string | null;
    title:           string;
    description:     string | null;
    taskId:          string | null;
    lastAuditorNote: string | null;
    state:           GrcRequestState;
    assigneeId:      string | null;
    dueAt:           Date | null;
}

export class GrcEngagementService {
    async create(params: GrcCreateEngagementParams) {
        if (params.auditorUserId) {
            const auditor = await prisma.user.findFirst({
                where:  { id: params.auditorUserId, orgId: params.orgId },
                select: { id: true },
            });
            if (!auditor) return null;
        }
        return prisma.grcEngagement.create({
            data: {
                orgId:           params.orgId,
                name:            params.name,
                firm:            params.firm,
                periodStart:     params.periodStart,
                periodEnd:       params.periodEnd,
                auditorUserId:   params.auditorUserId ?? null,
                accessExpiresAt: params.accessExpiresAt ?? params.periodEnd,
            },
        });
    }

    async list(orgId: string) {
        return prisma.grcEngagement.findMany({
            where:   { orgId },
            include: { _count: { select: { requests: true } } },
            orderBy: { periodStart: 'desc' },
        });
    }

    async get(orgId: string, engagementId: string) {
        const engagement = await prisma.grcEngagement.findFirst({
            where:   { id: engagementId, orgId },
            include: { requests: { orderBy: { createdAt: 'asc' } } },
        });
        if (!engagement) return null;
        const requests = await this.withProjectedStates(engagement.requests);
        return { ...engagement, requests };
    }

    async createRequest(params: GrcCreateAuditRequestParams) {
        const engagement = await prisma.grcEngagement.findFirst({
            where:  { id: params.engagementId, orgId: params.orgId, phase: { not: 'CLOSED' } },
            select: { id: true, name: true, auditorUserId: true },
        });
        if (!engagement) return null;

        const request = await prisma.grcAuditRequest.create({
            data: {
                orgId:        params.orgId,
                engagementId: engagement.id,
                ref:          params.ref ?? null,
                title:        params.title,
                description:  params.description ?? null,
            },
        });

        const task = await TaskService.createRequest(params.orgId, params.createdById, {
            title:       `Fulfil audit request — ${params.title}`,
            description: params.description
                ?? `Evidence request "${params.title}" for engagement ${engagement.name}. Attach evidence from the repository and submit for auditor review.`,
            type:        'ADHOC',
            priority:    'HIGH',
            assignedTo:  params.assigneeId,
            ...(params.dueAt ? { dueDate: params.dueAt.toISOString() } : {}),
        });
        if (!('id' in task)) {
            throw new Error('Audit request dispatch must create a one-off task, not a schedule');
        }
        // The bound auditor reviews the fulfilment task, so accept/changes ride
        // the task lifecycle and the request state stays a pure projection.
        await prisma.task.update({
            where: { id: task.id },
            data:  { reviewerId: engagement.auditorUserId },
        });
        await prisma.grcDispatch.create({
            data: {
                orgId:       params.orgId,
                taskId:      task.id,
                subjectType: 'PBC_REQUEST',
                subjectId:   request.id,
            },
        });
        return prisma.grcAuditRequest.update({
            where: { id: request.id },
            data:  { taskId: task.id },
        });
    }

    async submitRequest(orgId: string, requestId: string, callerId: string, evidenceIds: string[]) {
        const request = await prisma.grcAuditRequest.findFirst({
            where:  { id: requestId, orgId },
            select: { id: true, taskId: true },
        });
        if (!request?.taskId) return { ok: false as const, reason: 'Request not found or not yet dispatched' };

        const task = await prisma.task.findUnique({
            where:  { id: request.taskId },
            select: { id: true, assignedTo: true, status: true },
        });
        if (!task) return { ok: false as const, reason: 'Fulfilment task is missing' };
        if (task.assignedTo !== callerId) {
            return { ok: false as const, reason: 'Only the request assignee can submit it' };
        }

        const uniqueIds = [...new Set(evidenceIds)];
        if (uniqueIds.length === 0) {
            return { ok: false as const, reason: 'Attach at least one evidence item before submitting' };
        }
        const owned = await prisma.grcEvidence.count({ where: { id: { in: uniqueIds }, orgId } });
        if (owned !== uniqueIds.length) {
            return { ok: false as const, reason: 'One or more evidence items do not exist in this organization' };
        }

        await prisma.$transaction([
            ...uniqueIds.map((evidenceId) =>
                prisma.grcAuditRequestEvidence.upsert({
                    where:  { requestId_evidenceId: { requestId: request.id, evidenceId } },
                    create: { orgId, requestId: request.id, evidenceId },
                    update: {},
                }),
            ),
            prisma.task.update({
                where: { id: task.id },
                data:  { status: 'PENDING_REVIEW', queueState: 'IN_REVIEW' },
            }),
        ]);
        return { ok: true as const };
    }

    /** Discovery surface: which engagements is this Receiver bound to at all. */
    async auditorListEngagements(callerId: string) {
        return prisma.grcEngagement.findMany({
            where:   { auditorUserId: callerId },
            select:  { id: true, name: true, firm: true, periodStart: true, periodEnd: true, phase: true, accessExpiresAt: true },
            orderBy: { periodStart: 'desc' },
        });
    }

    async auditorGetEngagement(engagementId: string, callerId: string) {
        const engagement = await prisma.grcEngagement.findFirst({ where: { id: engagementId } });
        if (!engagement) return { ok: false as const, reason: 'Engagement not found' };
        const access = evaluateAuditorAccess({
            callerId,
            auditorUserId:   engagement.auditorUserId,
            phase:           engagement.phase,
            accessExpiresAt: engagement.accessExpiresAt,
            now:             new Date(),
        });
        if (!access.ok) return access;
        const requests = await prisma.grcAuditRequest.findMany({
            where:   { engagementId: engagement.id },
            orderBy: { createdAt: 'asc' },
        });
        return {
            ok: true as const,
            engagement: {
                id:          engagement.id,
                name:        engagement.name,
                firm:        engagement.firm,
                periodStart: engagement.periodStart,
                periodEnd:   engagement.periodEnd,
                phase:       engagement.phase,
                requests:    await this.withProjectedStates(requests),
            },
        };
    }

    /**
     * The auditor's tamper-evidence view: submitted artifacts with their hash
     * and Fabric anchor so acceptance happens against a verifiable register.
     */
    async auditorGetRequestEvidence(requestId: string, callerId: string) {
        const request = await prisma.grcAuditRequest.findFirst({
            where:   { id: requestId },
            include: { engagement: true },
        });
        if (!request) return { ok: false as const, reason: 'Request not found' };
        const access = this.accessFor(request.engagement, callerId);
        if (!access.ok) return access;

        const links = await prisma.grcAuditRequestEvidence.findMany({
            where:   { requestId: request.id },
            include: {
                evidence: {
                    select: {
                        id: true, name: true, source: true, uri: true, collectedAt: true,
                        state: true, artifactHash: true, dltTxId: true,
                        control: { select: { id: true, name: true } },
                    },
                },
            },
        });
        return { ok: true as const, evidence: links.map((l) => l.evidence) };
    }

    /**
     * Independent verification (G7): the examiner can pull the full Fabric
     * receipt chain for any evidence submitted to one of their requests —
     * acceptance never has to take the platform's word for the anchor.
     */
    async auditorGetEvidenceReceipts(evidenceId: string, callerId: string) {
        const links = await prisma.grcAuditRequestEvidence.findMany({
            where:   { evidenceId },
            include: { request: { include: { engagement: true } } },
        });
        const admitted = links.some((l) => this.accessFor(l.request.engagement, callerId).ok);
        if (!admitted) {
            return { ok: false as const, reason: 'Evidence is not part of an engagement you are bound to' };
        }
        const receipts = await AgenticLedgerService.getTaskHistory(grcSubjectKey('evidence', evidenceId));
        return { ok: true as const, receipts };
    }

    /** Same binding check as the receipts pull, resolving the stored artifact instead. */
    async auditorGetEvidenceObject(evidenceId: string, callerId: string) {
        const links = await prisma.grcAuditRequestEvidence.findMany({
            where:   { evidenceId },
            include: { request: { include: { engagement: true } }, evidence: { select: { uri: true, source: true } } },
        });
        const admitted = links.some((l) => this.accessFor(l.request.engagement, callerId).ok);
        if (!admitted) {
            return { ok: false as const, reason: 'Evidence is not part of an engagement you are bound to' };
        }
        const evidence = links[0]?.evidence;
        if (!evidence?.uri || evidence.source === 'LINK') {
            return { ok: false as const, reason: 'No stored artifact for this evidence item' };
        }
        return { ok: true as const, objectKey: evidence.uri };
    }

    async auditorRespond(
        requestId: string,
        callerId: string,
        action: 'accept' | 'request-changes',
        note?: string,
    ) {
        const request = await prisma.grcAuditRequest.findFirst({
            where:   { id: requestId },
            include: { engagement: true },
        });
        if (!request?.taskId) return { ok: false as const, reason: 'Request not found or not yet dispatched' };
        const access = this.accessFor(request.engagement, callerId);
        if (!access.ok) return access;

        const task = await prisma.task.findUnique({
            where:  { id: request.taskId },
            select: { id: true, status: true, queueState: true },
        });
        if (projectRequestState(task) !== 'SUBMITTED') {
            return { ok: false as const, reason: 'Only a submitted request can be accepted or returned' };
        }

        if (action === 'accept') {
            await prisma.task.update({
                where: { id: request.taskId },
                data:  { status: 'COMPLETED', queueState: 'COMPLETED', completedAt: new Date() },
            });
        } else {
            if (!note?.trim()) {
                return { ok: false as const, reason: 'A note explaining the requested changes is required' };
            }
            await prisma.$transaction([
                prisma.task.update({
                    where: { id: request.taskId },
                    data:  { status: 'IN_PROGRESS', queueState: 'REWORK' },
                }),
                prisma.grcAuditRequest.update({
                    where: { id: request.id },
                    data:  { lastAuditorNote: note.trim() },
                }),
            ]);
        }
        return { ok: true as const };
    }

    /**
     * PBC request thread (P3): a real two-way, append-only log on the request,
     * independent of lastAuditorNote (which stays exactly what it was — the
     * single most-recent "changes requested" reason, unchanged by this).
     * Posting is scoped to the people actually party to the request: the
     * fulfilment assignee or a Hub Admin on the internal side, the bound
     * auditor on the other — not the whole workforce.
     */
    async addInternalMessage(
        requestId: string,
        orgId: string,
        callerId: string,
        callerRole: string,
        body: string,
    ): Promise<{ ok: true; message: GrcAuditRequestMessage } | { ok: false; status: 404 | 403 | 400; reason: string }> {
        const request = await prisma.grcAuditRequest.findFirst({
            where:  { id: requestId, orgId },
            select: { id: true, taskId: true },
        });
        if (!request) return { ok: false, status: 404, reason: 'Request not found' };

        const isAdmin = callerRole === 'ADMIN' || callerRole === 'SOVEREIGN_ADMIN';
        if (!isAdmin) {
            const task = request.taskId
                ? await prisma.task.findUnique({ where: { id: request.taskId }, select: { assignedTo: true } })
                : null;
            if (!task || task.assignedTo !== callerId) {
                return { ok: false, status: 403, reason: 'Only the request assignee or a Hub Admin can message on this request' };
            }
        }
        if (!body.trim()) return { ok: false, status: 400, reason: 'Message body is required' };

        const message = await prisma.grcAuditRequestMessage.create({
            data: { orgId, requestId, authorId: callerId, side: 'INTERNAL', body: body.trim() },
        });
        return { ok: true, message };
    }

    async getMessagesForInternal(
        requestId: string,
        orgId: string,
        callerId: string,
        callerRole: string,
    ): Promise<{ ok: true; messages: GrcAuditRequestMessage[] } | { ok: false; status: 404 | 403; reason: string }> {
        const request = await prisma.grcAuditRequest.findFirst({
            where:  { id: requestId, orgId },
            select: { id: true, taskId: true },
        });
        if (!request) return { ok: false, status: 404, reason: 'Request not found' };

        const isAdmin = callerRole === 'ADMIN' || callerRole === 'SOVEREIGN_ADMIN';
        if (!isAdmin) {
            const task = request.taskId
                ? await prisma.task.findUnique({ where: { id: request.taskId }, select: { assignedTo: true } })
                : null;
            if (!task || task.assignedTo !== callerId) {
                return { ok: false, status: 403, reason: 'Only the request assignee or a Hub Admin can view this thread' };
            }
        }
        const messages = await prisma.grcAuditRequestMessage.findMany({ where: { requestId, orgId }, orderBy: { createdAt: 'asc' } });
        return { ok: true, messages };
    }

    async addAuditorMessage(
        requestId: string,
        callerId: string,
        body: string,
    ): Promise<{ ok: true; message: GrcAuditRequestMessage } | { ok: false; status: 404 | 403 | 400; reason: string }> {
        const request = await prisma.grcAuditRequest.findFirst({ where: { id: requestId }, include: { engagement: true } });
        if (!request) return { ok: false, status: 404, reason: 'Request not found' };
        const access = this.accessFor(request.engagement, callerId);
        if (!access.ok) return { ok: false, status: 403, reason: access.reason };
        if (!body.trim()) return { ok: false, status: 400, reason: 'Message body is required' };

        const message = await prisma.grcAuditRequestMessage.create({
            data: { orgId: request.orgId, requestId, authorId: callerId, side: 'AUDITOR', body: body.trim() },
        });
        return { ok: true, message };
    }

    async getMessagesForAuditor(
        requestId: string,
        callerId: string,
    ): Promise<{ ok: true; messages: GrcAuditRequestMessage[] } | { ok: false; status: 404 | 403; reason: string }> {
        const request = await prisma.grcAuditRequest.findFirst({ where: { id: requestId }, include: { engagement: true } });
        if (!request) return { ok: false, status: 404, reason: 'Request not found' };
        const access = this.accessFor(request.engagement, callerId);
        if (!access.ok) return { ok: false, status: 403, reason: access.reason };

        const messages = await prisma.grcAuditRequestMessage.findMany({ where: { requestId }, orderBy: { createdAt: 'asc' } });
        return { ok: true, messages };
    }

    private accessFor(
        engagement: { auditorUserId: string | null; phase: string; accessExpiresAt: Date | null },
        callerId: string,
    ) {
        return evaluateAuditorAccess({
            callerId,
            auditorUserId:   engagement.auditorUserId,
            phase:           engagement.phase,
            accessExpiresAt: engagement.accessExpiresAt,
            now:             new Date(),
        });
    }

    private async withProjectedStates(
        requests: {
            id: string; ref: string | null; title: string; description: string | null;
            taskId: string | null; lastAuditorNote: string | null;
        }[],
    ): Promise<RequestWithState[]> {
        const taskIds = requests.flatMap((r) => (r.taskId ? [r.taskId] : []));
        const tasks = taskIds.length > 0
            ? await prisma.task.findMany({
                where:  { id: { in: taskIds } },
                select: { id: true, status: true, queueState: true, assignedTo: true, dueDate: true },
            })
            : [];
        const byId = new Map(tasks.map((t) => [t.id, t]));
        return requests.map((r) => {
            const task = r.taskId ? byId.get(r.taskId) ?? null : null;
            return {
                id:              r.id,
                ref:             r.ref,
                title:           r.title,
                description:     r.description,
                taskId:          r.taskId,
                lastAuditorNote: r.lastAuditorNote,
                state:           projectRequestState(task),
                assigneeId:      task?.assignedTo ?? null,
                dueAt:           task?.dueDate ?? null,
            };
        });
    }
}
