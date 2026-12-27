import prisma from '../../lib/prisma.js';
import { AppError } from '../../lib/app-error.js';
import { Prisma } from '@prisma/client';
import {
    type TaskTypeBucket,
    TASK_TYPE_BUCKETS,
    roundOne,
    roundPercent,
    buildDeliveryPanel,
} from './task-insights-helpers.js';
import {
    calculateEfficiencyAndPerformance,
    calculateProductivityHeatmap,
    calculateDailyVolume,
    calculateClientPortfolio,
} from './task-insights-calculator.js';

export class TaskInsightsService {
    static async getTeamInsights(
        orgId: string,
        reviewer: { userId: string; role: string },
        teamId: string,
        level: 'own' | 'members' | 'team',
        days = 30,
    ) {
        const clampedDays = Math.min(365, Math.max(1, Math.floor(days) || 30));
        const since = new Date(new Date().setDate(new Date().getDate() - clampedDays));

        if (reviewer.role !== 'ADMIN') {
            const isReviewer = await prisma.teamMember.findFirst({
                where: { teamId, userId: reviewer.userId, isReviewer: true, leftAt: null },
                select: { id: true },
            });
            if (!isReviewer) {
                throw new AppError('Only an active Reviewer of this Cluster can view its insights', 403);
            }
        }

        const scope = level === 'own'
            ? { OR: [{ reviewerId: reviewer.userId }, { assignedTo: reviewer.userId }] }
            : { teamId };

        const tasks = await prisma.task.findMany({
            where: { orgId, staleAt: null, status: 'COMPLETED', completedAt: { not: null, gte: since }, ...scope },
            select: {
                completedAt: true, standardQty: true, actualQty: true, assignedTo: true,
                assignee: { select: { firstName: true, lastName: true, email: true } },
            },
        });

        const byDate = new Map<string, { date: string; target: number; achievement: number }>();
        const byMember = new Map<string, { userId: string; name: string; completed: number }>();
        for (const t of tasks) {
            if (!t.completedAt) continue;
            const date = t.completedAt.toISOString().split('T')[0];
            const d = byDate.get(date) ?? { date, target: 0, achievement: 0 };
            d.target += t.standardQty || 0;
            d.achievement += t.actualQty || 0;
            byDate.set(date, d);

            if (t.assignedTo) {
                const name = [t.assignee?.firstName, t.assignee?.lastName].filter(Boolean).join(' ')
                    || t.assignee?.email || 'Unknown';
                const m = byMember.get(t.assignedTo) ?? { userId: t.assignedTo, name, completed: 0 };
                m.completed += 1;
                byMember.set(t.assignedTo, m);
            }
        }

        return {
            level,
            teamId,
            days: clampedDays,
            totalCompleted: tasks.length,
            trend: [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)),
            members: [...byMember.values()].sort((a, b) => b.completed - a.completed),
        };
    }

    static async getTaskMetrics(orgId: string, context?: { role?: string; userId?: string }, days = 7) {
        const clampedDays = Math.min(365, Math.max(1, Math.floor(days) || 7));
        const since = new Date(new Date().setDate(new Date().getDate() - clampedDays));
        const scopeFilter = context?.role === 'DOER' && context.userId
            ? { assignedTo: context.userId }
            : context?.role === 'REVIEWER' && context.userId
            ? { reviewerId: context.userId }
            : context?.role === 'CLIENT' && context.userId
            ? { OR: [{ createdById: context.userId }, { assignedTo: context.userId }] }
            : null;
        const tasks = await prisma.task.findMany({
            where: {
                AND: [
                    { orgId, staleAt: null, status: 'COMPLETED', completedAt: { not: null, gte: since } },
                    ...(scopeFilter ? [scopeFilter] : []),
                ],
            },
            select: {
                completedAt: true,
                standardQty: true,
                actualQty: true
            }
        });

        const metrics = tasks.reduce((acc: any, task) => {
            if (!task.completedAt) return acc;
            const date = task.completedAt.toISOString().split('T')[0];
            if (!acc[date]) acc[date] = { date, target: 0, achievement: 0 };
            acc[date].target += task.standardQty || 0;
            acc[date].achievement += task.actualQty || 0;
            return acc;
        }, {});

        return Object.values(metrics).sort((a: any, b: any = {}) => a.date.localeCompare(b.date));
    }

    static async getInsights(
        orgId: string,
        periodDays = 30,
        context?: { role?: string; userId?: string },
        filters: {
            type?: string;
            status?: string;
            projectId?: string;
            teamId?: string;
            assigneeId?: string;
            reviewerId?: string;
            authorityMode?: string;
        } = {},
        period?: { since: Date; until: Date; label: string },
    ) {
        const now = period?.until ?? new Date();
        const since = period?.since ?? new Date(now.getTime() - periodDays * 24 * 60 * 60 * 1000);
        const role = (context?.role ?? '').toUpperCase();
        const taskTypes = new Set<TaskTypeBucket>(TASK_TYPE_BUCKETS);
        const statuses = new Set(['PENDING', 'IN_PROGRESS', 'REVIEW', 'COMPLETED', 'CANCELLED', 'PENDING_REVIEW', 'ON_HOLD']);
        const safeType = filters.type && taskTypes.has(filters.type as TaskTypeBucket) ? filters.type : undefined;
        const safeStatus = filters.status && statuses.has(filters.status) ? filters.status : undefined;
        const filterClauses: Prisma.TaskWhereInput[] = [
            ...(safeType ? [{ type: safeType as Prisma.EnumTaskTypeFilter['equals'] }] : []),
            ...(safeStatus ? [{ status: safeStatus as Prisma.EnumTaskStatusFilter['equals'] }] : []),
            ...(filters.projectId ? [{ projectId: filters.projectId }] : []),
            ...(filters.teamId ? [{ teamId: filters.teamId }] : []),
            ...(filters.authorityMode ? [{ agentAuthorityMode: filters.authorityMode }] : []),
            ...((role === 'ADMIN' || role === 'SOVEREIGN_ADMIN') && filters.assigneeId ? [{ assignedTo: filters.assigneeId }] : []),
            ...((role === 'ADMIN' || role === 'SOVEREIGN_ADMIN') && filters.reviewerId ? [{ reviewerId: filters.reviewerId }] : []),
        ];
        const roleScopeLabel = role === 'DOER'
            ? 'Assigned to me'
            : role === 'REVIEWER'
            ? 'My review lane'
            : role === 'CLIENT'
            ? 'Requested by / assigned to me'
            : 'Hub-wide';
        const scopeClauses: Prisma.TaskWhereInput[] = [
            { orgId, staleAt: null },
            ...(role === 'CLIENT' && context?.userId
                ? [{ OR: [{ createdById: context.userId }, { assignedTo: context.userId }] }]
                : role === 'DOER' && context?.userId
                ? [{ assignedTo: context.userId }]
                : role === 'REVIEWER' && context?.userId
                ? [{ reviewerId: context.userId }]
                : []),
            ...filterClauses,
        ];
        const periodWhere = {
            AND: [
                ...scopeClauses,
                {
                    OR: [
                        { createdAt: { gte: since, lte: now } },
                        { scheduledDate: { gte: since, lte: now } },
                        { completedAt: { gte: since, lte: now } },
                    ],
                },
            ],
        };

        const [statusDistribution, typeDistribution, completedTasks, allPeriodTasks] = await Promise.all([
            prisma.task.groupBy({
                by: ['status'],
                where: periodWhere,
                _count: { _all: true },
            }),
            prisma.task.groupBy({
                by: ['type'],
                where: periodWhere,
                _count: { _all: true },
            }),
            prisma.task.findMany({
                where: {
                    AND: [
                        ...scopeClauses,
                        { status: 'COMPLETED', completedAt: { gte: since, lte: now } },
                    ],
                },
                select: {
                    id: true,
                    title: true,
                    assignedTo: true,
                    type: true,
                    standardTime: true,
                    actualHours: true,
                    standardQty: true,
                    actualQty: true,
                    agentAuthorityMode: true,
                    errorQty: true,
                    errorType: true,
                    clientRating: true,
                    dueDate: true,
                    pickedUpAt: true,
                    completedAt: true,
                    windowStartAt: true,
                    assignee: { select: { firstName: true, lastName: true, email: true } },
                },
            }),
            prisma.task.findMany({
                where: periodWhere,
                select: {
                    status: true,
                    queueState: true,
                    errorType: true,
                    createdAt: true,
                    scheduledDate: true,
                    completedAt: true,
                    assignedTo: true,
                    actualHours: true,
                    assignee: { select: { firstName: true, lastName: true, email: true } },
                },
            }),
        ]);

        const totalCompleted = completedTasks.length;

        const { userEfficiency, assigneePerformance } = calculateEfficiencyAndPerformance(completedTasks);

        const tasksWithVariance = completedTasks.filter(
            (t) => t.actualQty != null && t.standardQty != null && t.actualQty !== t.standardQty,
        ).length;
        const accuracy = totalCompleted > 0 ? (1 - tasksWithVariance / totalCompleted) * 100 : 100;

        const DELIVERY_TYPES = new Set(['SLA', 'ADHOC', 'PROJECT']);
        const sla = buildDeliveryPanel(completedTasks.filter((t) => t.type === 'SLA'));
        const adhoc = buildDeliveryPanel(completedTasks.filter((t) => t.type === 'ADHOC'));
        const project = buildDeliveryPanel(completedTasks.filter((t) => t.type === 'PROJECT'));
        const total = buildDeliveryPanel(completedTasks.filter((t) => DELIVERY_TYPES.has(t.type)));

        const ratedTasks = completedTasks.filter((t) => t.clientRating != null);
        const avgRating = ratedTasks.length > 0
            ? ratedTasks.reduce((s, t) => s + t.clientRating!, 0) / ratedTasks.length
            : null;
        const RATING_LABELS = ['', 'Very Poor', 'Poor', 'Good', 'Very Good', 'Excellent'];
        const ratingDistribution = [1, 2, 3, 4, 5].map((star) => ({
            star,
            label: RATING_LABELS[star],
            count: ratedTasks.filter((t) => t.clientRating === star).length,
            percentOfTotal: roundPercent(ratedTasks.filter((t) => t.clientRating === star).length, totalCompleted),
        }));
        const responseRate = totalCompleted > 0 ? (ratedTasks.length / totalCompleted) * 100 : 0;
        const unratedCount = Math.max(totalCompleted - ratedTasks.length, 0);

        const type1Count = completedTasks.filter((t) => t.errorType === 'SELF_CORRECTION').length;
        const type2Count = completedTasks.filter((t) => t.errorType === 'CLIENT_REPORTED').length;
        const totalErrors = type1Count + type2Count;
        const errorRate = totalCompleted > 0 ? (totalErrors / totalCompleted) * 100 : 0;
        const disclosureIndex = totalErrors > 0 ? (type1Count / totalErrors) * 100 : null;

        const productivityHeatmap = calculateProductivityHeatmap(completedTasks, periodDays, now);
        const daily = calculateDailyVolume(allPeriodTasks);
        const clientPortfolio = context?.role === 'CLIENT' ? calculateClientPortfolio(allPeriodTasks, periodDays) : null;

        return {
            period: { days: periodDays, label: period?.label ?? `${periodDays}D`, since: since.toISOString(), until: now.toISOString() },
            scope: {
                role,
                label: roleScopeLabel,
                userId: context?.userId ?? null,
                orgId,
            },
            filters: {
                type: safeType ?? 'ALL',
                status: safeStatus ?? 'ALL',
                projectId: filters.projectId ?? null,
                teamId: filters.teamId ?? null,
                assigneeId: role === 'ADMIN' ? filters.assigneeId ?? null : null,
                reviewerId: role === 'ADMIN' ? filters.reviewerId ?? null : null,
                authorityMode: filters.authorityMode ?? 'ALL',
            },
            totalCompleted,
            statusDistribution,
            typeDistribution,
            efficiency: assigneePerformance.map((row) => {
                const efficiency = userEfficiency.get(row.userId);
                return {
                    userId: row.userId,
                    name: row.name,
                    email: row.email,
                    actual: roundOne(efficiency?.actual ?? 0),
                    standard: roundOne(efficiency?.standard ?? 0),
                    aiSaved: roundOne(efficiency?.aiSaved ?? 0),
                };
            }),
            assigneePerformance,
            clientPortfolio,
            accuracy,
            daily,
            sla,
            adhoc,
            project,
            total,
            productivityHeatmap,
            csat: {
                avgRating,
                ratingDistribution,
                responseRate,
                ratedCount: ratedTasks.length,
                totalCompleted,
                unratedCount,
                unratedPercent: roundPercent(unratedCount, totalCompleted),
            },
            integrity: {
                type1Count,
                type2Count,
                totalErrors,
                errorRate,
                disclosureIndex,
                totalCompleted,
            },
            tracker: {
                totalTasksInWindow: allPeriodTasks.length,
                completedInWindow: totalCompleted,
                openInWindow: allPeriodTasks.filter((task) => task.status !== 'COMPLETED' && task.status !== 'CANCELLED').length,
                ratedCoverage: responseRate,
                dueCoverage: total.totalCompleted > 0 ? (total.totalWithDue / total.totalCompleted) * 100 : 0,
                filterCount: [
                    safeType && safeType !== 'ALL',
                    safeStatus && safeStatus !== 'ALL',
                    filters.projectId,
                    filters.teamId,
                    role === 'ADMIN' && filters.assigneeId,
                    role === 'ADMIN' && filters.reviewerId,
                    filters.authorityMode,
                ].filter(Boolean).length,
            },
        };
    }
}
