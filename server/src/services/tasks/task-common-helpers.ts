import prisma from '../../lib/prisma.js';
import { emitToUser } from '../../lib/socket.js';
import { NotificationService } from '../notification.service.js';
import { EmailService } from '../email.service.js';
import { AppError } from '../../lib/app-error.js';
import type { AgentContext, TaskActor } from './task-types.js';

export async function notifyUser(orgId: string, userId: string, taskId: string | null, type: string, message: string) {
    try {
        const notification = await prisma.notification.create({
            data: {
                orgId,
                userId,
                taskId,
                type: type as any,
                message,
            }
        });

        // Emit real-time notification
        emitToUser(userId, 'notification', notification);
    } catch (e) {
        console.error('Failed to create notification:', e);
    }
}

export function normalizeOptionalText(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
}

export function resolveTaskTitle(task: { title?: string | null; id: string }) {
    return task.title || `Mission ${task.id}`;
}

export function resolveAgentActorLabel(agent: Pick<AgentContext, 'email' | 'role'>) {
    return agent.email || `LENS ${agent.role.toLowerCase()} agent`;
}

export async function notifyAgentPickup(task: any, updatedTask: any, agent: AgentContext) {
    if (task.status === 'IN_PROGRESS') return;

    const pickedByLabel = resolveAgentActorLabel(agent);
    await NotificationService.notifyPickedUp({
        orgId: agent.orgId,
        taskId: task.id,
        taskTitle: resolveTaskTitle(task),
        pickedByLabel,
        notifyUserIds: [task.createdById, task.reviewerId],
    });

    const targets = new Set<string>([task.createdById, task.reviewerId].filter(Boolean) as string[]);
    for (const targetId of targets) {
        emitToUser(targetId, 'TASK_UPDATED', updatedTask);
    }

    if (updatedTask.reviewer?.email) {
        EmailService.sendPickedUpEmail(
            updatedTask.reviewer.email,
            resolveTaskTitle(task),
            task.id,
            pickedByLabel,
        ).catch(() => {});
    }
}

export async function notifyAgentReviewRequested(task: any, updatedTask: any, agent: AgentContext) {
    const reviewerIds = new Set<string>();

    if (updatedTask.reviewerId || task.reviewerId) {
        reviewerIds.add(updatedTask.reviewerId || task.reviewerId);
    }

    const submittedByLabel = resolveAgentActorLabel(agent);
    const taskTitle = resolveTaskTitle(task);

    const reviewerUsers = await prisma.user.findMany({
        where: { id: { in: [...reviewerIds] } },
        select: { id: true, email: true },
    });
    const reviewerEmailMap = new Map(reviewerUsers.map((u) => [u.id, u.email]));

    for (const reviewerId of reviewerIds) {
        await notifyUser(
            agent.orgId,
            reviewerId,
            task.id,
            'REVIEW_REQUESTED',
            `Mission ${taskTitle} submitted by ${submittedByLabel}.`,
        );
        emitToUser(reviewerId, 'TASK_UPDATED', updatedTask);

        const email = reviewerEmailMap.get(reviewerId);
        if (email) {
            EmailService.sendSubmittedForReviewEmail(email, taskTitle, task.id, submittedByLabel).catch(() => {});
        }
    }
}

export async function notifyAgentApproval(task: any, updatedTask: any, agent: AgentContext) {
    const taskTitle = resolveTaskTitle(task);
    const reviewerLabel = resolveAgentActorLabel(agent);

    // Only the task's creator (the client who owns this task) is notified —
    // not all clients in the org.
    if (task.createdById) {
        const creator = await prisma.user.findUnique({
            where: { id: task.createdById },
            select: { id: true, email: true },
        });
        if (creator) {
            await notifyUser(
                agent.orgId,
                creator.id,
                task.id,
                'TASK_COMPLETED',
                `Mission ${taskTitle} authorized by ${reviewerLabel}.`,
            );
            emitToUser(creator.id, 'TASK_UPDATED', updatedTask);
            EmailService.sendReleasedToClientEmail(creator.email, taskTitle, task.id).catch(() => {});
        }
    }

    if (task.assignedTo) {
        await notifyUser(
            agent.orgId,
            task.assignedTo,
            task.id,
            'TASK_COMPLETED',
            `Mission ${taskTitle} approved by ${reviewerLabel}.`,
        );
        emitToUser(task.assignedTo, 'TASK_UPDATED', updatedTask);
        if (updatedTask.assignee?.email) {
            EmailService.sendReviewCompleteEmail(updatedTask.assignee.email, taskTitle, task.id, reviewerLabel).catch(() => {});
        }
    }
}

export async function notifyTaskCompletion(orgId: string, task: any, updatedTask: any, completedByLabel: string) {
    const taskTitle = resolveTaskTitle(task);
    const requestor = task.createdById
        ? await prisma.user.findFirst({ where: { id: task.createdById, orgId }, select: { id: true, email: true } })
        : null;

    if (requestor) {
        await notifyUser(orgId, requestor.id, task.id, 'TASK_COMPLETED', `Mission ${taskTitle} completed successfully. Results captured.`);
        emitToUser(requestor.id, 'TASK_UPDATED', updatedTask);
        EmailService.sendReleasedToClientEmail(requestor.email, taskTitle, task.id).catch(() => {});
    }

    if (task.assignedTo) {
        await notifyUser(orgId, task.assignedTo, task.id, 'TASK_COMPLETED', `Mission ${taskTitle} completed by ${completedByLabel}.`);
        emitToUser(task.assignedTo, 'TASK_UPDATED', updatedTask);
    }
}

export async function notifyAgentReworkRequested(task: any, updatedTask: any, agent: AgentContext, feedback?: string) {
    if (!task.assignedTo) return;

    const suffix = feedback ? ` Feedback: ${feedback}` : '';
    await notifyUser(
        agent.orgId,
        task.assignedTo,
        task.id,
        'TASK_FEEDBACK',
        `Mission ${resolveTaskTitle(task)} requires rework from ${resolveAgentActorLabel(agent)}.${suffix}`,
    );
    emitToUser(task.assignedTo, 'TASK_UPDATED', updatedTask);
}

export async function recordAudit(userId: string, action: string, taskId: string, newValue?: any) {
    await prisma.auditLog.create({
        data: {
            userId,
            action,
            entityType: 'TASK',
            entityId: taskId,
            newValue,
        }
    });
}

export async function getTaskForScopedAction(orgId: string, taskId: string) {
    const task = await prisma.task.findFirst({
        where: { id: taskId, orgId },
        include: {
            assignee: { select: { id: true, firstName: true, lastName: true, email: true, role: true } },
            reviewer: { select: { id: true, firstName: true, lastName: true, email: true, role: true } },
            feedbackEntries: {
                include: {
                    author: { select: { id: true, firstName: true, lastName: true, email: true, role: true } },
                },
                orderBy: { createdAt: 'asc' },
            },
        },
    });

    if (!task) {
        throw new AppError('Task not found', 404);
    }

    return task;
}

export function isEffectiveReviewer(task: any, actor: TaskActor): boolean {
    if (actor.role !== 'REVIEWER') return false;
    return task.reviewerId === actor.userId;
}

export function canViewOrParticipate(task: any, actor: TaskActor) {
    return actor.role === 'ADMIN'
        || task.createdById === actor.userId
        || task.assignedTo === actor.userId
        || isEffectiveReviewer(task, actor);
}

export function canManageTask(task: any, actor: TaskActor) {
    return actor.role === 'ADMIN'
        || (actor.role === 'CLIENT' && task.createdById === actor.userId)
        || isEffectiveReviewer(task, actor);
}

export async function findUserDid(userId?: string | null): Promise<{ did: string | null } | null> {
    if (!userId) return null;
    const userClient = prisma.user;
    if (!userClient?.findUnique) return null;
    return userClient.findUnique({ where: { id: userId }, select: { did: true } });
}

export async function getLastLedgerTxId(taskId: string): Promise<string> {
    const lastAudit = await prisma.auditLog.findFirst({
        where: { entityId: taskId, entityType: 'TASK' },
        orderBy: { timestamp: 'desc' }
    });
    return (lastAudit?.newValue as any)?.ledgerTxId || 'GENESIS';
}

export async function suspendTaskExecution(orgId: string, taskId: string, reason: string) {
    const activeRuns = await prisma.taskRun.findMany({
        where: {
            orgId,
            taskId,
            status: { in: ['PENDING', 'READY', 'RUNNING'] },
        },
        select: { id: true },
    });

    const runIds = activeRuns.map((run: any) => run.id);

    if (runIds.length) {
        await prisma.taskRunStepExecution.updateMany({
            where: {
                runId: { in: runIds },
                status: { in: ['PENDING', 'READY', 'ACTIVE', 'BLOCKED'] },
            },
            data: {
                status: 'SKIPPED',
                completedAt: new Date(),
                metadata: { suspensionReason: reason },
            },
        });

        await prisma.taskRun.updateMany({
            where: { id: { in: runIds } },
            data: {
                status: 'CANCELLED',
                completedAt: new Date(),
                metadata: { suspensionReason: reason },
            },
        });
    }

    await prisma.taskExecutionDelegation.updateMany({
        where: {
            taskId,
            orgId,
            status: { in: ['PENDING', 'ACTIVE'] },
        },
        data: {
            status: 'REVOKED',
            revokedAt: new Date(),
        },
    });

    await prisma.agentSession.updateMany({
        where: {
            taskId,
            status: 'RUNNING',
        },
        data: {
            status: 'STALE',
            endedAt: new Date(),
            errorMessage: reason,
        },
    });
}
