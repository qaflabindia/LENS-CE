import prisma from '../../lib/prisma.js';
import { emitToUser } from '../../lib/socket.js';
import { AppError } from '../../lib/app-error.js';
import { randomUUID, createHash } from 'node:crypto';
import { VeramoService } from '../veramo.service.js';
import { TrustAnchorProviderRegistry } from '../../ledger/trust-anchor-provider.js';
import { StepSipocService } from '../step-sipoc.service.js';
import { TaskStatusService } from './task-status.service.js';
import { TaskCursorService } from './task-cursor.service.js';
import { TaskStepCompletionService } from './task-step-completion.service.js';
import { TaskAgentDispatchService } from './task-agent-dispatch.service.js';
import { TaskService } from '../task.service.js';
import type { AgentContext } from './task-types.js';
import {
    findUserDid,
    getLastLedgerTxId,
    recordAudit,
    notifyUser,
    notifyAgentReviewRequested,
    notifyTaskCompletion,
    resolveAgentActorLabel,
} from './task-common-helpers.js';

export class TaskAgentExecutionService {
    static async agentHold(agent: AgentContext, reason: string) {
        return TaskStatusService.updateStatus(
            agent.orgId,
            agent.role,
            agent.userId,
            'AI Agent',
            agent.taskId,
            { status: 'ON_HOLD', holdReason: reason }
        );
    }

    static async logAgentEvent(agent: AgentContext, taskId: string, eventType: string, payload?: any) {
        const task = await prisma.task.findFirst({
            where: { id: taskId, orgId: agent.orgId }
        });

        if (!task) {
            throw new AppError('Task not found', 404);
        }

        const session = await TaskAgentDispatchService.ensureAgentSession(agent, taskId);
        const event = await prisma.agentEvent.create({
            data: {
                agentSessionId: session.id,
                eventType: eventType as any,
                payload,
            }
        });

        {
            const agentEventPayload = {
                type: event.eventType,
                taskId,
                timestamp: event.timestamp,
                payload: { ...payload, actorRole: agent.role, actorId: agent.userId },
            };
            const parties = new Set([task.createdById, task.assignedTo, task.reviewerId, agent.userId].filter(Boolean) as string[]);
            for (const uid of parties) emitToUser(uid, 'AGENT_EVENT', agentEventPayload);
        }

        return event;
    }

    static async logRuntimeViolation(agent: AgentContext, taskId: string, input: {
        agentProviderConfigId?: string | null;
        category: 'NETWORK' | 'PROCESS' | 'FILESYSTEM' | 'SECRET' | 'GATEWAY' | 'PROVIDER' | 'POLICY';
        severity?: 'INFO' | 'WARN' | 'ERROR' | 'CRITICAL';
        action?: 'BLOCKED' | 'REPORTED' | 'ALLOWED';
        message: string;
        details?: any;
    }) {
        const task = await prisma.task.findFirst({
            where: { id: taskId, orgId: agent.orgId }
        });

        if (!task) {
            throw new AppError('Task not found', 404);
        }

        await TaskAgentDispatchService.ensureAgentSession(agent, taskId);
        const violation = {
            id: randomUUID(),
            orgId: agent.orgId,
            taskId,
            category: input.category,
            severity: input.severity || 'WARN',
            action: input.action || 'BLOCKED',
            message: input.message,
            details: input.details || {},
            reportedAt: new Date().toISOString(),
        };

        await this.logAgentEvent(agent, taskId, 'POLICY_VIOLATION', violation);

        await prisma.auditLog.create({
            data: {
                userId: agent.userId,
                action: 'RUNTIME_VIOLATION_REPORTED',
                entityType: 'TASK',
                entityId: taskId,
                newValue: {
                    taskId,
                    category: violation.category,
                    severity: violation.severity,
                    action: violation.action,
                    message: violation.message,
                },
            }
        });

        {
            const violationPayload = {
                type: 'runtime-violation',
                taskId,
                sessionKey: agent.sessionKey,
                violation,
                timestamp: new Date().toISOString(),
            };
            const taskParties = await prisma.task.findUnique({
                where: { id: taskId },
                select: { assignedTo: true, reviewerId: true, createdById: true },
            });
            const parties = new Set([
                taskParties?.assignedTo,
                taskParties?.reviewerId,
                taskParties?.createdById,
                agent.userId,
            ].filter(Boolean) as string[]);
            for (const uid of parties) emitToUser(uid, 'AGENT_SESSION', violationPayload);
        }

        return violation;
    }

    static async agentSubmit(agent: AgentContext, taskId: string, data: {
        actualHours: number;
        actualQty: number;
        output?: string;
        narration?: string;
        errorType?: 'SELF_CORRECTION' | 'CLIENT_REPORTED';
    }) {
        const task = await prisma.task.findFirst({
            where: { id: taskId, orgId: agent.orgId }
        });

        if (!task) {
            throw new AppError('Task not found', 404);
        }

        const resolvedNarration = data.narration?.trim() || '';
        const errorType = data.actualQty !== task.standardQty ? (data.errorType || 'SELF_CORRECTION') : null;

        const session = await TaskAgentDispatchService.ensureAgentSession(agent, taskId);

        const activeRunCheck = await TaskCursorService.resolveActiveRunStep(agent.orgId, taskId, 'DOER');
        const hasActiveStep = !!(
            activeRunCheck.run &&
            activeRunCheck.stepExecution &&
            ['ACTIVE', 'READY', 'BLOCKED', 'PENDING'].includes(activeRunCheck.stepExecution.status)
        );
        if (!hasActiveStep) {
            const lastRun = await prisma.taskRun.findFirst({
                where: { taskId, orgId: agent.orgId },
                include: {
                    stepExecutions: {
                        include: { sequenceStep: { select: { actorRole: true } } },
                    },
                },
                orderBy: { createdAt: 'desc' },
            });
            const terminalStepStatuses = new Set(['COMPLETED', 'SKIPPED']);
            const pendingReviewerStep = lastRun?.stepExecutions?.find(
                (se: any) => se.sequenceStep?.actorRole === 'REVIEWER' && !terminalStepStatuses.has(se.status),
            );
            const pendingReviewerId = pendingReviewerStep
                ? await TaskStatusService.bindReviewerStep(pendingReviewerStep, task.reviewerId)
                : null;
            const terminalStatus = pendingReviewerId ? 'PENDING_REVIEW' : 'COMPLETED';

            const updatedTaskDirect = await prisma.task.update({
                where: { id: taskId },
                data: {
                    status: terminalStatus,
                    queueState: TaskStatusService.deriveQueueState(terminalStatus, task.status),
                    actualHours: data.actualHours,
                    actualQty: data.actualQty,
                    errorType,
                    ...(pendingReviewerId ? { reviewerId: pendingReviewerId } : {}),
                    ...(terminalStatus === 'COMPLETED' ? { completedAt: new Date() } : { completedAt: null }),
                },
                include: { organization: true, assignee: true, reviewer: true },
            });
            await this.logAgentEvent(agent, taskId, 'TASK_SUBMITTED', {
                actualHours: data.actualHours,
                actualQty: data.actualQty,
                errorType,
                skippedStepAdvance: true,
                reason: 'all_steps_already_complete',
            });
            if (terminalStatus === 'PENDING_REVIEW') {
                await notifyAgentReviewRequested(task as any, updatedTaskDirect as any, agent);
            } else if (terminalStatus === 'COMPLETED') {
                await notifyTaskCompletion(agent.orgId, task as any, updatedTaskDirect as any, resolveAgentActorLabel(agent));
            } else if (updatedTaskDirect.assignedTo) {
                await notifyUser(agent.orgId, updatedTaskDirect.assignedTo, taskId, 'TASK_ASSIGNED', `Mission ${task.title} is ready for final result submission.`);
                emitToUser(updatedTaskDirect.assignedTo, 'TASK_UPDATED', updatedTaskDirect);
            }
            return updatedTaskDirect;
        }

        const currentStep = await TaskCursorService.resolveActiveRunStep(agent.orgId, taskId, 'DOER');

        const org = prisma.organization?.findUnique
            ? await prisma.organization.findUnique({
                where: { id: agent.orgId },
                select: { settings: true },
            })
            : null;

        let trustReceipt = null;
        let ledgerTxId = null;
        try {
            const agentUser = await findUserDid(agent.userId);
            if (agentUser?.did && currentStep.stepExecution) {
                const evidenceHash = createHash('sha256').update(JSON.stringify(data.output || {})).digest('hex');

                trustReceipt = await VeramoService.issueStepReceiptVC(
                    agentUser.did,
                    currentStep.stepExecution.id,
                    taskId,
                    resolvedNarration,
                    evidenceHash
                );

                const sessionHex = (session as any).summary?.sessionHex || `0x${taskId.slice(0, 8).toUpperCase()}`;
                const delegation = await prisma.taskExecutionDelegation.findFirst({
                    where: { taskId, targetAgentRole: 'DOER', status: 'ACTIVE' }
                });
                const parentHash = await getLastLedgerTxId(taskId);

                const anchorReceipt = await TrustAnchorProviderRegistry.anchorStateTransition({
                    id: randomUUID(),
                    orgId: agent.orgId,
                    taskId,
                    sessionHex,
                    delegationId: delegation?.id || 'DIRECT_ASSIGNMENT',
                    previousState: 'IN_PROGRESS',
                    newState: 'PENDING_REVIEW',
                    eventType: 'MAKER_SUBMISSION',
                    parentHash,
                    makerAgent: agentUser.did,
                    checkerAgent: '',
                    authorityScope: ['compute_workflow', 'submit_evidence'],
                    riskLevel: 'HIGH',
                    policyVersion: (org?.settings as any)?.policyVersion || 'V1.0',
                    policyHash: (session as any).promptContextHash || createHash('sha256').update(JSON.stringify(org?.settings || 'DEFAULT_POLICY')).digest('hex'),
                    datasetHash: evidenceHash,
                    modelVersion: (session as any).modelId || 'CLAUDE_3_5_SONNET',
                    confidenceScore: 0.95,
                    actor: 'AI_AGENT',
                    signatures: [agentUser.did]
                });
                ledgerTxId = anchorReceipt.transactionId;
            }
        } catch (e) {
            console.error('Failed to generate trust receipt or anchor to ledger:', e);
        }

        await TaskService.progressRunStepForTask(agent.orgId, taskId, 'DOER', 'SUBMIT', {
            selectedUserId: agent.userId,
            selectedMode: 'AGENT',
            selectedCandidateKind: 'AI_AGENT',
            outputSummary: resolvedNarration || null,
            evidence: data.output || null,
            metadata: {
                ...(trustReceipt ? { trustReceipt } : {}),
                ...(ledgerTxId ? { ledgerTxId } : {}),
            },
        });

        if (currentStep.run?.id && task.agentAuthorityMode === 'AUTONOMOUS') {
            await TaskStepCompletionService.completeRemainingAgentDoerStepsForRun({
                orgId: agent.orgId,
                taskId,
                runId: currentStep.run.id,
                agent,
                outputSummary: resolvedNarration || null,
                evidence: data.output || null,
                metadata: {
                    ...(trustReceipt ? { trustReceipt } : {}),
                    ...(ledgerTxId ? { ledgerTxId } : {}),
                },
            });
        }

        if (currentStep.stepExecution) {
            const designSipoc = (currentStep.stepExecution as any).sequenceStep?.sipoc ?? null;
            const execSipoc = StepSipocService.buildExecutionSipoc(
                designSipoc,
                resolvedNarration ? [resolvedNarration] : [],
            );
            if (execSipoc) {
                const agentUser = await findUserDid(agent.userId).catch(() => null);
                StepSipocService.logExecution(currentStep.stepExecution.id, execSipoc, {
                    orgId: agent.orgId,
                    taskId,
                    sessionId: (session as any)?.id ?? null,
                    sessionKey: agent.sessionKey,
                    actorDid: agentUser?.did ?? null,
                    runId: currentStep.run?.id ?? null,
                }).catch(err =>
                    console.warn('[SIPOC] Agent execution-time log failed (non-fatal):', err),
                );
            }
        }

        const nextDoerStep = await TaskCursorService.resolveActiveRunStep(agent.orgId, taskId, 'DOER');
        const hasMoreDoerSteps = !!(
            nextDoerStep.stepExecution &&
            ['READY', 'PENDING', 'BLOCKED'].includes(nextDoerStep.stepExecution.status)
        );
        const nextReviewerStep = hasMoreDoerSteps ? null : await TaskCursorService.resolveActiveRunStep(agent.orgId, taskId, 'REVIEWER');
        const nextReviewerId = nextReviewerStep?.stepExecution
            ? await TaskStatusService.bindReviewerStep(nextReviewerStep.stepExecution, task.reviewerId)
            : null;
        const nextStatus = hasMoreDoerSteps
            ? 'IN_PROGRESS'
            : nextReviewerId
                ? 'PENDING_REVIEW'
                : 'COMPLETED';

        let updatedTask = await prisma.task.update({
            where: { id: taskId },
            data: {
                status: nextStatus,
                queueState: TaskStatusService.deriveQueueState(nextStatus, task.status),
                actualHours: data.actualHours,
                actualQty: data.actualQty,
                errorType,
                ...(nextReviewerId ? { reviewerId: nextReviewerId } : {}),
                ...(nextStatus === 'COMPLETED' ? { completedAt: new Date() } : { completedAt: null }),
            },
            include: { organization: true, assignee: true, reviewer: true }
        });

        await this.logAgentEvent(agent, taskId, 'TASK_SUBMITTED', {
            actualHours: data.actualHours,
            actualQty: data.actualQty,
            errorType,
            trustReceipt: trustReceipt ? true : false,
            ledgerTxId,
            hasMoreDoerSteps,
            nextStatus,
        });

        await recordAudit(agent.userId, 'AGENT_TASK_SUBMITTED', taskId, {
            status: nextStatus,
            actualHours: data.actualHours,
            actualQty: data.actualQty,
            trustReceipt: !!trustReceipt,
            ledgerTxId,
        });

        if (!hasMoreDoerSteps) {
            if (updatedTask.status === 'PENDING_REVIEW') {
                await notifyAgentReviewRequested(task as any, updatedTask as any, agent);
            } else if (updatedTask.status === 'COMPLETED') {
                await notifyTaskCompletion(agent.orgId, task as any, updatedTask as any, resolveAgentActorLabel(agent));
            } else if (updatedTask.assignedTo) {
                await notifyUser(agent.orgId, updatedTask.assignedTo, taskId, 'TASK_ASSIGNED', `Mission ${task.title} is ready for final result submission.`);
                emitToUser(updatedTask.assignedTo, 'TASK_UPDATED', updatedTask);
            }
        }

        const openRunForCursor = await prisma.taskRun.findFirst({
            where: {
                orgId: agent.orgId,
                taskId,
                status: { in: ['PENDING', 'READY', 'RUNNING'] },
            },
            select: { id: true },
        });
        if (openRunForCursor) {
            updatedTask = await TaskCursorService.advanceWorkflowCursor(agent.orgId, taskId, agent.userId) || updatedTask;
        }

        return updatedTask;
    }
}
