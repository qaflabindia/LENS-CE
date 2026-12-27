import { Prisma, TaskQueueState, TaskStatus } from '@prisma/client';
import { CAPABILITY_NAMES } from '../../constants.js';
import prisma from '../../../lib/prisma.js';
import { registerCapability } from '../capability.registry.js';
import { fail, ok } from '../helpers.js';

type QueryTasksInput = {
    dateFrom?: string;
    dateTo?: string;
    dateField?: 'scheduledDate' | 'dueDate' | 'scheduledOrDue';
    status?: TaskStatus;
    queueState?: TaskQueueState;
    includeInProgress?: boolean;
    limit?: number;
};

const TASK_STATUSES = new Set<string>(Object.values(TaskStatus));
const TASK_QUEUE_STATES = new Set<string>(Object.values(TaskQueueState));

function parseDate(value: string | undefined, label: string): Date | null {
    if (!value) return null;
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
        throw new Error(`${label} must be a valid ISO datetime.`);
    }
    return parsed;
}

function requestedLimit(value: number | undefined): number {
    if (!value || !Number.isFinite(value) || value <= 0) return 20;
    return Math.min(Math.floor(value), 50);
}

registerCapability(
    {
        name: CAPABILITY_NAMES.QUERY_TASKS,
        description: 'Query visible LENS tasks using structured filters such as date range, status, queue state, and whether to include active in-progress work.',
        inputSchema: {
            type: 'object',
            properties: {
                dateFrom: {
                    type: 'string',
                    description: 'Optional ISO datetime lower bound for scheduledDate or dueDate.',
                },
                dateTo: {
                    type: 'string',
                    description: 'Optional ISO datetime upper bound for scheduledDate or dueDate.',
                },
                dateField: {
                    type: 'string',
                    enum: ['scheduledDate', 'dueDate', 'scheduledOrDue'],
                    description: 'Which task date field to filter. Defaults to scheduledOrDue.',
                },
                status: {
                    type: 'string',
                    enum: Object.values(TaskStatus),
                    description: 'Optional task status filter.',
                },
                queueState: {
                    type: 'string',
                    enum: Object.values(TaskQueueState),
                    description: 'Optional task queue state filter.',
                },
                includeInProgress: {
                    type: 'boolean',
                    description: 'When true, include current in-progress work even if it falls outside the date range.',
                },
                limit: {
                    type: 'integer',
                    description: 'Maximum number of tasks to return. Defaults to 20, max 50.',
                    minimum: 1,
                    maximum: 50,
                },
            },
            required: [],
            additionalProperties: false,
        },
        allowedRoles: ['DOER', 'REVIEWER'],
        idempotent: true,
        mutatesTask: false,
        riskLevel: 'READ',
        toolset: 'workforce',
        maxOutputChars: 12000,
    },
    async (call, ctx) => {
        const input = call.input as QueryTasksInput;
        if (input.status && !TASK_STATUSES.has(input.status)) {
            return fail(`Unsupported task status: ${input.status}`, 'INVALID_INPUT', false);
        }
        if (input.queueState && !TASK_QUEUE_STATES.has(input.queueState)) {
            return fail(`Unsupported task queue state: ${input.queueState}`, 'INVALID_INPUT', false);
        }

        let dateFrom: Date | null;
        let dateTo: Date | null;
        try {
            dateFrom = parseDate(input.dateFrom, 'dateFrom');
            dateTo = parseDate(input.dateTo, 'dateTo');
        } catch (err) {
            return fail(err instanceof Error ? err.message : 'Invalid date filter.', 'INVALID_INPUT', false);
        }

        const visibility: Prisma.TaskWhereInput = call.agentRole === 'REVIEWER'
            ? { reviewerId: ctx.agentUserId }
            : { assignedTo: ctx.agentUserId };

        const baseWhere: Prisma.TaskWhereInput = {
            orgId: call.orgId,
            staleAt: null,
            ...visibility,
            ...(input.status ? { status: input.status } : {}),
            ...(input.queueState ? { queueState: input.queueState } : {}),
        };

        const dateRange = dateFrom || dateTo
            ? {
                ...(dateFrom ? { gte: dateFrom } : {}),
                ...(dateTo ? { lte: dateTo } : {}),
            }
            : null;

        const dateField = input.dateField ?? 'scheduledOrDue';
        const where: Prisma.TaskWhereInput = dateRange
            ? {
                ...baseWhere,
                OR: [
                    ...(dateField === 'scheduledDate' || dateField === 'scheduledOrDue'
                        ? [{ scheduledDate: dateRange }]
                        : []),
                    ...(dateField === 'dueDate' || dateField === 'scheduledOrDue'
                        ? [{ dueDate: dateRange }]
                        : []),
                    ...(input.includeInProgress ? [{ status: TaskStatus.IN_PROGRESS }] : []),
                ],
            }
            : baseWhere;

        const tasks = await prisma.task.findMany({
            where,
            select: {
                id: true,
                title: true,
                description: true,
                status: true,
                queueState: true,
                priority: true,
                type: true,
                scheduledDate: true,
                dueDate: true,
                pickedUpAt: true,
                standardTime: true,
                assignee: { select: { firstName: true, lastName: true, email: true } },
                reviewer: { select: { firstName: true, lastName: true, email: true } },
            },
            orderBy: [
                { scheduledDate: 'asc' },
                { dueDate: 'asc' },
                { priority: 'desc' },
            ],
            take: requestedLimit(input.limit),
        });

        return ok({
            total: tasks.length,
            tasks: tasks.map((task) => ({
                taskId: task.id,
                title: task.title,
                description: task.description,
                status: task.status,
                queueState: task.queueState,
                priority: task.priority,
                type: task.type,
                scheduledDate: task.scheduledDate?.toISOString() ?? null,
                dueDate: task.dueDate?.toISOString() ?? null,
                pickedUpAt: task.pickedUpAt?.toISOString() ?? null,
                estimatedMinutes: task.standardTime,
                assignee: task.assignee,
                reviewer: task.reviewer,
            })),
        });
    },
);
