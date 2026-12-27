import prisma from '../../lib/prisma.js';
import { AppError } from '../../lib/app-error.js';
import { TaskSequenceService } from '../task-sequence.service.js';
import { TaskSequenceOpsService } from './task-sequence-ops.service.js';
import { TaskCursorService } from './task-cursor.service.js';
import { TaskStatusService } from './task-status.service.js';
import type { AgentContext } from './task-types.js';

export class TaskStepCompletionService {
    private static taskSequence = new TaskSequenceService(prisma);

    static async agentCompleteStep(
        agent: { userId: string; orgId: string; taskId: string; role: 'DOER'; email: string; sessionKey: string },
        taskId: string,
        input: { stepExecutionId: string; outputSummary: string; evidence: object },
    ): Promise<void> {
        await this.progressRunStepForTask(agent.orgId, taskId, 'DOER', 'SUBMIT', {
            selectedUserId: agent.userId,
            selectedMode: 'AGENT',
            selectedCandidateKind: 'AI_AGENT',
            expectedStepExecutionId: input.stepExecutionId,
            outputSummary: input.outputSummary,
            evidence: input.evidence,
        });
    }

    static async resolveRunStepBySequenceStep(
        orgId: string,
        taskId: string,
        targetAgentRole: 'DOER' | 'REVIEWER',
        sequenceStepId: string,
    ) {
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

        const stepExecution = (run.stepExecutions || []).find((step: any) =>
            step.sequenceStepId === sequenceStepId
            && step.sequenceStep?.actorRole === targetAgentRole,
        ) || null;

        return { run, stepExecution };
    }

    static async progressRunStepForTask(
        orgId: string,
        taskId: string,
        targetAgentRole: 'DOER' | 'REVIEWER',
        transition: 'START' | 'SUBMIT' | 'APPROVE' | 'REJECT',
        input?: {
            selectedUserId?: string | null;
            selectedMode?: 'HUMAN' | 'AGENT' | 'HYBRID';
            selectedCandidateKind?: 'AI_AGENT' | 'CUSTOM_COMPATIBLE' | 'EXTERNAL' | null;
            externalRunRef?: string | null;
            expectedStepExecutionId?: string;
            outputSummary?: string | null;
            evidence?: any;
            metadata?: Record<string, unknown>;
        },
    ) {
        let { run, stepExecution } = await TaskCursorService.resolveActiveRunStep(orgId, taskId, targetAgentRole);

        if (!run || !stepExecution) {
            const task = await prisma.task.findFirst({
                where: { id: taskId, orgId },
                select: {
                    id: true,
                    orgId: true,
                    scheduleId: true,
                    originTaskId: true,
                    title: true,
                    description: true,
                    assignedTo: true,
                    reviewerId: true,
                    scheduledDate: true,
                    sequenceId: true,
                },
            });

            if (!task) {
                return;
            }

            const effectiveSequenceId = await TaskSequenceOpsService.resolveEffectiveSequenceId(orgId, task);

            if (!effectiveSequenceId) {
                throw new AppError('The human Doer must define the task sequence before execution starts', 409);
            }

            const sequence = await prisma.taskSequence.findUnique({ where: { id: effectiveSequenceId } });

            await this.taskSequence.ensureRunForTask({
                orgId: task.orgId,
                taskId: task.id,
                sequenceId: sequence?.id || effectiveSequenceId,
                scheduledAt: task.scheduledDate,
                triggeredBy: 'MANUAL',
                selectedUserId: input?.selectedUserId || null,
                assignedTo: task.assignedTo,
                reviewerId: task.reviewerId,
            });

            const resolved = await TaskCursorService.resolveActiveRunStep(orgId, taskId, targetAgentRole);
            run = resolved.run;
            stepExecution = resolved.stepExecution;
        }

        if (!run || !stepExecution) {
            return;
        }

        if (input?.expectedStepExecutionId && stepExecution.id !== input.expectedStepExecutionId) {
            throw new AppError('The active workflow step changed before completion evidence was committed. Refresh task context and retry against the current step.', 409);
        }

        if (transition === 'START' && !['READY', 'ACTIVE'].includes(stepExecution.status)) {
            const blockedBy = Array.isArray((stepExecution?.metadata as any)?.blockedBy)
                ? (stepExecution.metadata as any).blockedBy
                : [];
            const blockedMessage = blockedBy.length > 0
                ? `Blocked by prerequisite step(s): ${blockedBy.join(', ')}`
                : 'The selected step is not ready to start';
            throw new AppError(blockedMessage, 409);
        }

        const baseMetadata: any = {
            ...(stepExecution.metadata as Record<string, unknown> || {}),
            ...(input?.metadata || {}),
        };

        if (transition === 'START') {
            await prisma.taskRun.update({
                where: { id: run.id },
                data: {
                    status: 'RUNNING',
                    ...(run.startedAt ? {} : { startedAt: new Date() }),
                },
            });

            await prisma.taskRunStepExecution.update({
                where: { id: stepExecution.id },
                data: {
                    status: 'ACTIVE',
                    selectedMode: input?.selectedMode || stepExecution.selectedMode || 'HUMAN',
                    ...(input?.selectedUserId ? { selectedUserId: input.selectedUserId } : {}),
                    ...(input?.selectedCandidateKind ? { selectedCandidateKind: input.selectedCandidateKind } : {}),
                    ...(input?.externalRunRef ? { externalRunRef: input.externalRunRef } : {}),
                    ...(stepExecution.startedAt ? {} : { startedAt: new Date() }),
                    metadata: baseMetadata,
                },
            });

            return;
        }

        if (transition === 'REJECT') {
            await prisma.taskRunStepExecution.update({
                where: { id: stepExecution.id },
                data: {
                    status: 'FAILED',
                    completedAt: new Date(),
                    ...(input?.outputSummary ? { outputSummary: input.outputSummary } : {}),
                    ...(input?.evidence ? { evidence: input.evidence } : {}),
                    metadata: baseMetadata,
                },
            });

            await prisma.taskRun.update({
                where: { id: run.id },
                data: {
                    status: 'FAILED',
                    completedAt: new Date(),
                },
            });

            return;
        }

        await prisma.taskRunStepExecution.update({
            where: { id: stepExecution.id },
            data: {
                status: 'COMPLETED',
                selectedMode: input?.selectedMode || stepExecution.selectedMode || 'HUMAN',
                ...(input?.selectedUserId ? { selectedUserId: input.selectedUserId } : {}),
                ...(input?.selectedCandidateKind ? { selectedCandidateKind: input.selectedCandidateKind } : {}),
                ...(input?.externalRunRef ? { externalRunRef: input.externalRunRef } : {}),
                ...(input?.outputSummary ? { outputSummary: input.outputSummary } : {}),
                ...(input?.evidence ? { evidence: input.evidence } : {}),
                completedAt: new Date(),
                ...(stepExecution.startedAt ? {} : { startedAt: new Date() }),
                metadata: baseMetadata,
            },
        });

        const readiness = await this.taskSequence.reconcileRunStepReadiness(run.id);

        if (readiness.allTerminalSuccess) {
            await prisma.taskRun.update({
                where: { id: run.id },
                data: {
                    status: 'COMPLETED',
                    completedAt: new Date(),
                },
            });

            await prisma.taskExecutionDelegation.updateMany({
                where: { taskId, orgId, status: { in: ['PENDING', 'ACTIVE'] } },
                data: { status: 'REVOKED', revokedAt: new Date() },
            });

            await prisma.agentSession.updateMany({
                where: { taskId, status: 'RUNNING' },
                data: { status: 'COMPLETED', endedAt: new Date() },
            });
        } else {
            await prisma.taskRun.update({
                where: { id: run.id },
                data: {
                    status: readiness.derivedRunStatus === 'COMPLETED' ? 'RUNNING' : readiness.derivedRunStatus,
                },
            });
        }

        await TaskStatusService.syncTaskStatusWithRun(orgId, taskId, run.id);
    }

    static async completeRemainingAgentDoerStepsForRun(params: {
        orgId: string;
        taskId: string;
        runId: string;
        agent: AgentContext;
        outputSummary?: string | null;
        evidence?: unknown;
        metadata?: Record<string, unknown>;
    }) {
        for (let guard = 0; guard < 50; guard += 1) {
            await this.taskSequence.reconcileRunStepReadiness(params.runId);
            const run = await prisma.taskRun.findFirst({
                where: { id: params.runId, orgId: params.orgId, taskId: params.taskId },
                include: {
                    stepExecutions: {
                        include: { sequenceStep: true },
                        orderBy: { createdAt: 'asc' },
                    },
                },
            });
            if (!run) break;

            const steps = (run.stepExecutions || []).sort((left: any, right: any) =>
                (left.sequenceStep?.orderIndex || 0) - (right.sequenceStep?.orderIndex || 0),
            );
            const nextStep = steps.find((step: any) =>
                step.sequenceStep?.actorRole === 'DOER'
                && ['ACTIVE', 'READY', 'PENDING', 'BLOCKED'].includes(step.status),
            );
            if (!nextStep) break;
            if (!['ACTIVE', 'READY'].includes(nextStep.status)) break;
            if (nextStep.sequenceStep?.actorType !== 'AGENT' || nextStep.sequenceStep?.candidateKind !== 'AI_AGENT') break;

            await prisma.taskRunStepExecution.update({
                where: { id: nextStep.id },
                data: {
                    status: 'COMPLETED',
                    selectedMode: 'AGENT',
                    selectedUserId: params.agent.userId,
                    selectedCandidateKind: 'AI_AGENT',
                    ...(params.outputSummary ? { outputSummary: params.outputSummary } : {}),
                    ...(params.evidence ? { evidence: params.evidence as any } : {}),
                    ...(nextStep.startedAt ? {} : { startedAt: new Date() }),
                    completedAt: new Date(),
                    metadata: {
                        ...(nextStep.metadata as Record<string, unknown> || {}),
                        ...(params.metadata || {}),
                        completedBySubmitTask: true,
                    },
                },
            });
        }

        const readiness = await this.taskSequence.reconcileRunStepReadiness(params.runId);
        if (readiness.allTerminalSuccess) {
            await prisma.taskRun.update({
                where: { id: params.runId },
                data: {
                    status: 'COMPLETED',
                    completedAt: new Date(),
                },
            });
            await prisma.taskExecutionDelegation.updateMany({
                where: { taskId: params.taskId, orgId: params.orgId, status: { in: ['PENDING', 'ACTIVE'] } },
                data: { status: 'REVOKED', revokedAt: new Date() },
            });
            await prisma.agentSession.updateMany({
                where: { taskId: params.taskId, status: 'RUNNING' },
                data: { status: 'COMPLETED', endedAt: new Date() },
            });
        } else {
            await prisma.taskRun.update({
                where: { id: params.runId },
                data: {
                    status: readiness.derivedRunStatus === 'COMPLETED' ? 'RUNNING' : readiness.derivedRunStatus,
                },
            });
        }

        return TaskStatusService.syncTaskStatusWithRun(params.orgId, params.taskId, params.runId);
    }
}
