import prisma from '../../lib/prisma.js';
import { emitToUser } from '../../lib/socket.js';
import { AppError } from '../../lib/app-error.js';
import { toolsetAvailability } from '../../agents/capabilities/toolset-availability.service.js';
import { taskCapabilityRegistry } from '../../agents/capabilities/capability.registry.js';
import type { TaskActor } from './task-types.js';
import {
    getTaskForScopedAction,
    canViewOrParticipate,
    notifyUser,
    recordAudit,
} from './task-common-helpers.js';

export class TaskFeedbackService {
    static async listTaskFeedback(orgId: string, actor: TaskActor, taskId: string) {
        const task = await getTaskForScopedAction(orgId, taskId);

        if (!canViewOrParticipate(task, actor)) {
            throw new AppError('Only the task participants or Admin can inspect task feedback', 403);
        }

        return task.feedbackEntries || [];
    }

    static async getTaskAgentOptions(orgId: string, actor: TaskActor, taskId: string) {
        const task = await getTaskForScopedAction(orgId, taskId);

        if (!canViewOrParticipate(task, actor)) {
            throw new AppError('Only the task participants or Admin can inspect task agent options', 403);
        }

        const providers = await prisma.agentProviderConfig.findMany({
            where: { orgId, enabled: true },
            orderBy: { providerKey: 'asc' }
        });

        const enabledToolsets = toolsetAvailability.listEnabled().map((t) => t.name);
        const allCapabilities = taskCapabilityRegistry.listAll().map((cap) => ({
            name: cap.name,
            toolset: cap.toolset,
            riskLevel: cap.riskLevel,
            allowedRoles: cap.allowedRoles,
            requires: cap.requires ?? null,
            available: !cap.requires?.toolsets?.some((ts) => !toolsetAvailability.isEnabled(ts)),
            fallbackFor: cap.fallbackFor ?? null,
        }));

        return {
            taskId,
            agentOptions: {
                agentConfigs: providers.map(p => ({
                    id: p.id,
                    name: `${p.providerKey} (${p.model})`,
                    baseUrl: 'in-process',
                    healthStatus: 'HEALTHY' as const,
                    provider: { kind: p.providerKey, model: p.model },
                    managed: true,
                })),
            },
            toolsetAvailability: {
                enabled: enabledToolsets,
                all: toolsetAvailability.listAll(),
            },
            capabilities: allCapabilities,
        };
    }

    static async addTaskFeedback(orgId: string, actor: TaskActor, taskId: string, message: string) {
        const task = await getTaskForScopedAction(orgId, taskId);

        if (!canViewOrParticipate(task, actor)) {
            throw new AppError('Only the task participants or Admin can add feedback', 403);
        }

        const entry = await prisma.taskFeedback.create({
            data: {
                taskId,
                orgId,
                authorId: actor.userId,
                message,
            },
            include: {
                author: { select: { id: true, firstName: true, lastName: true, email: true, role: true } },
            },
        });

        const notifyTargets = new Set<string>(
            [task.createdById, task.assignedTo, task.reviewerId].filter(Boolean) as string[],
        );
        notifyTargets.delete(actor.userId);

        await Promise.all(
            [...notifyTargets].map(async (targetUserId) => {
                await notifyUser(orgId, targetUserId, taskId, 'TASK_FEEDBACK', `${actor.name || 'A teammate'} added feedback on ${task.title}.`);
                emitToUser(targetUserId, 'TASK_UPDATED', { id: taskId, feedbackAdded: true });
            }),
        );

        await recordAudit(actor.userId, 'TASK_FEEDBACK_ADDED', taskId, {
            message,
        });

        {
            const feedbackPayload = {
                taskId,
                feedbackId: entry.id,
                authorId: actor.userId,
                timestamp: entry.createdAt.toISOString(),
            };
            for (const uid of notifyTargets) emitToUser(uid, 'TASK_FEEDBACK_ADDED', feedbackPayload);
        }

        return entry;
    }

    static async rateTask(orgId: string, userId: string, role: string, taskId: string, rating: number, feedback?: unknown) {
        if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
            throw new AppError('Rating must be an integer between 1 and 5', 400);
        }
        const ratingFeedback = typeof feedback === 'string' && feedback.trim()
            ? feedback.trim()
            : null;
        const task = await prisma.task.findFirst({ where: { id: taskId, orgId } });
        if (!task) throw new AppError('Task not found', 404);
        if (task.status !== 'COMPLETED') throw new AppError('Only completed missions can be rated', 409);
        if (role !== 'CLIENT' && role !== 'ADMIN') throw new AppError('Only clients may rate a mission', 403);
        if (role === 'CLIENT' && task.createdById !== userId) throw new AppError('You do not have access to rate this mission', 403);

        const updated = await prisma.task.update({
            where: { id: taskId },
            data: {
                clientRating: rating,
                clientRatingFeedback: ratingFeedback,
                clientRatedAt: new Date(),
            },
        });
        await recordAudit(userId, 'TASK_CSAT_SUBMITTED', taskId, {
            rating,
            hasFeedback: Boolean(ratingFeedback),
        });
        return updated;
    }
}
