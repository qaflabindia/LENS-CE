import type { Prisma } from '@prisma/client';
import { TaskQueueState, TaskStatus } from '@prisma/client';
import prisma from '../lib/prisma.js';
import { WorkdayCalculator } from '../utils/workdayCalculator.js';
import { AppError } from '../lib/app-error.js';
import { TeamResolverService } from './team-resolver.service.js';
import { NotificationService } from './notification.service.js';
import { randomUUID } from 'node:crypto';

export class SchedulerService {
    private static readonly DUE_TIME_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

    private static parseDueTime(dueTime?: string | null) {
        if (dueTime == null) {
            return null;
        }

        const normalized = String(dueTime).trim();
        if (!this.DUE_TIME_REGEX.test(normalized)) {
            throw new AppError('dueTime must be in HH:mm format', 400);
        }

        const [hoursToken, minutesToken] = normalized.split(':');
        const hours = Number(hoursToken);
        const minutes = Number(minutesToken);
        if (!Number.isInteger(hours) || !Number.isInteger(minutes)) {
            throw new AppError('dueTime must be in HH:mm format', 400);
        }

        return {
            normalized,
            hours,
            minutes,
        };
    }

    /**
     * Resolves the holiday date set for an assignee or organization default.
     */
    private static async resolveHolidayDates(
        orgId: string,
        assignedTo?: string | null,
        windowStart?: Date,
        windowEnd?: Date,
    ): Promise<{ holidaySetId: string | null; holidayDates?: Set<string> }> {
        let holidaySetId: string | null = null;

        if (assignedTo) {
            const user = await prisma.user.findUnique({
                where: { id: assignedTo },
                select: { holidaySetId: true },
            });
            holidaySetId = user?.holidaySetId ?? null;
        }

        if (!holidaySetId) {
            const defaultSet = await prisma.holidaySet.findFirst({
                where: { orgId, isDefault: true },
                select: { id: true },
            });
            holidaySetId = defaultSet?.id ?? null;
        }

        if (!holidaySetId) {
            return { holidaySetId: null };
        }

        const dateFilter: Prisma.HolidayWhereInput = {
            holidaySetId,
            isMandatory: true,
            ...(windowStart && windowEnd ? { date: { gte: windowStart, lte: windowEnd } } : {}),
        };

        const holidays = await prisma.holiday.findMany({
            where: dateFilter,
            select: { date: true },
        });

        if (holidays.length === 0) {
            return { holidaySetId };
        }

        const holidayDates = new Set(
            holidays.map((h) => WorkdayCalculator.formatDateKey(h.date))
        );

        return { holidaySetId, holidayDates };
    }

    /**
     * Propagates tasks based on a new Schedule Request.
     */
    static async createSchedule(data: {
        orgId: string;
        projectId: string;
        title: string;
        description?: string;
        narration?: string;
        type: 'SLA' | 'ADHOC' | 'PROJECT' | 'CALL' | 'MEETING' | 'TRAINING' | 'DOWNTIME';
        priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
        standardQty: number;
        standardTime: number;
        frequency: string;
        startDate: string;
        endDate: string;
        assignedTo?: string;
        dueTime?: string | null; // HH:mm format
        createdById?: string;
    }) {
        const start = new Date(data.startDate);
        const end = new Date(data.endDate);
        const parsedDueTime = this.parseDueTime(data.dueTime);

        // Fetch Org for Fiscal Year context
        const org = await prisma.organization.findUnique({
            where: { id: data.orgId },
            select: { fiscalYearStart: true, fiscalYearEnd: true }
        });

        // Resolve human assignee's holiday set for fair workday computation
        const { holidaySetId, holidayDates } = await this.resolveHolidayDates(
            data.orgId,
            data.assignedTo,
            start,
            end
        );

        const txResult = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
            let teamId = null;

            if (data.assignedTo) {
                const resolution = await TeamResolverService.resolveAssignmentContext(tx as any, {
                    orgId: data.orgId,
                    assignedTo: data.assignedTo,
                });
                teamId = resolution.teamId;
            }

            // 1. Create the Master Schedule Request
            const request = await tx.scheduleRequest.create({
                data: {
                    orgId: data.orgId,
                    projectId: data.projectId,
                    title: data.title,
                    description: data.description,
                    narration: data.narration,
                    type: data.type,
                    priority: data.priority,
                    standardQty: data.standardQty,
                    standardTime: data.standardTime,
                    frequency: data.frequency,
                    startDate: start,
                    endDate: end,
                    dueTime: parsedDueTime?.normalized || null,
                    createdById: data.createdById,
                    assignedTo: data.assignedTo,
                    holidaySetId,
                    teamId,
                    reviewerId: null,
                },
            });

            // 2. Generate occurrences via Workday Engine with Fiscal and Holiday Context
            const occurrences = WorkdayCalculator.getOccurrences(
                data.frequency,
                start,
                end,
                {
                    fyStart: org?.fiscalYearStart || undefined,
                    fyEnd: org?.fiscalYearEnd || undefined,
                    holidays: holidayDates,
                }
            );

            // 3. Bulk Create Tasks
            const orderedOccurrences = [...occurrences].sort((left, right) => left.getTime() - right.getTime());
            const originTaskId = randomUUID();
            const tasksData = orderedOccurrences.map((date, index) => {
                const dueDate = new Date(date);
                if (parsedDueTime) {
                    dueDate.setHours(parsedDueTime.hours, parsedDueTime.minutes, 0, 0);
                }

                return {
                    id: index === 0 ? originTaskId : randomUUID(),
                    orgId: data.orgId,
                    projectId: data.projectId,
                    scheduleId: request.id,
                    originTaskId,
                    title: data.title,
                    description: data.description,
                    narration: data.narration,
                    type: data.type,
                    status: TaskStatus.PENDING,
                    queueState: TaskQueueState.ASSIGNEE_QUEUE,
                    priority: data.priority,
                    standardQty: data.standardQty,
                    standardTime: data.standardTime,
                    scheduledDate: date,
                    dueDate: dueDate,
                    assignedTo: data.assignedTo || null,
                    reviewerId: null,
                    teamId: teamId,
                    createdById: data.createdById
                };
            });

            let firstTaskRef: { id: string; dueDate: Date; title: string } | null = null;

            if (tasksData.length > 0) {
                // Bulk Create Tasks
                await tx.task.createMany({
                    data: tasksData,
                });
                firstTaskRef = {
                    id: tasksData[0].id,
                    dueDate: tasksData[0].dueDate,
                    title: tasksData[0].title,
                };

            }

            return { request, taskCount: tasksData.length, firstTaskRef };
        });

        if (data.assignedTo && txResult.firstTaskRef) {
            await NotificationService.notifyFirstAssignment({
                orgId: data.orgId,
                taskId: txResult.firstTaskRef.id,
                taskTitle: txResult.firstTaskRef.title,
                assigneeUserId: data.assignedTo,
                dueDate: txResult.firstTaskRef.dueDate,
            });
        }

        return { request: txResult.request, taskCount: txResult.taskCount };
    }

    /**
     * Rescinds (Rolls back) a specific schedule and all its tasks.
     */
    /**
     * Rescinds (Rolls back) a specific schedule.
     * Logic:
     * 1. If work has started (any task is not PENDING), delete ONLY future tasks. Keep ScheduleRequest.
     * 2. If no work has started (all tasks PENDING), delete ALL tasks and the ScheduleRequest.
     */
    static async rollbackSchedule(scheduleId: string, orgId: string) {
        return await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
            const request = await tx.scheduleRequest.findUnique({
                where: { id: scheduleId },
            });

            if (!request || request.orgId !== orgId) {
                throw new AppError('Schedule request not found or unauthorized', 404);
            }

            // Check for any active tasks (anything NOT Pending)
            // Note: If you have a status like 'CANCELLED', you might want to treat it as 'touched' or 'untouched' depending on logic.
            // Here we assume if someone touched it (IN_PROGRESS, REVIEW, COMPLETED, etc.), we keep history.
            const activeTaskCount = await tx.task.count({
                where: {
                    scheduleId: scheduleId,
                    status: {
                        not: 'PENDING'
                    }
                }
            });

            if (activeTaskCount > 0) {
                // Partial Rollback: Delete ONLY future tasks
                const deletedTasks = await tx.task.deleteMany({
                    where: {
                        scheduleId: scheduleId,
                        scheduledDate: {
                            gt: new Date()
                        }
                    }
                });

                // Optionally update the request to indicate it's truncated? 
                // For now, we just remove future workload.

                return {
                    deletedTaskCount: deletedTasks.count,
                    mode: 'PARTIAL',
                    message: `Work has started on this schedule. Removed ${deletedTasks.count} future tasks. Past/Active tasks retained.`
                };
            } else {
                // Full Rollback: Safe to delete everything
                const deletedTasks = await tx.task.deleteMany({
                    where: { scheduleId: scheduleId },
                });

                await tx.scheduleRequest.delete({
                    where: { id: scheduleId },
                });

                return {
                    deletedTaskCount: deletedTasks.count,
                    mode: 'FULL',
                    message: `Schedule fully rescinded. Removed ${deletedTasks.count} tasks.`
                };
            }
        });
    }

    /**
     * Updates an existing schedule.
     * Logic:
     * 1. Updates ScheduleRequest metadata.
     * 2. Deletes ONLY future PENDING tasks.
     * 3. Re-propagates tasks from the new start point (max(now, requestedStart)).
     */
    static async updateSchedule(id: string, orgId: string, data: {
        title?: string;
        description?: string;
        narration?: string;
        priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
        standardQty?: number;
        standardTime?: number;
        frequency?: string;
        endDate?: string;
        dueTime?: string;
        assignedTo?: string; // Support re-assignment
    }) {
        const now = new Date();
        const hasDueTimeUpdate = Object.prototype.hasOwnProperty.call(data, 'dueTime');
        const parsedDueTime = hasDueTimeUpdate ? this.parseDueTime(data.dueTime ?? null) : null;
        const org = await prisma.organization.findUnique({
            where: { id: orgId },
            select: { fiscalYearStart: true, fiscalYearEnd: true },
        });

        const existingRecord = await prisma.scheduleRequest.findUnique({
            where: { id },
            select: { orgId: true, assignedTo: true, startDate: true, endDate: true },
        });

        if (!existingRecord || existingRecord.orgId !== orgId) {
            throw new AppError('Schedule not found', 404);
        }

        const effectiveAssignee = data.assignedTo !== undefined ? data.assignedTo : existingRecord.assignedTo;
        const effectiveEndDate = data.endDate ? new Date(data.endDate) : existingRecord.endDate;
        const initialPropagationStart = now > existingRecord.startDate ? now : existingRecord.startDate;

        const { holidaySetId, holidayDates } = await this.resolveHolidayDates(
            orgId,
            effectiveAssignee,
            initialPropagationStart,
            effectiveEndDate
        );

        const txResult = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
            const existing = await tx.scheduleRequest.findUnique({
                where: { id },
                include: { _count: { select: { tasks: true } } }
            });

            if (!existing || existing.orgId !== orgId) {
                throw new AppError('Schedule not found', 404);
            }

            let teamId = existing.teamId;

            if (data.assignedTo && data.assignedTo !== existing.assignedTo) {
                const resolution = await TeamResolverService.resolveAssignmentContext(tx as any, {
                    orgId,
                    assignedTo: data.assignedTo,
                });
                teamId = resolution.teamId;
            }

            // 1. Update Request Metadata
            const updatedRequest = await tx.scheduleRequest.update({
                where: { id },
                data: {
                    title: data.title,
                    description: data.description,
                    narration: data.narration,
                    priority: data.priority,
                    standardQty: data.standardQty,
                    standardTime: data.standardTime,
                    frequency: data.frequency,
                    endDate: data.endDate ? new Date(data.endDate) : undefined,
                    dueTime: hasDueTimeUpdate ? (parsedDueTime?.normalized || null) : undefined,
                    assignedTo: data.assignedTo,
                    holidaySetId: holidaySetId ?? undefined,
                    teamId,
                    reviewerId: null,
                }
            });

            // 2. Delete future tasks that are still PENDING
            await tx.task.deleteMany({
                where: {
                    scheduleId: id,
                    scheduledDate: { gt: now },
                    status: 'PENDING'
                }
            });

            const existingOriginTask = await tx.task.findFirst({
                where: { scheduleId: id },
                orderBy: [{ scheduledDate: 'asc' }, { createdAt: 'asc' }],
                select: { id: true, originTaskId: true, sequenceId: true },
            });
            const originTaskId = existingOriginTask?.originTaskId || existingOriginTask?.id || randomUUID();
            const originTask = await tx.task.findFirst({
                where: { id: originTaskId },
                select: { sequenceId: true },
            });
            const inheritedSequenceId = originTask?.sequenceId || existingOriginTask?.sequenceId || null;

            // 3. Re-propagate from now until the (potentially new) end date.
            const propagationStart = now > updatedRequest.startDate ? now : updatedRequest.startDate;

            const occurrences = WorkdayCalculator.getOccurrences(
                updatedRequest.frequency,
                propagationStart,
                updatedRequest.endDate,
                {
                    fyStart: org?.fiscalYearStart || undefined,
                    fyEnd: org?.fiscalYearEnd || undefined,
                    holidays: holidayDates,
                }
            );

            const orderedOccurrences = [...occurrences].sort((left, right) => left.getTime() - right.getTime());
            const tasksData = orderedOccurrences.map(date => {
                const dueDate = new Date(date);
                const parsedRequestDueTime = this.parseDueTime(updatedRequest.dueTime);
                if (parsedRequestDueTime) {
                    dueDate.setHours(parsedRequestDueTime.hours, parsedRequestDueTime.minutes, 0, 0);
                }

                return {
                    id: randomUUID(),
                    orgId: updatedRequest.orgId,
                    projectId: updatedRequest.projectId,
                    scheduleId: updatedRequest.id,
                    originTaskId,
                    sequenceId: inheritedSequenceId,
                    title: updatedRequest.title,
                    description: updatedRequest.description,
                    narration: updatedRequest.narration,
                    type: updatedRequest.type,
                    status: TaskStatus.PENDING,
                    queueState: TaskQueueState.ASSIGNEE_QUEUE,
                    priority: updatedRequest.priority,
                    standardQty: updatedRequest.standardQty,
                    standardTime: updatedRequest.standardTime,
                    scheduledDate: date,
                    dueDate: dueDate,
                    assignedTo: updatedRequest.assignedTo,
                    reviewerId: null,
                    teamId: updatedRequest.teamId,
                    createdById: updatedRequest.createdById
                };
            });

            if (tasksData.length > 0) {
                await tx.task.createMany({ data: tasksData });
            }

            return {
                request: updatedRequest,
                addedCount: tasksData.length,
                firstTaskRef: tasksData[0]
                    ? {
                        id: tasksData[0].id,
                        title: tasksData[0].title,
                        dueDate: tasksData[0].dueDate,
                    }
                    : null,
            };
        });

        if (txResult.request.assignedTo && txResult.firstTaskRef) {
            await NotificationService.notifyFirstAssignment({
                orgId: txResult.request.orgId,
                taskId: txResult.firstTaskRef.id,
                taskTitle: txResult.firstTaskRef.title,
                assigneeUserId: txResult.request.assignedTo,
                dueDate: txResult.firstTaskRef.dueDate,
            });
        }

        return { request: txResult.request, addedCount: txResult.addedCount };
    }

    /**
     * Fetches all schedule requests for an organization.
     */
    static async getSchedules(orgId: string, userId?: string) {
        return await prisma.scheduleRequest.findMany({
            where: {
                orgId,
                ...(userId ? { createdById: userId } : {})
            },
            orderBy: { createdAt: 'desc' },
            include: {
                _count: {
                    select: { tasks: true }
                }
            }
        });
    }
}
