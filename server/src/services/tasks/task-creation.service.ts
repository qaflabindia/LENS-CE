import prisma from '../../lib/prisma.js';
import { emitToUser } from '../../lib/socket.js';
import { SchedulerService } from '../scheduler.service.js';
import { AppError } from '../../lib/app-error.js';
import { TeamResolverService } from '../team-resolver.service.js';
import { TeamService } from '../team.service.js';
import { NotificationService } from '../notification.service.js';
import { EmailService } from '../email.service.js';
import { resetTaskAgentConversations } from '../agent-conversation.service.js';
import { randomUUID } from 'node:crypto';
import type { TaskActor } from './task-types.js';
import type { AgentLoopProgressState, ConversationMessage } from '../../agents/types.js';
import {
    normalizeOptionalText,
    recordAudit,
    getTaskForScopedAction,
    canManageTask,
    notifyUser,
} from './task-common-helpers.js';

export class TaskCreationService {
    static async ensureDefaultProject(orgId: string): Promise<string> {
        const existing = await prisma.project.findFirst({
            where: { orgId, name: 'General' },
            select: { id: true },
        });
        if (existing) return existing.id;
        const created = await prisma.project.create({
            data: { orgId, name: 'General', description: 'Default project for unassigned work.' },
            select: { id: true },
        });
        return created.id;
    }

    static async createRequest(orgId: string, userId: string, data: any) {
        if (data.frequency) {
            return await SchedulerService.createSchedule({
                orgId,
                projectId: data.projectId || await this.ensureDefaultProject(orgId),
                title: data.title,
                description: data.description,
                narration: data.narration,
                type: data.type || 'ADHOC',
                priority: data.priority || 'MEDIUM',
                standardQty: data.standardQty || 1,
                standardTime: data.standardTime || 60,
                frequency: data.frequency,
                startDate: data.scheduledDate || new Date().toISOString(),
                endDate: data.endDate || new Date(Date.now() + 31536000000).toISOString(),
                assignedTo: data.assignedTo,
                dueTime: data.dueTime,
                createdById: userId
            });
        }

        let teamId = data.teamId || null;

        if (data.assignedTo) {
            const resolution = await TeamResolverService.resolveAssignmentContext(prisma as any, {
                orgId,
                assignedTo: data.assignedTo,
            });
            teamId = resolution.teamId || teamId;
        }
        if (!teamId) {
            teamId = await TeamService.ensureGeneralOpsTeam(orgId);
        }

        const taskId = randomUUID();
        const task = await prisma.task.create({
            data: {
                ...data,
                id: taskId,
                originTaskId: taskId,
                orgId,
                projectId: data.projectId || await this.ensureDefaultProject(orgId),
                teamId,
                reviewerId: null,
                status: 'PENDING',
                queueState: 'ASSIGNEE_QUEUE',
                scheduledDate: data.scheduledDate ? new Date(data.scheduledDate) : new Date(),
                dueDate: data.dueDate ? new Date(data.dueDate) : null,
                assignedTo: data.assignedTo || null,
                createdById: userId
            },
        });

        if (task.createdById) emitToUser(task.createdById, 'TASK_CREATED', task);

        if (task.assignedTo) {
            emitToUser(task.assignedTo, 'TASK_CREATED', task);
            await NotificationService.notifyFirstAssignment({
                orgId: task.orgId,
                taskId: task.id,
                taskTitle: task.title,
                assigneeUserId: task.assignedTo,
                dueDate: task.dueDate,
            });
            const assignee = await prisma.user.findUnique({
                where: { id: task.assignedTo },
                select: { email: true },
            });
            if (assignee?.email) {
                EmailService.sendMissionAssignedEmail(assignee.email, task.title, task.id, 'doer', task.dueDate).catch(() => {});
            }
        }

        return task;
    }

    static async createBulkRequests(orgId: string, userId: string, tasks: any[]) {
        return prisma.$transaction(async (tx) => {
            const createdTasks = [];

            for (const data of tasks) {
                let teamId = data.teamId || null;

                if (data.assignedTo) {
                    const resolution = await TeamResolverService.resolveAssignmentContext(tx as any, {
                        orgId,
                        assignedTo: data.assignedTo,
                    });
                    teamId = resolution.teamId || teamId;
                }
                if (!teamId) {
                    teamId = await TeamService.ensureGeneralOpsTeam(orgId);
                }

                const taskId = randomUUID();
                const task = await tx.task.create({
                    data: {
                        id: taskId,
                        orgId,
                        title: data.title,
                        description: data.description,
                        narration: data.narration,
                        type: data.type || 'PROJECT',
                        priority: data.priority || 'MEDIUM',
                        projectId: data.projectId || await this.ensureDefaultProject(orgId),
                        teamId,
                        reviewerId: null,
                        status: 'PENDING',
                        queueState: 'ASSIGNEE_QUEUE',
                        standardQty: data.standardQty || 1,
                        standardTime: data.standardTime || 60,
                        scheduledDate: data.scheduledDate ? new Date(data.scheduledDate) : new Date(),
                        dueDate: data.dueDate ? new Date(data.dueDate) : null,
                        assignedTo: data.assignedTo || null,
                        createdById: userId,
                        originTaskId: taskId,
                    }
                });
                createdTasks.push(task);
            }

            return createdTasks;
        }).then(async (tasks) => {
            for (const task of tasks) {
                if (task.assignedTo) {
                    emitToUser(task.assignedTo, 'TASK_CREATED', task);
                    await NotificationService.notifyFirstAssignment({
                        orgId,
                        taskId: task.id,
                        taskTitle: task.title,
                        assigneeUserId: task.assignedTo,
                        dueDate: task.dueDate,
                    });
                }
            }
            return tasks;
        });
    }

    static async redactTask(orgId: string, userId: string, role: string, taskId: string) {
        if (role !== 'CLIENT') {
            throw new AppError('Only the client who requested this task may redact it.', 403);
        }

        const task = await prisma.task.findUnique({
            where: { id: taskId },
            select: { id: true, orgId: true, createdById: true, status: true },
        });

        if (!task || task.orgId !== orgId) throw new AppError('Task not found.', 404);
        if (task.createdById !== userId) throw new AppError('Only the client who requested this task may redact it.', 403);
        if (task.status === 'COMPLETED') throw new AppError('A completed task cannot be redacted — work has already been delivered.', 409);

        await prisma.$transaction(async (tx) => {
            await (tx as any).task.updateMany({ where: { originTaskId: taskId }, data: { originTaskId: null } });

            await (tx as any).notification.deleteMany({ where: { taskId } });
            await (tx as any).timeLog.deleteMany({ where: { taskId } });
            await (tx as any).taskFeedback.deleteMany({ where: { taskId } });
            await (tx as any).workflowConversation.deleteMany({ where: { taskId } });

            const sessions = await (tx as any).agentSession.findMany({
                where: { taskId },
                select: { id: true, sessionKey: true },
            });
            const sessionIds = sessions.map((s: any) => s.id);
            const sessionKeys = sessions.map((s: any) => s.sessionKey);
            await (tx as any).agentEvent.deleteMany({ where: { agentSessionId: { in: sessionIds } } });
            await (tx as any).agentTurn.deleteMany({ where: { sessionKey: { in: sessionKeys } } });
            await (tx as any).agentSession.deleteMany({ where: { taskId } });

            await (tx as any).taskExecutionDelegation.deleteMany({ where: { taskId } });

            const runs = await (tx as any).taskRun.findMany({ where: { taskId }, select: { id: true } });
            const runIds = runs.map((r: any) => r.id);
            await (tx as any).taskRunStepExecution.deleteMany({ where: { runId: { in: runIds } } });
            await (tx as any).taskRun.deleteMany({ where: { taskId } });

            await (tx as any).gigContract.deleteMany({ where: { taskId } });
            await (tx as any).institutionalSettlement.deleteMany({ where: { taskId } });

            await (tx as any).taskSequence.updateMany({ where: { taskId }, data: { taskId: null } });

            await (tx as any).task.delete({ where: { id: taskId } });
        });
    }

    static async markTaskStale(orgId: string, userId: string, role: string, taskId: string, reason: string) {
        if (role !== 'ADMIN') {
            throw new AppError('Only admins can mark a task as stale.', 403);
        }

        const task = await prisma.task.findFirst({
            where: { id: taskId, orgId },
            select: { id: true, title: true, staleAt: true, createdById: true, assignedTo: true, reviewerId: true },
        });

        if (!task) {
            throw new AppError('Task not found', 404);
        }

        if (task.staleAt) {
            throw new AppError('Task is already marked stale.', 409);
        }

        const staleAt = new Date();
        const updatedTask = await prisma.task.update({
            where: { id: taskId },
            data: {
                staleAt,
                staleById: userId,
                staleReason: normalizeOptionalText(reason),
            },
            include: { organization: true, assignee: true, reviewer: true },
        });

        await recordAudit(userId, 'TASK_MARKED_STALE', taskId, {
            staleAt: staleAt.toISOString(),
            staleById: userId,
            reason: normalizeOptionalText(reason),
        });

        await prisma.notification.updateMany({
            where: { taskId },
            data: { isRead: true }
        });

        {
            const suppressPayload = {
                taskId,
                staleAt: staleAt.toISOString(),
                actorId: userId,
                timestamp: staleAt.toISOString(),
            };
            const parties = new Set([
                updatedTask.createdById,
                updatedTask.assignedTo,
                updatedTask.reviewerId,
                userId,
            ].filter(Boolean) as string[]);
            for (const uid of parties) emitToUser(uid, 'TASK_SUPPRESSED', suppressPayload);
        }

        return updatedTask;
    }

    static isCheckpointSummary(value: unknown): value is {
        conversationHistory: ConversationMessage[];
        progressState?: AgentLoopProgressState;
    } {
        if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
        const summary = value as { conversationHistory?: unknown };
        return Array.isArray(summary.conversationHistory);
    }

    static async resolveReopenContinuation(
        taskId: string,
    ): Promise<{
        sourceSessionId: string;
        messages: ConversationMessage[];
        progressState?: AgentLoopProgressState;
    } | null> {
        const reopenAudit = await prisma.auditLog.findFirst({
            where: {
                entityType: 'TASK',
                entityId: taskId,
                action: 'TASK_REOPENED',
            },
            orderBy: { timestamp: 'desc' },
        });
        const auditValue = reopenAudit?.newValue as Record<string, unknown> | null;
        if (auditValue?.continueFromCheckpoint !== true) return null;
        const reason = typeof auditValue.reason === 'string' ? auditValue.reason : 'No reason provided.';

        const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
        const checkpointSessions = await prisma.agentSession.findMany({
            where: {
                taskId,
                agentRole: 'DOER',
                startedAt: { gte: cutoff },
            },
            orderBy: { startedAt: 'desc' },
            take: 20,
            select: {
                id: true,
                summary: true,
            },
        });
        const checkpoint = checkpointSessions.find((session) => this.isCheckpointSummary(session.summary));
        if (!checkpoint || !this.isCheckpointSummary(checkpoint.summary)) return null;

        const resumeNotice: ConversationMessage = {
            role: 'user',
            content: [{
                type: 'text',
                text: `Task reopened by admin. Reason: ${reason}. Resume from prior context or restart cleanly if prior state is corrupt.`,
            }],
        };

        return {
            sourceSessionId: checkpoint.id,
            messages: [...checkpoint.summary.conversationHistory, resumeNotice],
            progressState: checkpoint.summary.progressState,
        };
    }

    static async reopenTask(
        orgId: string,
        actor: TaskActor,
        taskId: string,
        input: { reason: string; assignedTo?: string | null; reviewerId?: string | null; continueFromCheckpoint?: boolean },
    ) {
        const task = await getTaskForScopedAction(orgId, taskId);

        if (!canManageTask(task, actor)) {
            throw new AppError('Only the task client, assigned reviewer, or Admin can reopen this task', 403);
        }

        if (!['COMPLETED', 'CANCELLED', 'ON_HOLD'].includes(task.status)) {
            throw new AppError('Only completed, cancelled, or on-hold tasks can be reopened', 409);
        }

        const updatedTask = await prisma.task.update({
            where: { id: taskId },
            data: {
                status: 'PENDING',
                queueState: 'ASSIGNEE_QUEUE',
                completedAt: null,
                holdReason: null,
                pickedUpAt: null,
                pickedUpById: null,
                assignedTo: input.assignedTo ?? task.assignedTo,
                reviewerId: input.reviewerId ?? task.reviewerId,
                narration: [task.narration, `Reopened by ${actor.name || actor.role}: ${input.reason}`].filter(Boolean).join('\n\n'),
            },
            include: { organization: true, assignee: true, reviewer: true },
        });
        await resetTaskAgentConversations(taskId);

        await recordAudit(actor.userId, 'TASK_REOPENED', taskId, {
            reason: input.reason,
            status: 'PENDING',
            assignedTo: input.assignedTo ?? task.assignedTo,
            reviewerId: input.reviewerId ?? task.reviewerId,
            continueFromCheckpoint: input.continueFromCheckpoint === true,
        });

        const notifyTargets = new Set<string>(
            [updatedTask.createdById, updatedTask.assignedTo, updatedTask.reviewerId].filter(Boolean) as string[],
        );

        await Promise.all(
            [...notifyTargets].map(async (targetUserId) => {
                await notifyUser(orgId, targetUserId, taskId, 'TASK_REOPENED', `Mission ${task.title} has been reopened.`);
                emitToUser(targetUserId, 'TASK_UPDATED', updatedTask);
            }),
        );

        if (updatedTask.assignedTo) {
            await NotificationService.notifyQueueEntered({
                orgId,
                taskId,
                taskTitle: task.title,
                assigneeUserId: updatedTask.assignedTo,
            });
            await NotificationService.notifySequenceRequired({
                orgId,
                taskId,
                taskTitle: task.title,
                assigneeUserId: updatedTask.assignedTo,
                sequenceId: (updatedTask as any).sequenceId || null,
            });
        }

        return updatedTask;
    }
}
