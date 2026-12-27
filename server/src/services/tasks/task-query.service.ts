import prisma from '../../lib/prisma.js';
import { AppError } from '../../lib/app-error.js';
import { canViewOrParticipate } from './task-common-helpers.js';
import { TaskSequenceOpsService } from './task-sequence-ops.service.js';

export class TaskQueryService {
    static async getTasks(orgId: string, role: string, userId: string, query: any) {
        const { start, end, type, status, queueState, includeStale, scope, limit, offset } = query;
        // Optional pagination for mobile progressive loading; absent params keep the
        // full-list contract the web client relies on.
        const take = Number.parseInt(limit, 10) > 0 ? Math.min(Number.parseInt(limit, 10), 500) : undefined;
        const skip = Number.parseInt(offset, 10) > 0 ? Number.parseInt(offset, 10) : undefined;
        const where: any = { orgId };
        const shouldIncludeStale = role === 'ADMIN' && includeStale === 'true';
        if (!shouldIncludeStale) {
            where.staleAt = null;
        }

        if (start || end) {
            where.scheduledDate = {
                gte: start ? new Date(start as string) : undefined,
                lte: end ? new Date(end as string) : undefined,
            };
        }

        if (type) where.type = type;
        if (status) where.status = status;
        if (queueState) where.queueState = queueState;

        if (role === 'DOER') {
            where.assignedTo = userId;
        } else if (role === 'CLIENT') {
            where.OR = [
                { createdById: userId },
                { assignedTo: userId } // In case they assign to themselves
            ];
        } else if (role === 'REVIEWER') {
            where.reviewerId = userId;
        } else if (role === 'ADMIN' && scope === 'mine') {
            where.OR = [
                { createdById: userId },
                { assignedTo: userId },
            ];
        }

        return prisma.task.findMany({
            where,
            ...(take ? { take } : {}),
            ...(skip ? { skip } : {}),
            include: {
                assignee: { select: { firstName: true, lastName: true, email: true } },
                reviewer: { select: { firstName: true, lastName: true, email: true } },
                team: { select: { id: true, name: true } },
                scheduleRequest: { select: { frequency: true, title: true, dueTime: true } },
                sequence: {
                    include: {
                        steps: {
                            orderBy: { orderIndex: 'asc' },
                        },
                    },
                },
                runs: {
                    include: {
                        stepExecutions: {
                            include: {
                                sequenceStep: true,
                            },
                            orderBy: { createdAt: 'asc' },
                        },
                    },
                    orderBy: { createdAt: 'desc' },
                },
                feedbackEntries: {
                    include: {
                        author: { select: { id: true, firstName: true, lastName: true, email: true, role: true } },
                    },
                    orderBy: { createdAt: 'asc' },
                },
            },
            // id tiebreaker keeps limit/offset pages stable across scheduledDate ties.
            orderBy: [{ scheduledDate: 'asc' }, { id: 'asc' }],
        });
    }

    static async getTaskDetail(orgId: string, actor: { userId: string; role: string }, taskId: string) {
        const task = await prisma.task.findFirst({
            where: { id: taskId, orgId },
            include: {
                assignee: { select: { id: true, firstName: true, lastName: true, email: true, role: true } },
                reviewer: { select: { id: true, firstName: true, lastName: true, email: true, role: true } },
                team: { select: { id: true, name: true } },
                scheduleRequest: { select: { id: true, frequency: true, title: true, dueTime: true } },
                sequence: {
                    include: {
                        steps: {
                            orderBy: { orderIndex: 'asc' },
                        },
                    },
                },
                runs: {
                    include: {
                        stepExecutions: {
                            include: {
                                sequenceStep: true,
                            },
                            orderBy: { createdAt: 'asc' },
                        },
                    },
                    orderBy: { createdAt: 'desc' },
                },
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

        if (task.staleAt && actor.role !== 'ADMIN') {
            throw new AppError('Task not found', 404);
        }

        if (!canViewOrParticipate(task, actor)) {
            throw new AppError('Only the task participants or Admin can inspect task detail', 403);
        }

        if (!task.sequence) {
            const effectiveSequenceId = await TaskSequenceOpsService.resolveEffectiveSequenceId(orgId, task);
            if (effectiveSequenceId) {
                const linkedSequence = await prisma.taskSequence.findUnique({
                    where: { id: effectiveSequenceId },
                    include: { steps: { orderBy: { orderIndex: 'asc' } } },
                });
                if (linkedSequence) {
                    task.sequence = linkedSequence;
                    task.sequenceId = linkedSequence.id;
                }
            } else {
                const linkedSequence = await prisma.taskSequence.findFirst({
                    where: { taskId: task.id },
                    include: { steps: { orderBy: { orderIndex: 'asc' } } },
                });
                if (linkedSequence) {
                    await prisma.task.update({
                        where: { id: task.id },
                        data: { sequenceId: linkedSequence.id },
                    });
                    task.sequence = linkedSequence;
                    task.sequenceId = linkedSequence.id;
                }
            }
        }

        return task;
    }

    static async getTeamMissions(orgId: string, teamId: string, caller: { userId: string; role: string }) {
        if (caller.role !== 'ADMIN') {
            const member = await prisma.teamMember.findFirst({
                where: { teamId, userId: caller.userId, leftAt: null },
                select: { id: true },
            });
            if (!member) {
                throw new AppError('You are not a member of this Cluster', 403);
            }
        }
        return prisma.task.findMany({
            where: { orgId, teamId, staleAt: null },
            include: {
                assignee: { select: { firstName: true, lastName: true, email: true } },
                reviewer: { select: { firstName: true, lastName: true, email: true } },
                team: { select: { id: true, name: true } },
            },
            orderBy: { scheduledDate: 'asc' },
        });
    }
}
