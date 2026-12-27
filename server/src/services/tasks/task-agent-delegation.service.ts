import prisma from '../../lib/prisma.js';
import { emitToUser } from '../../lib/socket.js';
import { AppError } from '../../lib/app-error.js';
import { TaskSequenceService } from '../task-sequence.service.js';
import { agentPersonaService } from '../agent-persona.service.js';
import { TaskSequenceOpsService } from './task-sequence-ops.service.js';
import { TaskCursorService } from './task-cursor.service.js';
import { TaskStepCompletionService } from './task-step-completion.service.js';
import { TaskAgentDispatchService } from './task-agent-dispatch.service.js';
import { TaskAgentDelegationStateService } from './task-agent-delegation-state.service.js';
import { buildDelegationPrompt } from './task-delegation-prompt.js';
import {
    isEffectiveReviewer,
    normalizeOptionalText,
    recordAudit,
} from './task-common-helpers.js';

export class TaskAgentDelegationService {
    private static taskSequence = new TaskSequenceService(prisma);

    static async buildAgentDelegationState(orgId: string, taskId: string, delegation: any) {
        return TaskAgentDelegationStateService.buildAgentDelegationState(orgId, taskId, delegation);
    }

    static async listAgentDelegations(orgId: string, taskId: string) {
        return TaskAgentDelegationStateService.listAgentDelegations(orgId, taskId);
    }

    static async getAgentDelegationState(orgId: string, taskId: string, delegationId: string) {
        return TaskAgentDelegationStateService.getAgentDelegationState(orgId, taskId, delegationId);
    }

    static async controlAgentDelegation(
        orgId: string,
        actor: { userId: string; role: string },
        taskId: string,
        delegationId: string,
        action: 'pause' | 'resume' | 'stop',
    ) {
        return TaskAgentDelegationStateService.controlAgentDelegation(orgId, actor, taskId, delegationId, action);
    }

    static async resumeSessionFromCheckpoint(
        orgId: string,
        actor: { userId: string; role: string },
        taskId: string,
        delegationId: string,
    ) {
        return TaskAgentDelegationStateService.resumeSessionFromCheckpoint(orgId, actor, taskId, delegationId);
    }

    static async delegateTaskToAgent(
        orgId: string,
        actor: { userId: string; role: string },
        taskId: string,
        input: {
            targetAgentRole: 'DOER' | 'REVIEWER';
            sequenceStepId?: string | null;
            candidateKind: 'AI_AGENT' | 'CUSTOM_COMPATIBLE' | 'EXTERNAL';
            personaId?: string | null;
            agentProviderConfigId?: string | null;
            candidateLabel?: string | null;
            stepNarration?: string | null;
            metadata?: any;
        }
    ) {
        const task = await prisma.task.findFirst({
            where: { id: taskId, orgId },
            include: {
                assignee: { select: { id: true, email: true, role: true } },
                reviewer: { select: { id: true, email: true, role: true } },
            }
        });

        if (!task) {
            throw new AppError('Task not found', 404);
        }

        if (input.targetAgentRole === 'DOER') {
            if (!task.assignedTo) {
                throw new AppError('Task must be assigned to a human doer before delegating to a doer agent', 409);
            }
            const allowed = actor.role === 'ADMIN' || (actor.role === 'DOER' && task.assignedTo === actor.userId);
            if (!allowed) {
                throw new AppError('Only the assigned Doer or Admin can delegate to a Doer agent', 403);
            }
            if (task.status !== 'IN_PROGRESS') {
                throw new AppError('Doer agent delegation is allowed only after the human Doer has picked up the task', 409);
            }
        }

        if (input.targetAgentRole === 'REVIEWER') {
            const allowed = actor.role === 'ADMIN' || isEffectiveReviewer(task, actor);
            if (!allowed) {
                throw new AppError('Only the assigned Reviewer or Admin can delegate to a Reviewer agent', 403);
            }
            if (task.status !== 'PENDING_REVIEW') {
                throw new AppError('Reviewer agent delegation is allowed only when the task is in review', 409);
            }
        }

        const effectiveSequenceId = await TaskSequenceOpsService.resolveEffectiveSequenceId(orgId, task as any);

        if (!effectiveSequenceId) {
            throw new AppError('The human Doer must define the task sequence before agent delegation is allowed', 409);
        }

        const sequence = await prisma.taskSequence.findUnique({
            where: { id: effectiveSequenceId },
            include: {
                steps: {
                    orderBy: { orderIndex: 'asc' },
                },
            },
        });

        if (!sequence) {
            throw new AppError('Task sequence not found', 404);
        }

        let selectedStep: any = null;
        if (input.sequenceStepId) {
            selectedStep = (sequence.steps || []).find((step: any) => step.id === input.sequenceStepId) || null;
            if (!selectedStep) {
                throw new AppError('Selected task step was not found in the configured sequence', 404);
            }
            if (selectedStep.actorRole !== input.targetAgentRole) {
                throw new AppError('Selected task step does not belong to the requested agent lane', 409);
            }
            if (selectedStep.actorType === 'HUMAN') {
                throw new AppError('Human-only steps cannot be delegated to an agent', 409);
            }
        }

        const resolvedAgentProviderConfigId = input.agentProviderConfigId || null;
        const selectedProviderConfig = resolvedAgentProviderConfigId
            ? await prisma.agentProviderConfig.findFirst({
                where: { id: resolvedAgentProviderConfigId, orgId, enabled: true },
            })
            : null;

        if (resolvedAgentProviderConfigId && !selectedProviderConfig) {
            throw new AppError('Agent provider config not found or disabled', 404);
        }

        const runtimeSecurity = null;
        let persona = input.personaId
            ? await prisma.agentPersona.findFirst({
                where: { id: input.personaId, orgId },
            })
            : null;

        if (input.personaId && !persona) {
            throw new AppError('Persona not found', 404);
        }

        if (!persona && input.candidateKind === 'AI_AGENT') {
            persona = await agentPersonaService.resolveForDispatch(
                orgId,
                input.targetAgentRole,
                task.teamId || null,
            );
        }

        if (persona && persona.role !== input.targetAgentRole) {
            throw new AppError('Persona role does not match the requested agent lane', 409);
        }

        if (persona?.status === 'PAUSED' || persona?.status === 'DISABLED') {
            throw new AppError('Persona is paused and cannot be dispatched', 409);
        }

        let { run, stepExecution } = input.sequenceStepId
            ? await TaskStepCompletionService.resolveRunStepBySequenceStep(orgId, taskId, input.targetAgentRole, input.sequenceStepId)
            : await TaskCursorService.resolveActiveRunStep(orgId, taskId, input.targetAgentRole);

        if (!run || !stepExecution) {
            await this.taskSequence.ensureRunForTask({
                orgId,
                taskId,
                sequenceId: effectiveSequenceId,
                scheduledAt: task.scheduledDate,
                triggeredBy: 'MANUAL',
                selectedUserId: actor.userId,
                assignedTo: task.assignedTo,
                reviewerId: task.reviewerId,
            });

            const resolved = input.sequenceStepId
                ? await TaskStepCompletionService.resolveRunStepBySequenceStep(orgId, taskId, input.targetAgentRole, input.sequenceStepId)
                : await TaskCursorService.resolveActiveRunStep(orgId, taskId, input.targetAgentRole);
            run = resolved.run;
            stepExecution = resolved.stepExecution;
        }

        if (!run || !stepExecution) {
            throw new AppError('Unable to initialize task run for agent delegation. Ensure task steps are defined for the selected lane.', 409);
        }

        const [allRunStepExecutions, recentFeedbackEntries] = await Promise.all([
            prisma.taskRunStepExecution.findMany({
                where: { runId: run.id },
                include: { sequenceStep: { select: { id: true, title: true, stepMode: true, actorRole: true, orderIndex: true, description: true } } },
                orderBy: { createdAt: 'asc' },
            }),
            prisma.taskFeedback.findMany({
                where: { taskId },
                include: { author: { select: { role: true } } },
                orderBy: { createdAt: 'asc' },
                take: 10,
            }),
        ]);

        const allStepsWithStatus = (sequence.steps as any[]).map((seqStep) => {
            const exec = allRunStepExecutions.find((e: any) => e.sequenceStepId === seqStep.id);
            return {
                id: seqStep.id,
                stepExecutionId: exec?.id || null,
                title: seqStep.title,
                stepMode: seqStep.stepMode,
                actorRole: seqStep.actorRole,
                orderIndex: seqStep.orderIndex ?? 0,
                description: seqStep.description || null,
                execStatus: exec?.status || null,
                outputSummary: exec?.outputSummary || null,
            };
        });

        const recentFeedback = recentFeedbackEntries.map((fb: any) => ({
            message: fb.message,
            role: fb.author?.role || null,
        }));

        const metadataAgentPrompt = normalizeOptionalText(input.metadata?.agentPrompt);
        const metadataDelegationNotes = normalizeOptionalText(input.metadata?.delegationNotes);
        const stepMetadataDelegationNotes = normalizeOptionalText(selectedStep?.metadata?.delegationNotes);
        const stepNarration = normalizeOptionalText(input.stepNarration)
            || metadataAgentPrompt
            || metadataDelegationNotes
            || stepMetadataDelegationNotes
            || normalizeOptionalText(selectedStep?.description)
            || null;
        const delegationPrompt = buildDelegationPrompt({
            task,
            targetAgentRole: input.targetAgentRole,
            runId: run?.id || null,
            stepExecutionId: stepExecution?.id || null,
            sequenceStep: selectedStep || stepExecution?.sequenceStep || null,
            stepNarration,
            allStepsWithStatus,
            recentFeedback,
        });

        if (!['READY', 'ACTIVE'].includes(stepExecution.status)) {
            throw new AppError('This task step is not available for delegation in the current run state', 409);
        }

        await prisma.taskExecutionDelegation.updateMany({
            where: {
                taskId,
                orgId,
                targetAgentRole: input.targetAgentRole,
                ...(stepExecution?.id ? { stepExecutionId: stepExecution.id } : {}),
                status: { in: ['PENDING', 'ACTIVE'] },
            },
            data: {
                status: 'REVOKED',
                revokedAt: new Date(),
            },
        });

        const delegation = await prisma.taskExecutionDelegation.create({
            data: {
                taskId,
                taskRunId: run?.id || null,
                stepExecutionId: stepExecution?.id || null,
                orgId,
                delegatedById: actor.userId,
                targetAgentRole: input.targetAgentRole,
                candidateKind: input.candidateKind,
                personaId: persona?.id || null,
                agentProviderConfigId: resolvedAgentProviderConfigId,
                candidateLabel: input.candidateLabel || null,
                status: 'ACTIVE',
                activatedAt: new Date(),
                taskSecurityContext: {
                    taskId: task.id,
                    schedulerOfRecord: 'LENS',
                    receiverExecutionLaneExposed: false,
                    humanAssigneeId: task.assignedTo || null,
                    humanReviewerId: task.reviewerId || null,
                    targetAgentRole: input.targetAgentRole,
                    sequenceStepId: selectedStep?.id || stepExecution?.sequenceStepId || null,
                    sequenceStepTitle: selectedStep?.title || stepExecution?.sequenceStep?.title || null,
                },
                policySnapshot: {
                    provider: selectedProviderConfig?.providerKey || null,
                    model: selectedProviderConfig?.model || null,
                    profile: 'lens-agent-governed',
                    source: selectedProviderConfig ? 'agent-provider-config' : 'default-agent-policy',
                },
                runtimeSecurity: runtimeSecurity ? JSON.parse(JSON.stringify(runtimeSecurity)) : null,
                metadata: {
                    ...(input.metadata || {}),
                    stepNarration,
                    agentPrompt: stepNarration,
                    delegationPrompt,
                    sequenceStep: stepExecution?.sequenceStep ? {
                        id: stepExecution.sequenceStep.id,
                        title: stepExecution.sequenceStep.title,
                        orderIndex: stepExecution.sequenceStep.orderIndex,
                        actorRole: stepExecution.sequenceStep.actorRole,
                        stepMode: stepExecution.sequenceStep.stepMode,
                    } : null,
                },
            },
        });

        await recordAudit(actor.userId, 'TASK_AGENT_DELEGATED', taskId, {
            delegationId: delegation.id,
            taskRunId: run?.id || null,
            stepExecutionId: stepExecution?.id || null,
            targetAgentRole: input.targetAgentRole,
            candidateKind: input.candidateKind,
            agentProviderConfigId: delegation.agentProviderConfigId,
            personaId: delegation.personaId || null,
            candidateLabel: delegation.candidateLabel,
            schedulerOfRecord: 'LENS',
            receiverExecutionLaneExposed: false,
        });

        {
            const delegationParties = new Set([
                task.createdById,
                task.assignedTo,
                task.reviewerId,
                actor.userId,
            ].filter(Boolean) as string[]);
            const delegatedPayload = {
                taskId,
                delegationId: delegation.id,
                taskRunId: run?.id || null,
                stepExecutionId: stepExecution?.id || null,
                targetAgentRole: input.targetAgentRole,
                candidateKind: input.candidateKind,
                agentProviderConfigId: delegation.agentProviderConfigId,
                personaId: delegation.personaId || null,
                candidateLabel: delegation.candidateLabel,
                timestamp: new Date().toISOString(),
            };
            for (const uid of delegationParties) emitToUser(uid, 'TASK_AGENT_DELEGATED', delegatedPayload);
        }

        if (input.candidateKind === 'AI_AGENT') {
            await TaskAgentDispatchService.dispatchAgentDelegation({
                orgId,
                taskId,
                task,
                actor,
                delegation,
                targetAgentRole: input.targetAgentRole,
                persona,
                selectedProviderConfig,
                delegationPrompt,
                stepNarration,
                run,
                stepExecution,
                selectedStep,
                candidateKind: input.candidateKind,
                inputMetadata: input.metadata,
            });
        }

        return delegation;
    }
}
