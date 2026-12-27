import prisma from '../../lib/prisma.js';
import { emitToUser } from '../../lib/socket.js';
import { AppError } from '../../lib/app-error.js';
import { NotificationService } from '../notification.service.js';
import type { TaskActor } from './task-types.js';
import {
    getTaskForScopedAction,
    canManageTask,
    suspendTaskExecution,
    recordAudit,
    notifyUser,
} from './task-common-helpers.js';

export class TaskAssignmentService {
    static async reassignTask(
        orgId: string,
        actor: TaskActor,
        taskId: string,
        input: { assignedTo: string; reviewerId?: string | null; reason: string },
    ) {
        const task = await getTaskForScopedAction(orgId, taskId);

        if (!canManageTask(task, actor)) {
            throw new AppError('Only the task client, assigned reviewer, or Admin can reassign this task', 403);
        }

        if (task.status === 'CANCELLED') {
            throw new AppError('Cancelled tasks must be reopened before reassignment', 409);
        }

        await suspendTaskExecution(orgId, taskId, `Task reassigned: ${input.reason}`);

        const updatedTask = await prisma.task.update({
            where: { id: taskId },
            data: {
                assignedTo: input.assignedTo,
                reviewerId: input.reviewerId ?? task.reviewerId,
                status: 'PENDING',
                queueState: 'ASSIGNEE_QUEUE',
                completedAt: null,
                holdReason: null,
                pickedUpAt: null,
                pickedUpById: null,
                narration: [task.narration, `Reassigned by ${actor.name || actor.role}: ${input.reason}`].filter(Boolean).join('\n\n'),
            },
            include: { organization: true, assignee: true, reviewer: true },
        });

        await recordAudit(actor.userId, 'TASK_REASSIGNED', taskId, {
            assignedTo: input.assignedTo,
            reviewerId: input.reviewerId ?? task.reviewerId,
            reason: input.reason,
            status: 'PENDING',
        });

        await notifyUser(orgId, input.assignedTo, taskId, 'TASK_REASSIGNED', `Mission ${task.title} has been reassigned to you.`);
        emitToUser(input.assignedTo, 'TASK_UPDATED', updatedTask);
        await NotificationService.notifyQueueEntered({
            orgId,
            taskId,
            taskTitle: task.title,
            assigneeUserId: input.assignedTo,
        });
        await NotificationService.notifySequenceRequired({
            orgId,
            taskId,
            taskTitle: task.title,
            assigneeUserId: input.assignedTo,
            sequenceId: (updatedTask as any).sequenceId || null,
        });

        if (task.assignedTo && task.assignedTo !== input.assignedTo) {
            await notifyUser(orgId, task.assignedTo, taskId, 'TASK_REASSIGNED', `Mission ${task.title} has been reassigned away from your queue.`);
            emitToUser(task.assignedTo, 'TASK_UPDATED', updatedTask);
        }

        // Notify creator and reviewer so their calendars/queues update in real-time.
        const parties = new Set([task.createdById, updatedTask.reviewerId].filter(Boolean) as string[]);
        parties.delete(input.assignedTo);
        if (task.assignedTo) parties.delete(task.assignedTo);
        for (const uid of parties) emitToUser(uid, 'TASK_UPDATED', updatedTask);

        return updatedTask;
    }

    static async reassignReviewer(
        orgId: string,
        actor: TaskActor,
        taskId: string,
        input: { reviewerId: string; reason: string },
    ) {
        const task = await getTaskForScopedAction(orgId, taskId);

        const canReassign =
            actor.role === 'ADMIN'
            || (actor.role === 'CLIENT' && task.createdById === actor.userId)
            || (actor.role === 'DOER' && task.assignedTo === actor.userId);

        if (!canReassign) {
            throw new AppError('Only the assigned doer, task client, or Admin can reassign the reviewer', 403);
        }

        if (task.status === 'COMPLETED' || task.status === 'CANCELLED') {
            throw new AppError('Cannot change reviewer on a completed or cancelled task', 409);
        }

        const newReviewer = await prisma.user.findFirst({
            where: { id: input.reviewerId, orgId, role: 'REVIEWER', isActive: true },
            select: { id: true, email: true, firstName: true, lastName: true },
        });
        if (!newReviewer) {
            throw new AppError('Reviewer not found or not eligible', 404);
        }

        // R6 — the reviewer must be an active Reviewer of THIS Mission's Cluster.
        // Narrow the selection boundary: no cross-cluster reviewer assignment.
        if (task.teamId) {
            const inTeam = await prisma.teamMember.findFirst({
                where: { teamId: task.teamId, userId: input.reviewerId, isReviewer: true, leftAt: null },
                select: { id: true },
            });
            if (!inTeam) {
                throw new AppError("Reviewer must be a Reviewer of this Mission's Cluster", 403);
            }
        }

        const updatedTask = await prisma.task.update({
            where: { id: taskId },
            data: {
                reviewerId: input.reviewerId,
                narration: [
                    task.narration,
                    `Reviewer reassigned by ${actor.name || actor.role}: ${input.reason}`,
                ].filter(Boolean).join('\n\n'),
            },
            include: { organization: true, assignee: true, reviewer: true },
        });

        await recordAudit(actor.userId, 'REVIEWER_REASSIGNED', taskId, {
            previousReviewerId: task.reviewerId,
            newReviewerId: input.reviewerId,
            reason: input.reason,
        });

        await notifyUser(orgId, input.reviewerId, taskId, 'REVIEW_REQUESTED', `You have been assigned as reviewer for: ${task.title}`);
        emitToUser(input.reviewerId, 'TASK_UPDATED', updatedTask);

        if (task.reviewerId && task.reviewerId !== input.reviewerId) {
            await notifyUser(orgId, task.reviewerId, taskId, 'TASK_UPDATED', `You have been removed as reviewer for: ${task.title}`);
            emitToUser(task.reviewerId, 'TASK_UPDATED', updatedTask);
        }

        // Notify creator and assignee so their views update in real-time.
        const rrParties = new Set([task.createdById, task.assignedTo].filter(Boolean) as string[]);
        rrParties.delete(input.reviewerId);
        if (task.reviewerId) rrParties.delete(task.reviewerId);
        for (const uid of rrParties) emitToUser(uid, 'TASK_UPDATED', updatedTask);

        return updatedTask;
    }
}
