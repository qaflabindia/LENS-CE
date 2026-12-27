import prisma from '../../lib/prisma.js';
import { emitToUser } from '../../lib/socket.js';
import { AppError } from '../../lib/app-error.js';
import { NotificationService } from '../notification.service.js';
import { EmailService } from '../email.service.js';
import { TaskSequenceService } from '../task-sequence.service.js';
import { TaskSequenceOpsService } from './task-sequence-ops.service.js';
import { TaskCursorService } from './task-cursor.service.js';
import { TaskService } from '../task.service.js';
import { suspendTaskExecution, recordAudit, notifyUser } from './task-common-helpers.js';

export class TaskStatusService {
    private static taskSequence = new TaskSequenceService(prisma);

    static deriveQueueState(nextStatus: string, previousStatus?: string | null) {
        if (nextStatus === 'COMPLETED') return 'COMPLETED';
        if (nextStatus === 'PENDING_REVIEW' || nextStatus === 'REVIEW') return 'IN_REVIEW';
        if (nextStatus === 'ON_HOLD') return 'ON_HOLD';
        if (nextStatus === 'CANCELLED') return 'CANCELLED';
        if (nextStatus === 'IN_PROGRESS') {
            if (previousStatus === 'PENDING_REVIEW' || previousStatus === 'REVIEW') return 'REWORK';
            return 'PICKED_UP';
        }
        return 'ASSIGNEE_QUEUE';
    }

    static async getWorkflowSubmissionState(orgId: string, taskId: string) {
        const run = await prisma.taskRun.findFirst({
            where: { orgId, taskId },
            include: {
                stepExecutions: {
                    include: { sequenceStep: true },
                    orderBy: { createdAt: 'asc' },
                },
            },
            orderBy: { createdAt: 'desc' },
        });

        const steps = run?.stepExecutions || [];
        const terminalSuccess = new Set(['COMPLETED', 'SKIPPED']);
        const reviewerSteps = steps.filter((step: any) => step.sequenceStep?.actorRole === 'REVIEWER');
        return {
            hasRunSteps: steps.length > 0,
            allStepsComplete: steps.length > 0 && steps.every((step: any) => terminalSuccess.has(step.status)),
            hasAssignedReviewerStep: reviewerSteps.some((step: any) => Boolean(step.selectedUserId)),
            assignedReviewerId: reviewerSteps.find((step: any) => !terminalSuccess.has(step.status) && step.selectedUserId)?.selectedUserId
                || reviewerSteps.find((step: any) => step.selectedUserId)?.selectedUserId
                || null,
            reviewerSteps,
        };
    }

    static async bindReviewerStep(
        stepExecution: { id: string; selectedUserId: string | null },
        fallbackReviewerId?: string | null,
    ): Promise<string | null> {
        const reviewerId = stepExecution.selectedUserId || fallbackReviewerId || null;
        if (reviewerId && !stepExecution.selectedUserId) {
            await prisma.taskRunStepExecution.update({
                where: { id: stepExecution.id },
                data: { selectedUserId: reviewerId },
            });
        }
        return reviewerId;
    }

    static async syncTaskStatusWithRun(orgId: string, taskId: string, runId?: string | null) {
        const run = await prisma.taskRun.findFirst({
            where: {
                orgId,
                taskId,
                ...(runId ? { id: runId } : {}),
            },
            include: {
                stepExecutions: {
                    include: { sequenceStep: true },
                    orderBy: { createdAt: 'asc' },
                },
            },
            orderBy: { createdAt: 'desc' },
        });

        if (!run) {
            return prisma.task.findFirst({
                where: { id: taskId, orgId },
                include: { organization: true, assignee: true, reviewer: true },
            });
        }

        const readiness = await this.taskSequence.reconcileRunStepReadiness(run.id);
        const refreshedSteps = await prisma.taskRunStepExecution.findMany({
            where: { runId: run.id },
            include: { sequenceStep: true },
            orderBy: { createdAt: 'asc' },
        });
        const activeStep = refreshedSteps.find((step: any) => step.status === 'ACTIVE')
            || refreshedSteps.find((step: any) => step.status === 'READY')
            || null;

        const updateData: any = {};
        if (readiness.allTerminalSuccess) {
            const completedAt = new Date();
            await prisma.taskRun.update({
                where: { id: run.id },
                data: {
                    status: 'COMPLETED',
                    completedAt: run.completedAt || completedAt,
                },
            });

            const taskRow = await prisma.task.findUnique({
                where: { id: taskId },
                select: { status: true },
            });

            if (taskRow?.status === 'COMPLETED') {
                updateData.status = 'COMPLETED';
                updateData.queueState = this.deriveQueueState('COMPLETED', null);
                updateData.completedAt = completedAt;
            } else {
                updateData.status = 'IN_PROGRESS';
                updateData.queueState = 'PICKED_UP';
                updateData.completedAt = null;
            }
        } else if (activeStep?.sequenceStep?.actorRole === 'REVIEWER') {
            const taskRow = await prisma.task.findUnique({
                where: { id: taskId },
                select: { reviewerId: true },
            });
            const reviewerId = await this.bindReviewerStep(activeStep, taskRow?.reviewerId);
            if (reviewerId) {
                updateData.status = 'PENDING_REVIEW';
                updateData.queueState = 'IN_REVIEW';
                updateData.completedAt = null;
                updateData.reviewerId = reviewerId;
            }
        } else if (activeStep?.sequenceStep?.actorRole === 'DOER') {
            updateData.status = 'IN_PROGRESS';
            updateData.queueState = 'PICKED_UP';
            updateData.completedAt = null;
            if (activeStep.selectedUserId) updateData.assignedTo = activeStep.selectedUserId;
        }

        if (Object.keys(updateData).length > 0) {
            return prisma.task.update({
                where: { id: taskId },
                data: updateData,
                include: { organization: true, assignee: true, reviewer: true },
            });
        }

        return prisma.task.findFirst({
            where: { id: taskId, orgId },
            include: { organization: true, assignee: true, reviewer: true },
        });
    }

    static async updateStatus(orgId: string, role: string, userId: string, userName: string, taskId: string, data: any) {
        const { status, actualHours, actualQty, errorQty, errorType, narration, holdReason } = data;

        const task = await prisma.task.findFirst({
            where: { id: taskId, orgId }
        });

        if (!task) throw new Error('Task not found');

        const updateData: any = { status };
        updateData.queueState = this.deriveQueueState(status, task.status);

        const isClientOwner = role === 'CLIENT' && task.createdById === userId;
        const isAssignedDoer = role === 'DOER' && task.assignedTo === userId;
        const isAssignedReviewer = role === 'REVIEWER' && task.reviewerId === userId;
        const isAdmin = role === 'ADMIN';

        if (!isClientOwner && !isAssignedDoer && !isAssignedReviewer && !isAdmin) {
            throw new AppError('You do not have permission to change this task', 403);
        }

        if ((role === 'DOER' || isAdmin) && status === 'IN_PROGRESS') {
            await TaskSequenceOpsService.requireConfiguredSteps(orgId, taskId, task as any);
            updateData.assignedTo = task.assignedTo || userId;
            updateData.holdReason = null;
        } else if ((role === 'DOER' || isAdmin) && status === 'PENDING_REVIEW') {
            const workflowState = await this.getWorkflowSubmissionState(orgId, taskId);
            if (!workflowState.hasRunSteps) {
                throw new AppError('Add workflow steps before submitting for review.', 409);
            }
            if (!workflowState.hasAssignedReviewerStep) {
                throw new AppError('Add an assigned reviewer step before submitting for review.', 409);
            }
            if (workflowState.allStepsComplete) {
                throw new AppError('All workflow steps are complete. Submit final results instead of review.', 409);
            }
            updateData.reviewerId = workflowState.assignedReviewerId;
            updateData.actualHours = actualHours;
            updateData.actualQty = actualQty;
            if (narration) updateData.narration = narration;
            if (errorType) {
                updateData.errorType = errorType;
                if (actualQty && task.standardQty && actualQty !== task.standardQty && !errorType) {
                    throw new Error('Error type required for variance');
                }
                if (typeof errorQty === 'number' && errorQty > 0) updateData.errorQty = errorQty;
            } else if (actualQty && task.standardQty && actualQty !== task.standardQty) {
                throw new Error('Error type required for variance');
            }
            updateData.holdReason = null;
        } else if (role === 'DOER' && status === 'COMPLETED') {
            const workflowState = await this.getWorkflowSubmissionState(orgId, taskId);
            if (!workflowState.hasRunSteps) {
                throw new AppError('Add workflow steps before capturing final results.', 409);
            }
            if (!workflowState.allStepsComplete) {
                throw new AppError('Complete every workflow step before capturing final results', 409);
            }
            updateData.actualHours = actualHours;
            updateData.actualQty = actualQty;
            if (narration) updateData.narration = narration;
            if (errorType) {
                updateData.errorType = errorType;
                if (typeof errorQty === 'number' && errorQty > 0) updateData.errorQty = errorQty;
            } else if (actualQty && task.standardQty && actualQty !== task.standardQty) {
                throw new Error('Error type required for variance');
            }
            updateData.completedAt = new Date();
            updateData.holdReason = null;
        } else if ((role === 'REVIEWER' || isAdmin) && status === 'COMPLETED') {
            updateData.reviewerId = task.reviewerId || userId;
            updateData.completedAt = new Date();
            updateData.holdReason = null;
        } else if ((isClientOwner || isAssignedReviewer || isAdmin) && status === 'ON_HOLD') {
            if (!holdReason) {
                throw new AppError('Hold reason is required', 400);
            }
            updateData.holdReason = holdReason;
        } else if ((isClientOwner || isAssignedReviewer || isAdmin) && status === 'CANCELLED') {
            updateData.completedAt = null;
        } else if ((isClientOwner || isAssignedReviewer || isAdmin) && status === 'PENDING') {
            updateData.completedAt = null;
            updateData.holdReason = null;
        } else if (!isAdmin) {
            throw new AppError('This status transition is not allowed for your role', 403);
        }

        if (status === 'ON_HOLD' || status === 'CANCELLED') {
            await suspendTaskExecution(
                orgId,
                taskId,
                status === 'ON_HOLD'
                    ? `Task placed on hold by ${userName}: ${holdReason || 'No reason provided'}`
                    : `Task cancelled by ${userName}`,
            );
        }

        if (status === 'PENDING' && ['COMPLETED', 'CANCELLED', 'ON_HOLD'].includes(task.status)) {
            updateData.narration = [task.narration, narration || `Reopened by ${userName}`].filter(Boolean).join('\n\n');
        }

        if (status === 'IN_PROGRESS' && !task.pickedUpAt) {
            updateData.pickedUpAt = new Date();
            updateData.pickedUpById = userId;
        }

        if (status === 'PENDING' && task.status !== 'PENDING') {
            updateData.pickedUpAt = null;
            updateData.pickedUpById = null;
        }

        if (role === 'DOER') {
            if (status === 'IN_PROGRESS') {
                updateData.assignedTo = userId;
            }
        }

        let updatedTask = await prisma.task.update({
            where: { id: taskId },
            data: updateData,
            include: { organization: true, assignee: true, reviewer: true }
        });

        if ((role === 'DOER' || isAdmin) && status === 'IN_PROGRESS') {
            const effectiveSequenceId = await TaskSequenceOpsService.resolveEffectiveSequenceId(orgId, task as any);

            if (effectiveSequenceId) {
                updatedTask = await TaskCursorService.advanceWorkflowCursor(orgId, taskId, userId) || updatedTask;
            }
        }

        if (status === 'IN_PROGRESS' && task.status !== 'IN_PROGRESS') {
            const pickedBy = [updatedTask.assignee?.firstName, updatedTask.assignee?.lastName]
                .filter(Boolean)
                .join(' ')
                .trim()
                || updatedTask.assignee?.email
                || userName
                || 'Doer';
            await NotificationService.notifyPickedUp({
                orgId,
                taskId,
                taskTitle: task.title,
                pickedByLabel: pickedBy,
                notifyUserIds: [task.createdById, task.reviewerId],
            });
            if (updatedTask.reviewer?.email) {
                EmailService.sendPickedUpEmail(updatedTask.reviewer.email, task.title, taskId, pickedBy).catch(() => {});
            }
            const pickupStakeholders = new Set<string>(
                [updatedTask.assignedTo, updatedTask.reviewerId, updatedTask.createdById, userId]
                    .filter(Boolean) as string[],
            );
            for (const uid of pickupStakeholders) {
                emitToUser(uid, 'TASK_UPDATED', updatedTask);
            }
        }

        if ((role === 'DOER' || isAdmin) && status === 'PENDING_REVIEW') {
            await TaskService.progressRunStepForTask(orgId, taskId, 'DOER', 'SUBMIT', {
                selectedUserId: task.assignedTo || userId,
                selectedMode: 'HUMAN',
                outputSummary: narration || null,
            });
            const effectiveSeqId = await TaskSequenceOpsService.resolveEffectiveSequenceId(orgId, task as any);
            if (effectiveSeqId) {
                updatedTask = await TaskCursorService.advanceWorkflowCursor(orgId, taskId, userId) || updatedTask;
            }
        }

        if (role === 'REVIEWER' && status === 'COMPLETED') {
            await TaskService.progressRunStepForTask(orgId, taskId, 'REVIEWER', 'APPROVE', {
                selectedUserId: userId,
                selectedMode: 'HUMAN',
            });
            updatedTask = await this.syncTaskStatusWithRun(orgId, taskId) as any;
        }

        if (role === 'DOER' && status === 'COMPLETED') {
            await recordAudit(userId, 'TASK_RESULT_CAPTURED', taskId, {
                status,
                actualHours,
                actualQty,
                narration: updateData.narration || narration || null,
            });
        }

        if (status === 'ON_HOLD') {
            await recordAudit(userId, 'TASK_ON_HOLD', taskId, {
                holdReason,
                status,
            });
        } else if (status === 'CANCELLED') {
            await recordAudit(userId, 'TASK_CANCELLED', taskId, {
                status,
            });
        } else if (status === 'PENDING' && ['COMPLETED', 'CANCELLED', 'ON_HOLD'].includes(task.status)) {
            await recordAudit(userId, 'TASK_REOPENED', taskId, {
                status,
                narration: updateData.narration || narration || null,
            });
        }

        const taskStakeholders = new Set<string>(
            [updatedTask.assignedTo, updatedTask.reviewerId, updatedTask.createdById, userId]
                .filter(Boolean) as string[],
        );
        for (const uid of taskStakeholders) {
            emitToUser(uid, 'TASK_UPDATED', updatedTask);
        }

        if (updatedTask.status === 'PENDING_REVIEW') {
            const submittedByLabel = userName || updatedTask.assignee?.email || 'Doer';
            if (updatedTask.reviewerId) {
                await notifyUser(orgId, updatedTask.reviewerId, taskId, 'REVIEW_REQUESTED', `Mission ${task.title} submitted by ${userName}`);
                if (updatedTask.reviewer?.email) {
                    EmailService.sendSubmittedForReviewEmail(updatedTask.reviewer.email, task.title, taskId, submittedByLabel).catch(() => {});
                }
            }
        } else if (updatedTask.status === 'COMPLETED') {
            const reviewerLabel = [updatedTask.reviewer?.firstName, updatedTask.reviewer?.lastName].filter(Boolean).join(' ').trim()
                || updatedTask.reviewer?.email
                || userName
                || 'Reviewer';
            const requestor = task.createdById
                ? await prisma.user.findFirst({ where: { id: task.createdById, orgId }, select: { id: true, email: true } })
                : null;
            if (requestor) {
                await notifyUser(orgId, requestor.id, taskId, 'TASK_COMPLETED', `Mission ${task.title} completed successfully. Results captured.`);
                EmailService.sendReleasedToClientEmail(requestor.email, task.title, taskId).catch(() => {});
            }
            if (task.assignedTo) {
                await notifyUser(orgId, task.assignedTo, taskId, 'TASK_COMPLETED', `Mission ${task.title} completed.`);
                if (updatedTask.assignee?.email) {
                    EmailService.sendReviewCompleteEmail(updatedTask.assignee.email, task.title, taskId, reviewerLabel).catch(() => {});
                }
            }
        } else if (updatedTask.status === 'IN_PROGRESS' && status === 'COMPLETED' && updatedTask.assignedTo) {
            await notifyUser(orgId, updatedTask.assignedTo, taskId, 'TASK_ASSIGNED', `Mission ${task.title} is ready for the next execution step.`);
        } else if (updatedTask.status === 'ON_HOLD') {
            const notifyTargets = new Set<string>([task.createdById, task.assignedTo, task.reviewerId].filter(Boolean) as string[]);
            for (const targetId of notifyTargets) {
                await notifyUser(orgId, targetId, taskId, 'TASK_ON_HOLD', `Mission ${task.title} is on hold. ${holdReason || ''}`.trim());
            }
        } else if (updatedTask.status === 'PENDING' && ['COMPLETED', 'CANCELLED', 'ON_HOLD'].includes(task.status)) {
            const notifyTargets = new Set<string>([task.createdById, task.assignedTo, task.reviewerId].filter(Boolean) as string[]);
            for (const targetId of notifyTargets) {
                await notifyUser(orgId, targetId, taskId, 'TASK_REOPENED', `Mission ${task.title} has been reopened.`);
            }
        }

        return updatedTask;
    }

    static async batchUpdateStatus(orgId: string, userId: string, ids: string[], status: any) {
        const result = await prisma.$transaction(async (tx) => {
            const updatedIds: string[] = [];
            for (const id of ids) {
                const updateResult = await tx.task.updateMany({
                    where: { id, orgId },
                    data: {
                        status: status as any,
                        queueState: status === 'IN_PROGRESS' ? 'REWORK' : this.deriveQueueState(status as string),
                        reviewerId: status === 'COMPLETED' ? userId : undefined,
                        completedAt: status === 'COMPLETED' ? new Date() : undefined
                    },
                });
                if (updateResult.count > 0) {
                    updatedIds.push(id);
                }
            }
            return tx.task.findMany({
                where: { id: { in: updatedIds }, orgId },
                include: { assignee: true }
            });
        });

        for (const task of result) {
            if (status === 'COMPLETED' && task.assignedTo) {
                await notifyUser(task.orgId, task.assignedTo, task.id, 'TASK_COMPLETED', `Mission ${task.title} approved in batch.`);
                emitToUser(task.assignedTo, 'TASK_UPDATED', task);
            }
            if (status === 'IN_PROGRESS' && task.assignedTo) {
                await notifyUser(task.orgId, task.assignedTo, task.id, 'TASK_FEEDBACK', `Mission ${task.title} requires rework and has been returned from review.`);
                emitToUser(task.assignedTo, 'TASK_UPDATED', task);
            }
        }

        return result;
    }
}
