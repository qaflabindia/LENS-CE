import prisma from '../lib/prisma.js';

const ACTIVE_WINDOW_MS  = 4  * 60 * 60 * 1000;  // 4 h  → active
const IDLE_WINDOW_MS    = 24 * 60 * 60 * 1000;  // 24 h → idle, else offline

type LivenessStatus = 'ACTIVE' | 'IDLE' | 'OFFLINE';

function computeLiveness(lastSeenAt: Date | null, pickedUpAt: Date | null): LivenessStatus {
    const anchor = [lastSeenAt, pickedUpAt]
        .filter((d): d is Date => d !== null)
        .sort((a, b) => b.getTime() - a.getTime())[0] ?? null;

    if (!anchor) return 'OFFLINE';
    const age = Date.now() - anchor.getTime();
    if (age <= ACTIVE_WINDOW_MS) return 'ACTIVE';
    if (age <= IDLE_WINDOW_MS)   return 'IDLE';
    return 'OFFLINE';
}

export interface WorkerLivenessRow {
    id: string;
    firstName: string | null;
    lastName: string | null;
    email: string;
    role: string;
    worksiteType: string;
    lastSeenAt: Date | null;
    liveness: LivenessStatus;
    openTaskCount: number;
    activeTaskTitle: string | null;
}

export interface PortfolioBreakdown {
    onsite: number;
    remote: number;
    hybrid: number;
    total: number;
}

export interface ExceptionRow {
    taskId: string;
    taskTitle: string;
    errorType: string;
    assigneeId: string | null;
    assigneeName: string | null;
    occurredAt: Date;
}

export interface WorkerPerformanceRow {
    userId: string;
    firstName: string | null;
    lastName: string | null;
    email: string;
    completedCount: number;
    errorCount: number;
    type1Count: number;
    type2Count: number;
    feedbackCount: number;
    allocationPct: number;
    efficiency: number;
    onTimeRate: number | null;
    avgRating: number | null;
    disclosureIndex: number;
}

export interface MyDayRow {
    taskId: string;
    title: string;
    status: string;
    priority: string;
    dueDate: Date | null;
    scheduledDate: Date | null;
    pickedUpAt: Date | null;
    estimatedMinutes: number;
}

export class WorkforceService {

    static async getLiveness(orgId: string): Promise<WorkerLivenessRow[]> {
        const users: any[] = await prisma.user.findMany({
            where: { orgId, isActive: true, role: { not: 'SOVEREIGN_ADMIN' } },
            select: {
                id: true, firstName: true, lastName: true, email: true,
                role: true, worksiteType: true, lastSeenAt: true,
                pickedUpTasks: {
                    where: { staleAt: null, status: { in: ['IN_PROGRESS', 'REVIEW'] } },
                    select: { id: true, title: true, pickedUpAt: true },
                    orderBy: { pickedUpAt: 'desc' },
                    take: 1,
                },
                assignedTasks: {
                    where: { staleAt: null, status: { not: 'COMPLETED' } },
                    select: { id: true },
                },
            },
        });

        return users.map((u: any) => {
            const latestPickup = u.pickedUpTasks[0]?.pickedUpAt ?? null;
            const activeTask   = u.pickedUpTasks[0] ?? null;
            return {
                id: u.id,
                firstName: u.firstName,
                lastName: u.lastName,
                email: u.email,
                role: u.role,
                worksiteType: u.worksiteType,
                lastSeenAt: u.lastSeenAt,
                liveness: computeLiveness(u.lastSeenAt, latestPickup),
                openTaskCount: u.assignedTasks.length,
                activeTaskTitle: activeTask?.title ?? null,
            };
        });
    }

    static async getPortfolio(orgId: string): Promise<PortfolioBreakdown> {
        const counts: any[] = await (prisma.user.groupBy as any)({
            by: ['worksiteType'],
            where: { orgId, isActive: true },
            _count: { id: true },
        });

        const breakdown: PortfolioBreakdown = { onsite: 0, remote: 0, hybrid: 0, total: 0 };
        for (const row of counts) {
            const key = String(row.worksiteType).toLowerCase() as keyof Omit<PortfolioBreakdown, 'total'>;
            const cnt = row._count?.id ?? 0;
            breakdown[key] = cnt;
            breakdown.total += cnt;
        }
        return breakdown;
    }

    static async getExceptions(orgId: string, limit = 50): Promise<ExceptionRow[]> {
        const tasks = await prisma.task.findMany({
            where: { orgId, staleAt: null, errorType: { not: null } },
            select: {
                id: true, title: true, errorType: true, updatedAt: true,
                assignee: { select: { id: true, firstName: true, lastName: true } },
            },
            orderBy: { updatedAt: 'desc' },
            take: limit,
        });

        return tasks.map(t => ({
            taskId: t.id,
            taskTitle: t.title,
            errorType: t.errorType!,
            assigneeId: t.assignee?.id ?? null,
            assigneeName: t.assignee
                ? [t.assignee.firstName, t.assignee.lastName].filter(Boolean).join(' ')
                : null,
            occurredAt: t.updatedAt,
        }));
    }

    static async getPerformance(orgId: string): Promise<WorkerPerformanceRow[]> {
        const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

        const [users, feedbackCounts, members] = await Promise.all([
            prisma.user.findMany({
                where: { orgId, isActive: true, role: { not: 'SOVEREIGN_ADMIN' } },
                select: {
                    id: true, firstName: true, lastName: true, email: true,
                    assignedTasks: {
                        where: { staleAt: null, status: 'COMPLETED', completedAt: { gte: thirtyDaysAgo } },
                        select: {
                            id: true,
                            dueDate:      true,
                            completedAt:  true,
                            clientRating: true,
                            errorType:    true,
                        },
                    },
                },
            }),
            prisma.taskFeedback.groupBy({
                by: ['authorId'],
                where: { orgId, createdAt: { gte: thirtyDaysAgo } },
                _count: { id: true },
            }),
            prisma.teamMember.findMany({
                where: { team: { orgId } },
                select: { userId: true, allocationPct: true },
            }),
        ]);

        const feedMap  = new Map<string, number>();
        for (const f of feedbackCounts) feedMap.set(f.authorId, f._count.id);
        const allocMap = new Map<string, number>();
        for (const m of members) {
            allocMap.set(m.userId, Math.max(allocMap.get(m.userId) ?? 0, m.allocationPct));
        }

        return users.map((u) => {
            const tasks        = u.assignedTasks;
            const completed    = tasks.length;
            const type1Count   = tasks.filter((t) => t.errorType === 'SELF_CORRECTION').length;
            const type2Count   = tasks.filter((t) => t.errorType === 'CLIENT_REPORTED').length;
            const errorCount   = type1Count + type2Count;
            const total        = completed + errorCount;

            const tasksWithDue = tasks.filter((t) => t.dueDate != null && t.completedAt != null);
            const onTimeCount  = tasksWithDue.filter(
                (t) => new Date(t.completedAt!).getTime() <= new Date(t.dueDate!).getTime(),
            ).length;
            const onTimeRate   = tasksWithDue.length > 0
                ? Math.round((onTimeCount / tasksWithDue.length) * 100)
                : null;

            const ratedTasks = tasks.filter((t) => t.clientRating != null);
            const avgRating  = ratedTasks.length > 0
                ? Math.round((ratedTasks.reduce((s, t) => s + t.clientRating!, 0) / ratedTasks.length) * 10) / 10
                : null;

            const disclosureIndex = errorCount > 0
                ? Math.round((type1Count / errorCount) * 100)
                : 100;

            return {
                userId:          u.id,
                firstName:       u.firstName,
                lastName:        u.lastName,
                email:           u.email,
                completedCount:  completed,
                errorCount,
                type1Count,
                type2Count,
                feedbackCount:   feedMap.get(u.id) ?? 0,
                allocationPct:   allocMap.get(u.id) ?? 100,
                efficiency:      total > 0 ? Math.round((completed / total) * 100) : 100,
                onTimeRate,
                avgRating,
                disclosureIndex,
            };
        });
    }

    static async getMyDay(orgId: string, userId: string): Promise<MyDayRow[]> {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const tomorrow = new Date(today.getTime() + 24 * 60 * 60 * 1000);

        const tasks = await prisma.task.findMany({
            where: {
                orgId,
                staleAt: null,
                assignedTo: userId,
                status: { notIn: ['COMPLETED', 'CANCELLED'] },
                OR: [
                    { scheduledDate: { gte: today, lt: tomorrow } },
                    { dueDate:       { gte: today, lt: tomorrow } },
                    { status: 'IN_PROGRESS' },
                ],
            },
            select: {
                id: true, title: true, status: true, priority: true,
                dueDate: true, scheduledDate: true, pickedUpAt: true,
                standardTime: true,
            },
            orderBy: [{ priority: 'desc' }, { dueDate: 'asc' }],
        });

        return tasks.map(t => ({
            taskId: t.id,
            title: t.title,
            status: t.status,
            priority: t.priority,
            dueDate: t.dueDate,
            scheduledDate: t.scheduledDate,
            pickedUpAt: t.pickedUpAt,
            estimatedMinutes: t.standardTime,
        }));
    }

    static async getNotificationSignalMatrix(orgId: string) {
        const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

        const rows = await prisma.notification.groupBy({
            by: ['type', 'isRead'],
            where: { task: { orgId }, createdAt: { gte: thirtyDaysAgo } },
            _count: { id: true },
        });

        const matrix: Record<string, { sent: number; read: number; unread: number }> = {};
        for (const row of rows) {
            if (!matrix[row.type]) matrix[row.type] = { sent: 0, read: 0, unread: 0 };
            matrix[row.type].sent += row._count.id;
            if (row.isRead) matrix[row.type].read   += row._count.id;
            else            matrix[row.type].unread += row._count.id;
        }

        return Object.entries(matrix).map(([type, counts]) => ({
            type,
            ...counts,
            readRate: counts.sent > 0 ? Math.round((counts.read / counts.sent) * 100) : 0,
        }));
    }
}
