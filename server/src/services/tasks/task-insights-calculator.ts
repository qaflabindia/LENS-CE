import {
    type TaskTypeBucket,
    type AssigneePerformance,
    type StageKey,
    TASK_TYPE_BUCKETS,
    emptyBucketHours,
    roundOne,
    roundPercent,
    buildRatingDistribution,
    countPercentRows,
    resolveStage,
} from './task-insights-helpers.js';

export function calculateEfficiencyAndPerformance(completedTasks: any[]) {
    const userEfficiency = completedTasks.reduce((acc, task) => {
        const userId = task.assignedTo ?? 'UNASSIGNED';
        const name = task.assignee
            ? `${task.assignee.firstName ?? ''} ${task.assignee.lastName ?? ''}`.trim() || task.assignee.email
            : 'Unassigned';
        const current = acc.get(userId) ?? { userId, name, email: task.assignee?.email ?? '', actual: 0, standard: 0, aiSaved: 0 };
        const stdHours = roundOne((task.standardTime ?? 0) / 60);
        current.standard += stdHours;
        if (task.agentAuthorityMode === 'AUTONOMOUS') {
            current.aiSaved += stdHours;
        } else {
            current.actual += roundOne((task.actualHours ?? 0) / 60);
        }
        acc.set(userId, current);
        return acc;
    }, new Map<string, { userId: string; name: string; email: string; actual: number; standard: number; aiSaved: number }>());

    const assigneeMap = new Map<string, AssigneePerformance & { ratings: Array<number | null> }>();
    for (const task of completedTasks) {
        const userId = task.assignedTo ?? 'UNASSIGNED';
        const name = task.assignee
            ? `${task.assignee.firstName ?? ''} ${task.assignee.lastName ?? ''}`.trim() || task.assignee.email
            : 'Unassigned';
        const email = task.assignee?.email ?? '';
        const entry = assigneeMap.get(userId) ?? {
            userId,
            name,
            email,
            totalCompleted: 0,
            totalHours: 0,
            bucketHours: emptyBucketHours(),
            volume: {
                total: 0,
                human: 0,
                autonomous: 0,
            },
            sla: {
                greenHours: 0,
                amberHours: 0,
                redHours: 0,
                onTimeTasks: 0,
                breachedTasks: 0,
                totalWithDue: 0,
                slaTotal: 0,
                slaHuman: 0,
                slaAutonomous: 0,
            },
            quality: {
                errorFreeTasks: 0,
                type1Tasks: 0,
                type2Tasks: 0,
                greenQty: 0,
                amberQty: 0,
                redQty: 0,
            },
            csat: {
                averageRating: null,
                ratedCount: 0,
                totalCompleted: 0,
                distribution: [],
            },
            ratings: [] as Array<number | null>,
        };

        const actualMinutes = task.actualHours ?? 0;
        const actualHours = actualMinutes / 60;
        const standardMinutes = task.standardTime ?? 0;
        const quantityVariance = Math.abs((task.actualQty ?? 0) - (task.standardQty ?? 0));
        const errorQuantity = task.errorQty ?? quantityVariance;

        entry.totalCompleted++;
        entry.volume.total++;
        if (task.agentAuthorityMode === 'AUTONOMOUS') {
            entry.volume.autonomous++;
        } else {
            entry.volume.human++;
        }
        entry.totalHours += actualHours;
        if (TASK_TYPE_BUCKETS.includes(task.type as TaskTypeBucket)) {
            entry.bucketHours[task.type as TaskTypeBucket] += actualHours;
        }

        if (standardMinutes <= 0 || actualMinutes <= standardMinutes) {
            entry.sla.greenHours += actualHours;
        } else if (actualMinutes <= standardMinutes * 1.25) {
            entry.sla.amberHours += actualHours;
        } else {
            entry.sla.redHours += actualHours;
        }
        if (task.type === 'SLA' && task.dueDate && task.completedAt) {
            entry.sla.totalWithDue++;
            if (new Date(task.completedAt).getTime() <= new Date(task.dueDate).getTime()) {
                entry.sla.onTimeTasks++;
            } else {
                entry.sla.breachedTasks++;
            }
        }
        if (task.type === 'SLA') {
            entry.sla.slaTotal++;
            if (task.agentAuthorityMode === 'AUTONOMOUS') {
                entry.sla.slaAutonomous++;
            } else {
                entry.sla.slaHuman++;
            }
        }

        if (task.errorType === 'SELF_CORRECTION') {
            entry.quality.type1Tasks++;
            entry.quality.amberQty += errorQuantity;
        } else if (task.errorType === 'CLIENT_REPORTED') {
            entry.quality.type2Tasks++;
            entry.quality.redQty += errorQuantity;
        } else {
            entry.quality.errorFreeTasks++;
            entry.quality.greenQty += task.actualQty ?? task.standardQty ?? 0;
        }

        entry.ratings.push(task.clientRating);
        assigneeMap.set(userId, entry);
    }

    const assigneePerformance = Array.from(assigneeMap.values())
        .map(({ ratings, ...entry }) => {
            const rated = ratings.filter((rating): rating is number => rating != null);
            return {
                ...entry,
                totalHours: roundOne(entry.totalHours),
                bucketHours: Object.fromEntries(
                    Object.entries(entry.bucketHours).map(([key, value]) => [key, roundOne(value)]),
                ) as Record<TaskTypeBucket, number>,
                sla: {
                    ...entry.sla,
                    greenHours: roundOne(entry.sla.greenHours),
                    amberHours: roundOne(entry.sla.amberHours),
                    redHours: roundOne(entry.sla.redHours),
                },
                csat: {
                    averageRating: rated.length > 0
                        ? Math.round((rated.reduce((sum, rating) => sum + rating, 0) / rated.length) * 10) / 10
                        : null,
                    ratedCount: rated.length,
                    totalCompleted: entry.totalCompleted,
                    distribution: buildRatingDistribution(ratings, entry.totalCompleted),
                },
            };
        })
        .sort((left, right) => right.totalHours - left.totalHours || right.totalCompleted - left.totalCompleted);

    return { userEfficiency, assigneePerformance };
}

export function calculateProductivityHeatmap(completedTasks: any[], periodDays: number, now: Date) {
    const heatmapDayMap = new Map<string, typeof completedTasks>();
    for (const task of completedTasks) {
        if (!task.completedAt) continue;
        const day = task.completedAt.toISOString().slice(0, 10);
        const rows = heatmapDayMap.get(day) ?? [];
        rows.push(task);
        heatmapDayMap.set(day, rows);
    }
    const productivityHeatmapDays = Array.from({ length: periodDays }, (_, index) => {
        const date = new Date(now);
        date.setUTCDate(now.getUTCDate() - (periodDays - index - 1));
        const day = date.toISOString().slice(0, 10);
        const rows = heatmapDayMap.get(day) ?? [];
        const rated = rows.filter((task) => task.clientRating != null);
        const ratingAvg = rated.length > 0
            ? Math.round((rated.reduce((sum, task) => sum + task.clientRating!, 0) / rated.length) * 10) / 10
            : null;
        const type1Tasks = rows.filter((task) => task.errorType === 'SELF_CORRECTION').length;
        const type2Tasks = rows.filter((task) => task.errorType === 'CLIENT_REPORTED').length;
        const qualitySignal = type2Tasks > 0 ? 'red' : type1Tasks > 0 ? 'amber' : rows.length > 0 ? 'green' : 'empty';
        const ratingSignal = ratingAvg == null ? null : ratingAvg >= 4 ? 'green' : ratingAvg >= 3 ? 'amber' : 'red';
        const signal = ratingSignal ?? qualitySignal;
        return {
            date: day,
            completed: rows.length,
            hours: roundOne(rows.reduce((sum, task) => sum + (task.actualHours ?? 0) / 60, 0)),
            ratingAvg,
            ratedCount: rated.length,
            type1Tasks,
            type2Tasks,
            errorFreeTasks: rows.filter((task) => !task.errorType).length,
            signal,
            source: ratingSignal ? 'rating' : rows.length > 0 ? 'quality' : 'none',
            topTask: rows[0]?.title ?? null,
        };
    });
    const productivitySummary = productivityHeatmapDays.reduce((acc, day) => {
        if (day.signal === 'green') acc.green++;
        if (day.signal === 'amber') acc.amber++;
        if (day.signal === 'red') acc.red++;
        acc.completed += day.completed;
        acc.hours += day.hours;
        acc.rated += day.ratedCount;
        return acc;
    }, { green: 0, amber: 0, red: 0, completed: 0, hours: 0, rated: 0 });

    return {
        days: productivityHeatmapDays,
        summary: {
            ...productivitySummary,
            hours: roundOne(productivitySummary.hours),
            maxCompleted: Math.max(...productivityHeatmapDays.map((day) => day.completed), 1),
        },
    };
}

export function calculateDailyVolume(allPeriodTasks: any[]) {
    const dailyMap: Record<string, { date: string; created: number; completed: number; errors: number }> = {};
    for (const t of allPeriodTasks) {
        const day = t.createdAt.toISOString().slice(0, 10);
        if (!dailyMap[day]) dailyMap[day] = { date: day, created: 0, completed: 0, errors: 0 };
        dailyMap[day].created++;
        if (t.status === 'COMPLETED') dailyMap[day].completed++;
        if (t.errorType) dailyMap[day].errors++;
    }
    return Object.values(dailyMap).sort((a, b) => a.date.localeCompare(b.date));
}

export function calculateClientPortfolio(allPeriodTasks: any[], periodDays: number) {
    const stageLabels: Record<StageKey, string> = {
        ASSIGNED: 'Assigned',
        PICKED_UP: 'Picked Up',
        IN_REVIEW: 'In Review',
        ON_HOLD: 'On Hold',
        COMPLETED: 'Completed',
        CANCELLED: 'Cancelled',
    };
    const statusLabels = {
        PENDING: 'Pending',
        IN_PROGRESS: 'In Progress',
        REVIEW: 'Review',
        PENDING_REVIEW: 'Pending Review',
        ON_HOLD: 'On Hold',
        COMPLETED: 'Completed',
        CANCELLED: 'Cancelled',
    };
    const stageCounts = new Map<string, number>();
    const statusCounts = new Map<string, number>();
    const assignees = new Map<string, { userId: string; name: string; email: string; taskCount: number; hours: number }>();
    const portfolioTasks = allPeriodTasks;
    for (const task of portfolioTasks) {
        const stage = resolveStage(task.status, task.queueState);
        stageCounts.set(stage, (stageCounts.get(stage) ?? 0) + 1);
        statusCounts.set(task.status, (statusCounts.get(task.status) ?? 0) + 1);

        const userId = task.assignedTo ?? 'UNASSIGNED';
        const name = task.assignee
            ? `${task.assignee.firstName ?? ''} ${task.assignee.lastName ?? ''}`.trim() || task.assignee.email
            : 'Unassigned';
        const entry = assignees.get(userId) ?? {
            userId,
            name,
            email: task.assignee?.email ?? '',
            taskCount: 0,
            hours: 0,
        };
        entry.taskCount++;
        entry.hours += (task.actualHours ?? 0) / 60;
        assignees.set(userId, entry);
    }
    const totalAssigned = portfolioTasks.filter((task) => task.assignedTo != null).length;
    return {
        periodDays,
        occurrenceCount: portfolioTasks.length,
        totalTasks: portfolioTasks.length,
        totalAssigned,
        assignedPercent: roundPercent(totalAssigned, portfolioTasks.length),
        stageBreakdown: countPercentRows(stageCounts, portfolioTasks.length, stageLabels),
        statusBreakdown: countPercentRows(statusCounts, portfolioTasks.length, statusLabels),
        assigneeSummary: Array.from(assignees.values())
            .map((row) => ({
                ...row,
                hours: roundOne(row.hours),
                percentOfTasks: roundPercent(row.taskCount, portfolioTasks.length),
            }))
            .sort((left, right) => right.taskCount - left.taskCount || right.hours - left.hours),
    };
}
