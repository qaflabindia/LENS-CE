import prisma from '../../lib/prisma.js';
import { emitToUser } from '../../lib/socket.js';
import { AppError } from '../../lib/app-error.js';
import { TaskSequenceService } from '../task-sequence.service.js';
import { NotificationService } from '../notification.service.js';
import { StepSipocService, type StepSipoc } from '../step-sipoc.service.js';
import { isEffectiveReviewer, recordAudit } from './task-common-helpers.js';

export class TaskSequenceOpsService {
    private static taskSequence = new TaskSequenceService(prisma);

    static async resolveEffectiveSequenceId(
        orgId: string,
        task: { id: string; sequenceId?: string | null; originTaskId?: string | null },
    ) {
        let effectiveSequenceId = task.sequenceId || null;
        if (!effectiveSequenceId && task.originTaskId && task.originTaskId !== task.id) {
            const originTask = await prisma.task.findFirst({
                where: { id: task.originTaskId, orgId },
                select: { sequenceId: true },
            });
            effectiveSequenceId = originTask?.sequenceId || null;
            if (effectiveSequenceId) {
                await prisma.task.update({
                    where: { id: task.id },
                    data: { sequenceId: effectiveSequenceId },
                });
            }
        }

        return effectiveSequenceId;
    }

    static async requireConfiguredSteps(
        orgId: string,
        _taskId: string,
        task: { id: string; sequenceId?: string | null; originTaskId?: string | null },
    ): Promise<void> {
        const seqId = await this.resolveEffectiveSequenceId(orgId, task);
        if (!seqId) {
            throw new AppError('Configure workflow steps before starting this task.', 409);
        }
        const count = await prisma.taskSequenceStep.count({ where: { sequenceId: seqId } });
        if (count === 0) {
            throw new AppError('Workflow steps are empty — add at least one step before starting.', 409);
        }
    }

    static async getSequenceDriftInfo(orgId: string, taskId: string): Promise<{
        drifted: boolean;
        sequenceUpdatedAt: string | null;
        runStartedAt: string | null;
    }> {
        const run = await prisma.taskRun.findFirst({
            where: { taskId, orgId },
            orderBy: { createdAt: 'desc' },
            select: { startedAt: true, createdAt: true, sequenceId: true },
        });
        if (!run) {
            return { drifted: false, sequenceUpdatedAt: null, runStartedAt: null };
        }
        const seq = await prisma.taskSequence.findFirst({
            where: { id: run.sequenceId },
            select: { updatedAt: true },
        });
        if (!seq) {
            return {
                drifted: false,
                sequenceUpdatedAt: null,
                runStartedAt: (run.startedAt ?? run.createdAt).toISOString(),
            };
        }
        const runStartedAt = run.startedAt ?? run.createdAt;
        return {
            drifted: seq.updatedAt > runStartedAt,
            sequenceUpdatedAt: seq.updatedAt.toISOString(),
            runStartedAt: runStartedAt.toISOString(),
        };
    }

    static async checkSequenceDrift(orgId: string, taskId: string): Promise<boolean> {
        return (await this.getSequenceDriftInfo(orgId, taskId)).drifted;
    }

    static async getTaskSequence(orgId: string, actor: { userId: string; role: string }, taskId: string) {
        const task = await prisma.task.findFirst({
            where: { id: taskId, orgId },
        });

        if (!task) {
            throw new AppError('Task not found', 404);
        }

        const allowed =
            actor.role === 'ADMIN'
            || (actor.role === 'DOER' && task.assignedTo === actor.userId)
            || isEffectiveReviewer(task, actor);

        if (!allowed) {
            throw new AppError('Only the assigned Doer, assigned Reviewer, or Admin can inspect the task sequence', 403);
        }

        return this.taskSequence.getTaskSequence(taskId, orgId);
    }

    static async saveTaskSequence(
        orgId: string,
        actor: { userId: string; role: string },
        taskId: string,
        input: {
            title?: string | null;
            description?: string | null;
            processNarration?: string | null;
            llmPromptInput?: string | null;
            windowStartAt?: string | null;
            heartbeatIntervalHours?: number | null;
            steps: Array<{
                id?: string;
                title: string;
                description?: string | null;
                actorType: 'HUMAN' | 'AGENT' | 'MIXED';
                actorRole?: 'DOER' | 'REVIEWER' | null;
                candidateKind?: 'AI_AGENT' | 'CUSTOM_COMPATIBLE' | 'EXTERNAL' | null;
                stepMode: 'EXECUTE' | 'REVIEW' | 'APPROVAL' | 'HANDOFF';
                metadata?: {
                    plannedUserId?: string | null;
                    executionPattern?: 'SEQUENTIAL' | 'PARALLEL' | null;
                    dependsOnStepId?: string | null;
                    delegationNotes?: string | null;
                    [key: string]: unknown;
                } | null;
                sipoc?: StepSipoc | null;
            }>;
        },
    ) {
        const task = await prisma.task.findFirst({
            where: { id: taskId, orgId },
        });

        if (!task) {
            throw new AppError('Task not found', 404);
        }

        const isParticipant =
            task.assignedTo === actor.userId ||
            task.createdById === actor.userId ||
            isEffectiveReviewer(task, actor);
        const allowed = actor.role === 'ADMIN' || isParticipant;
        if (!allowed) {
            throw new AppError('Only a task participant or Admin can configure the task sequence', 403);
        }

        const unassignedReviewerStep = input.steps.find((step) =>
            step.actorRole === 'REVIEWER' &&
            step.actorType === 'HUMAN' &&
            !step.candidateKind &&
            !step.metadata?.plannedUserId
        );
        if (unassignedReviewerStep) {
            throw new AppError('Assign a reviewer on every human reviewer step before saving the workflow.', 400);
        }

        const taskReminderData: { windowStartAt?: Date | null; heartbeatIntervalHours?: number | null } = {};
        if (input.windowStartAt !== undefined) {
            taskReminderData.windowStartAt = input.windowStartAt ? new Date(input.windowStartAt) : null;
        }
        if (input.heartbeatIntervalHours !== undefined) {
            taskReminderData.heartbeatIntervalHours = input.heartbeatIntervalHours ?? null;
        }
        if (Object.keys(taskReminderData).length > 0) {
            await prisma.task.update({
                where: { id: taskId },
                data: taskReminderData,
            });
        }

        const stepsWithAcceptanceContracts = input.steps.map((step) => {
            const metadata = step.metadata ?? {};
            if (metadata.acceptanceContract) return step;
            const outputs = step.sipoc?.outputs
                .filter((output) => typeof output === 'string' && output.trim().length > 0)
                .map((output, index) => ({
                    id: `output-${index + 1}`,
                    description: output.trim(),
                })) ?? [];
            return {
                ...step,
                metadata: {
                    ...metadata,
                    acceptanceContract: {
                        schemaVersion: 1,
                        criteria: outputs.length > 0
                            ? outputs
                            : [{ id: 'step-result', description: `Verifiable result for ${step.title}` }],
                    },
                },
            };
        });

        const sequence = await this.taskSequence.saveTaskSequence({
            orgId,
            taskId,
            title: input.title,
            description: input.description,
            processNarration: input.processNarration,
            llmPromptInput: input.llmPromptInput,
            steps: stepsWithAcceptanceContracts,
        });

        const isAutonomous = (task as any).agentAuthorityMode === 'AUTONOMOUS';
        if (!isAutonomous && sequence?.id) {
            await prisma.taskSequence.update({
                where: { id: sequence.id },
                data: { status: 'PUBLISHED' },
            });
        }

        if (sequence?.steps?.length) {
            const authorDid = await prisma.user.findUnique({
                where: { id: actor.userId },
                select: { did: true },
            }).then(u => u?.did ?? null).catch(() => null);

            for (const savedStep of sequence.steps as any[]) {
                const inputStep = input.steps.find(s => s.title === savedStep.title);
                if (inputStep?.sipoc) {
                    StepSipocService.logDesignTime(savedStep.id, inputStep.sipoc, {
                        orgId,
                        taskId,
                        authorDid,
                    }).catch(err =>
                        console.warn('[SIPOC] Design-time log failed (non-fatal):', err),
                    );
                }
            }
        }

        const humanReviewerPlannedIds = [
            ...new Set(
                input.steps
                    .filter(s => s.actorType === 'HUMAN' && s.actorRole === 'REVIEWER' && s.metadata?.plannedUserId)
                    .map(s => s.metadata!.plannedUserId as string),
            ),
        ];

        if (humanReviewerPlannedIds.length > 0) {
            if (humanReviewerPlannedIds.length === 1) {
                const plannedReviewerId = humanReviewerPlannedIds[0];
                if (task.reviewerId !== plannedReviewerId) {
                    await prisma.task.update({
                        where: { id: taskId },
                        data: { reviewerId: plannedReviewerId },
                    });
                    await NotificationService.notifyStepReviewerAssigned({
                        orgId,
                        taskId,
                        taskTitle: task.title,
                        reviewerUserIds: [plannedReviewerId],
                    });
                }
            } else {
                await NotificationService.notifyStepReviewerAssigned({
                    orgId,
                    taskId,
                    taskTitle: task.title,
                    reviewerUserIds: humanReviewerPlannedIds,
                });
            }
        }

        await recordAudit(actor.userId, 'TASK_SEQUENCE_CONFIGURED', taskId, {
            sequenceId: sequence?.id || null,
            stepCount: input.steps.length,
        });

        {
            const seqPayload = {
                taskId,
                sequenceId: sequence?.id || null,
                stepCount: input.steps.length,
                timestamp: new Date().toISOString(),
            };
            const parties = new Set([
                task.createdById,
                task.assignedTo,
                task.reviewerId,
                actor.userId,
            ].filter(Boolean) as string[]);
            for (const uid of parties) emitToUser(uid, 'TASK_SEQUENCE_CONFIGURED', seqPayload);
        }

        return sequence;
    }

    static async confirmTaskSequence(
        orgId: string,
        actor: { userId: string; role: string },
        taskId: string,
    ) {
        const task = await prisma.task.findFirst({
            where: { id: taskId, orgId },
            select: { id: true, orgId: true, assignedTo: true, reviewerId: true, createdById: true, sequenceId: true },
        });
        if (!task) throw new AppError('Task not found', 404);

        const isParticipant = task.assignedTo === actor.userId || task.createdById === actor.userId;
        if (actor.role !== 'ADMIN' && !isParticipant) {
            throw new AppError('Only a task participant or Admin can confirm the task flow', 403);
        }

        const sequenceId = task.sequenceId;
        if (!sequenceId) throw new AppError('No flow has been saved for this task yet', 400);

        const sequence = await prisma.taskSequence.findUnique({
            where: { id: sequenceId },
            include: { steps: { orderBy: { orderIndex: 'asc' } } },
        });
        if (!sequence) throw new AppError('Flow not found', 404);
        if (sequence.steps.length === 0) throw new AppError('Flow must have at least one step before confirming', 400);

        const unboundReviewerStep = sequence.steps.find((step: any) =>
            step.actorRole === 'REVIEWER'
            && step.actorType === 'HUMAN'
            && !(step.metadata as any)?.plannedUserId
            && !task.reviewerId,
        );
        if (unboundReviewerStep) {
            throw new AppError(
                `Select a reviewer for step "${unboundReviewerStep.title}" before confirming the flow`,
                400,
            );
        }

        await prisma.taskSequence.update({
            where: { id: sequenceId },
            data: { status: 'PUBLISHED' },
        });

        await recordAudit(actor.userId, 'TASK_SEQUENCE_CONFIRMED', taskId, {
            sequenceId,
            stepCount: sequence.steps.length,
            confirmedAt: new Date().toISOString(),
        });

        return { confirmed: true, sequenceId, stepCount: sequence.steps.length };
    }
}
