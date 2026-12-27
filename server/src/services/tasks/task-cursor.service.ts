import prisma from '../../lib/prisma.js';
import { emitToUser } from '../../lib/socket.js';
import { AppError } from '../../lib/app-error.js';
import { TaskSequenceService } from '../task-sequence.service.js';
import { AgentProvisioningService } from '../../agents/control/agent-provisioning.service.js';
import { StepSipocService } from '../step-sipoc.service.js';
import { TaskSequenceOpsService } from './task-sequence-ops.service.js';
import { TaskStatusService } from './task-status.service.js';
import { TaskAgentDelegationService } from './task-agent-delegation.service.js';
import type { TaskActor } from './task-types.js';
import {
    isEffectiveReviewer,
    normalizeOptionalText,
    recordAudit,
    notifyUser,
} from './task-common-helpers.js';

export class TaskCursorService {
    private static taskSequence = new TaskSequenceService(prisma);
    private static provisioner = new AgentProvisioningService(prisma);

    static async resolveActiveRunStep(
        orgId: string,
        taskId: string,
        targetAgentRole: 'DOER' | 'REVIEWER',
    ) {
        if (!prisma.taskRun?.findFirst) {
            return { run: null, stepExecution: null };
        }

        const run = await prisma.taskRun.findFirst({
            where: {
                orgId,
                taskId,
                status: { in: ['READY', 'RUNNING', 'PENDING'] },
            },
            include: {
                stepExecutions: {
                    include: {
                        sequenceStep: true,
                    },
                    orderBy: { createdAt: 'asc' },
                },
            },
            orderBy: { createdAt: 'desc' },
        });

        if (!run) {
            return { run: null, stepExecution: null };
        }

        const terminalStatuses = new Set(['COMPLETED', 'SKIPPED', 'FAILED']);
        const candidateSteps = (run.stepExecutions || []).filter((step: any) =>
            step.sequenceStep?.actorRole === targetAgentRole
            && !terminalStatuses.has(step.status),
        );
        const priority = { ACTIVE: 0, READY: 1, BLOCKED: 2, PENDING: 3 } as Record<string, number>;
        const stepExecution = candidateSteps.sort((left: any, right: any) => {
            const leftRank = priority[left.status] ?? 99;
            const rightRank = priority[right.status] ?? 99;
            if (leftRank !== rightRank) return leftRank - rightRank;
            return (left.sequenceStep?.orderIndex || 0) - (right.sequenceStep?.orderIndex || 0);
        })[0] || null;

        return { run, stepExecution };
    }

    static async resolveActiveRunStepPublic(
        orgId: string,
        taskId: string,
        targetAgentRole: 'DOER' | 'REVIEWER',
    ) {
        return this.resolveActiveRunStep(orgId, taskId, targetAgentRole);
    }

    static async advanceWorkflowCursor(orgId: string, taskId: string, actorUserId: string) {
        const task = await prisma.task.findFirst({
            where: { id: taskId, orgId },
            include: { organization: true, assignee: true, reviewer: true },
        });

        if (!task || !['IN_PROGRESS', 'PENDING_REVIEW'].includes(task.status)) {
            return task;
        }

        const effectiveSequenceId = await TaskSequenceOpsService.resolveEffectiveSequenceId(orgId, task as any);
        if (!effectiveSequenceId) {
            return task;
        }

        const run = await this.taskSequence.ensureRunForTask({
            orgId,
            taskId,
            sequenceId: effectiveSequenceId,
            scheduledAt: task.scheduledDate,
            triggeredBy: 'MANUAL',
            selectedUserId: actorUserId,
            assignedTo: task.assignedTo,
            reviewerId: task.reviewerId,
        });

        await this.taskSequence.reconcileRunStepReadiness(run.id);

        const refreshedRun = await prisma.taskRun.findFirst({
            where: { id: run.id },
            include: {
                stepExecutions: {
                    include: { sequenceStep: true },
                    orderBy: { createdAt: 'asc' },
                },
            },
        });

        const steps = (refreshedRun?.stepExecutions || []).sort((left: any, right: any) =>
            (left.sequenceStep?.orderIndex || 0) - (right.sequenceStep?.orderIndex || 0),
        );
        const activeStep = steps.find((step: any) => step.status === 'ACTIVE') || null;
        if (activeStep) {
            return TaskStatusService.syncTaskStatusWithRun(orgId, taskId, refreshedRun!.id);
        }

        const nextStep = steps.find((step: any) => step.status === 'READY') || null;
        if (!nextStep?.sequenceStep) {
            return TaskStatusService.syncTaskStatusWithRun(orgId, taskId, refreshedRun?.id || run.id);
        }

        const sequenceStep = nextStep.sequenceStep;
        const targetAgentRole = (sequenceStep.actorRole || (nextStep.metadata as any)?.lane || 'DOER') as 'DOER' | 'REVIEWER';
        const candidateKind = sequenceStep.candidateKind || nextStep.selectedCandidateKind || null;

        await TaskStatusService.syncTaskStatusWithRun(orgId, taskId, refreshedRun!.id);

        if (sequenceStep.actorType === 'HUMAN' || !candidateKind || candidateKind !== 'AI_AGENT') {
            return TaskStatusService.syncTaskStatusWithRun(orgId, taskId, refreshedRun!.id);
        }

        if ((task as any).agentAuthorityMode !== 'AUTONOMOUS') {
            return TaskStatusService.syncTaskStatusWithRun(orgId, taskId, refreshedRun!.id);
        }

        const existingDelegation = await prisma.taskExecutionDelegation.findFirst({
            where: {
                orgId,
                taskId,
                stepExecutionId: nextStep.id,
                status: { in: ['PENDING', 'ACTIVE'] },
            },
        });

        if (existingDelegation) {
            return TaskStatusService.syncTaskStatusWithRun(orgId, taskId, refreshedRun!.id);
        }

        try {
            await TaskAgentDelegationService.delegateTaskToAgent(orgId, {
                userId: actorUserId,
                role: 'ADMIN',
            }, taskId, {
                targetAgentRole,
                sequenceStepId: sequenceStep.id,
                candidateKind: 'AI_AGENT',
                candidateLabel: 'LENS AI Agent',
                stepNarration: sequenceStep.description || null,
                metadata: {
                    autoTriggered: true,
                    triggeredBy: 'LENS_WORKFLOW_CURSOR',
                    triggeredAt: new Date().toISOString(),
                    delegationNotes: (sequenceStep.metadata as any)?.delegationNotes || null,
                },
            });
        } catch (error: any) {
            await prisma.taskRunStepExecution.update({
                where: { id: nextStep.id },
                data: {
                    metadata: {
                        ...(nextStep.metadata as Record<string, unknown> || {}),
                        autoDispatchError: error?.message || 'Agent dispatch failed',
                        autoDispatchFailedAt: new Date().toISOString(),
                    },
                },
            });
            await recordAudit(actorUserId, 'TASK_AGENT_AUTO_DISPATCH_FAILED', taskId, {
                stepExecutionId: nextStep.id,
                sequenceStepId: sequenceStep.id,
                error: error?.message || 'Agent dispatch failed',
            });
        }

        return TaskStatusService.syncTaskStatusWithRun(orgId, taskId, refreshedRun!.id);
    }

    private static isFullyAgenticSequence(sequence: { steps?: Array<{ actorType?: string | null; candidateKind?: string | null }> | null }) {
        const steps = sequence.steps || [];
        return steps.length > 0 && steps.every((step) =>
            step.actorType === 'AGENT' && step.candidateKind === 'AI_AGENT',
        );
    }

    private static hasAgenticLeadStep(sequence: { steps?: Array<{ actorType?: string | null; candidateKind?: string | null; orderIndex?: number | null }> | null }) {
        const steps = (sequence.steps || []).sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0));
        if (steps.length === 0) return false;
        return steps[0].actorType === 'AGENT' && steps[0].candidateKind === 'AI_AGENT';
    }

    private static async resolveAutomationActorId(orgId: string) {
        const agentUsers = await this.provisioner.provisionAgentUsers(orgId);
        if (agentUsers.doerId) return agentUsers.doerId;

        const admin = await prisma.user.findFirst({
            where: { orgId, role: 'ADMIN', isActive: true },
            select: { id: true },
        });
        return admin?.id || null;
    }

    static async autoStartScheduledAgenticRuns(now = new Date()) {
        const dueTasks = await prisma.task.findMany({
            where: {
                status: 'PENDING',
                staleAt: null,
                scheduledDate: { lte: now },
                agentAuthorityMode: 'AUTONOMOUS',
            },
            select: {
                id: true,
                orgId: true,
                scheduleId: true,
                originTaskId: true,
                sequenceId: true,
                scheduledDate: true,
                assignedTo: true,
                reviewerId: true,
            },
            orderBy: [{ scheduledDate: 'asc' }, { createdAt: 'asc' }],
            take: 50,
        });

        let started = 0;
        const skipped: Array<{ taskId: string; reason: string }> = [];

        for (const task of dueTasks) {
            try {
                const effectiveSequenceId = await TaskSequenceOpsService.resolveEffectiveSequenceId(task.orgId, task);
                if (!effectiveSequenceId) {
                    skipped.push({ taskId: task.id, reason: 'NO_SEQUENCE' });
                    continue;
                }

                const sequence = await prisma.taskSequence.findUnique({
                    where: { id: effectiveSequenceId },
                    include: { steps: { orderBy: { orderIndex: 'asc' } } },
                });
                if (!sequence || sequence.status !== 'PUBLISHED') {
                    skipped.push({ taskId: task.id, reason: sequence ? 'NOT_CONFIRMED' : 'NO_SEQUENCE' });
                    continue;
                }
                if (!this.isFullyAgenticSequence(sequence) && !this.hasAgenticLeadStep(sequence)) {
                    skipped.push({ taskId: task.id, reason: 'NO_AGENTIC_LEAD_STEP' });
                    continue;
                }

                const actorUserId = await this.resolveAutomationActorId(task.orgId);
                if (!actorUserId) {
                    skipped.push({ taskId: task.id, reason: 'NO_AUTOMATION_ACTOR' });
                    continue;
                }

                await this.taskSequence.ensureRunForTask({
                    orgId: task.orgId,
                    taskId: task.id,
                    sequenceId: effectiveSequenceId,
                    scheduledAt: task.scheduledDate,
                    triggeredBy: 'SCHEDULED',
                    selectedUserId: actorUserId,
                    assignedTo: task.assignedTo,
                    reviewerId: task.reviewerId,
                });

                await prisma.task.updateMany({
                    where: { id: task.id, orgId: task.orgId, status: 'PENDING' },
                    data: {
                        status: 'IN_PROGRESS',
                        queueState: 'PICKED_UP',
                        pickedUpAt: now,
                        pickedUpById: actorUserId,
                    },
                });

                await recordAudit(actorUserId, 'TASK_AGENTIC_SCHEDULE_AUTO_STARTED', task.id, {
                    sequenceId: effectiveSequenceId,
                    scheduledDate: task.scheduledDate,
                    startedAt: now.toISOString(),
                });

                await this.advanceWorkflowCursor(task.orgId, task.id, actorUserId);
                started += 1;
            } catch (error: any) {
                skipped.push({ taskId: task.id, reason: error?.message || 'AUTO_START_FAILED' });
            }
        }

        return { checked: dueTasks.length, started, skipped };
    }

    static async completeTaskStep(
        orgId: string,
        actor: TaskActor,
        taskId: string,
        stepExecutionId: string,
        input: { outputSummary?: string | null; evidence?: any },
    ) {
        const stepExecution = await prisma.taskRunStepExecution.findFirst({
            where: {
                id: stepExecutionId,
                run: { taskId, orgId },
            },
            include: {
                run: { include: { task: true } },
                sequenceStep: true,
            },
        });

        if (!stepExecution) {
            throw new AppError('Workflow step not found', 404);
        }

        if (!['READY', 'ACTIVE'].includes(stepExecution.status)) {
            throw new AppError('Only ready or active workflow steps can be completed', 409);
        }

        const task = stepExecution.run.task;
        const plannedUserId = stepExecution.selectedUserId || (stepExecution.metadata as any)?.plannedUserId || null;
        const lane = stepExecution.sequenceStep?.actorRole || (stepExecution.metadata as any)?.lane || null;
        const canComplete = actor.role === 'ADMIN'
            || plannedUserId === actor.userId
            || (lane === 'DOER' && actor.role === 'DOER' && task.assignedTo === actor.userId)
            || (lane === 'REVIEWER' && isEffectiveReviewer(task, actor));

        if (!canComplete) {
            throw new AppError('Only the assigned human owner, lane owner, or Admin can complete this step', 403);
        }

        const outputSummary = normalizeOptionalText(input.outputSummary)
            || `${stepExecution.sequenceStep?.title || 'Workflow step'} completed by ${actor.name || actor.role}.`;
        const completedAt = new Date();
        const evidence = input.evidence ?? {
            notes: outputSummary,
            completedBy: actor.userId,
            completedByName: actor.name || null,
            completedAt: completedAt.toISOString(),
        };

        await prisma.taskRunStepExecution.update({
            where: { id: stepExecution.id },
            data: {
                status: 'COMPLETED',
                selectedMode: stepExecution.selectedMode || 'HUMAN',
                selectedUserId: stepExecution.selectedUserId || actor.userId,
                startedAt: stepExecution.startedAt || completedAt,
                completedAt,
                outputSummary,
                evidence,
                metadata: {
                    ...(stepExecution.metadata as Record<string, unknown> || {}),
                    completedBy: actor.userId,
                    completedByName: actor.name || null,
                    completedAt: completedAt.toISOString(),
                },
            },
        });

        const designSipoc = (stepExecution.sequenceStep as any)?.sipoc ?? null;
        const execSipoc = StepSipocService.buildExecutionSipoc(
            designSipoc,
            outputSummary ? [outputSummary] : [],
        );
        if (execSipoc) {
            const actorDid = await prisma.user.findUnique({
                where: { id: actor.userId },
                select: { did: true },
            }).then(u => u?.did ?? null).catch(() => null);

            StepSipocService.logExecution(stepExecution.id, execSipoc, {
                orgId,
                taskId,
                sessionId: null,
                sessionKey: null,
                actorDid,
                runId: stepExecution.runId,
            }).catch(err =>
                console.warn('[SIPOC] Execution-time log failed (non-fatal):', err),
            );
        }

        await recordAudit(actor.userId, 'TASK_STEP_COMPLETED', taskId, {
            stepExecutionId,
            sequenceStepId: stepExecution.sequenceStepId,
            stepTitle: stepExecution.sequenceStep?.title || null,
            outputSummary,
            evidence,
        });

        let updatedTask = await TaskStatusService.syncTaskStatusWithRun(orgId, taskId, stepExecution.runId);
        const runSteps = await prisma.taskRunStepExecution.findMany({
            where: { runId: stepExecution.runId },
            include: { sequenceStep: true },
        });
        const terminalStepStatuses = new Set(['COMPLETED', 'SKIPPED']);
        const maxOrderIndex = Math.max(...runSteps.map((step: any) => step.sequenceStep?.orderIndex ?? -1));
        const completedStepOrderIndex = stepExecution.sequenceStep?.orderIndex ?? -1;
        const isLastSequenceStep = completedStepOrderIndex === maxOrderIndex;
        const allStepsTerminal = runSteps.length > 0
            && runSteps.every((step: any) => terminalStepStatuses.has(step.status));

        if (!isLastSequenceStep || !allStepsTerminal) {
            updatedTask = await this.advanceWorkflowCursor(orgId, taskId, actor.userId) || updatedTask;
        }

        const stepStakeholders = new Set<string>(
            [task.assignedTo, task.reviewerId, task.createdById, actor.userId]
                .filter(Boolean) as string[],
        );
        for (const uid of stepStakeholders) {
            emitToUser(uid, 'TASK_UPDATED', updatedTask);
        }

        if (updatedTask?.status === 'COMPLETED' && updatedTask.createdById) {
            await notifyUser(orgId, updatedTask.createdById, taskId, 'TASK_COMPLETED', `Mission ${task.title} completed. Results captured.`);
        } else if (updatedTask?.status === 'IN_PROGRESS' && updatedTask.assignedTo) {
            const completedStepLane = stepExecution.sequenceStep?.actorRole;
            const message = allStepsTerminal
                ? `${completedStepLane === 'REVIEWER' ? 'Review complete' : 'All workflow steps complete'} for Mission ${task.title}. Open the Mission and submit your final results.`
                : `Mission ${task.title} is ready for the next execution step.`;
            await notifyUser(orgId, updatedTask.assignedTo, taskId, 'TASK_ASSIGNED', message);
        } else if (updatedTask?.status === 'PENDING_REVIEW' && updatedTask.reviewerId) {
            await notifyUser(orgId, updatedTask.reviewerId, taskId, 'REVIEW_REQUESTED', `Mission ${task.title} is ready for review.`);
        }

        for (const uid of stepStakeholders) {
            emitToUser(uid, 'TASK_STEP_COMPLETED', {
                taskId,
                stepExecutionId,
                status: updatedTask?.status || null,
                timestamp: completedAt.toISOString(),
            });
        }

        return updatedTask;
    }
}
