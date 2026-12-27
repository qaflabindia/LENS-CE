import { Request, Response, NextFunction } from 'express';
import * as XLSX from 'xlsx';
import type { Prisma, TaskStatus, TaskType } from '@prisma/client';
import { TaskService } from '../services/task.service.js';
import prisma from '../lib/prisma.js';

const parseDateInput = (value: unknown, boundary: 'start' | 'end') => {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const [year, month, day] = value.split('-').map(Number);
    const date = new Date(year, month - 1, day);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
    if (boundary === 'start') {
        date.setHours(0, 0, 0, 0);
    } else {
        date.setHours(23, 59, 59, 999);
    }
    return date;
};

const formatDateLabel = (date: Date) => {
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${date.getFullYear()}-${month}-${day}`;
};

const resolveReportPeriod = (period: unknown, from?: unknown, to?: unknown) => {
    const now = new Date();
    const rawPeriod = typeof period === 'string' ? period.trim().toLowerCase() : '';

    if (rawPeriod === 'today') {
        const since = new Date(now);
        since.setHours(0, 0, 0, 0);
        return { days: 1, since, until: now, label: 'Today' };
    }

    if (rawPeriod === 'custom') {
        const parsedFrom = parseDateInput(from, 'start');
        const parsedTo = parseDateInput(to, 'end');
        if (parsedFrom && parsedTo) {
            const since = parsedFrom <= parsedTo ? parsedFrom : parseDateInput(to, 'start')!;
            const requestedUntil = parsedFrom <= parsedTo ? parsedTo : parseDateInput(from, 'end')!;
            const maxUntil = new Date(since);
            maxUntil.setDate(maxUntil.getDate() + 364);
            maxUntil.setHours(23, 59, 59, 999);
            const until = requestedUntil < maxUntil ? requestedUntil : maxUntil;
            const days = Math.max(1, Math.ceil((until.getTime() - since.getTime()) / (24 * 60 * 60 * 1000)));
            return {
                days,
                since,
                until,
                label: `${formatDateLabel(since)} → ${formatDateLabel(until)}`,
            };
        }
    }

    const days = Math.min(Math.max(Number(period) || 30, 1), 365);
    return {
        days,
        since: new Date(now.getTime() - days * 24 * 60 * 60 * 1000),
        until: now,
        label: `${days}D`,
    };
};

export const getInsights = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, role, id: userId } = req.user!;
        const period = resolveReportPeriod(req.query.period, req.query.from, req.query.to);
        const readQuery = (key: string) => {
            const value = req.query[key];
            return typeof value === 'string' && value.trim() ? value.trim() : undefined;
        };
        const insights = await TaskService.getInsights(
            orgId,
            period.days,
            { role, userId },
            {
                type: readQuery('type'),
                status: readQuery('status'),
                projectId: readQuery('projectId'),
                teamId: readQuery('teamId'),
                assigneeId: readQuery('assigneeId'),
                reviewerId: readQuery('reviewerId'),
                authorityMode: readQuery('authorityMode'),
            },
            period,
        );
        res.status(200).json({ status: 'success', data: insights });
    } catch (error) {
        next(error);
    }
};

export const getExportData = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId } = req.user!;
        const tasks = await TaskService.getTasks(orgId, 'ADMIN', '', { status: 'COMPLETED' });
        res.status(200).json({ status: 'success', data: tasks });
    } catch (error) {
        next(error);
    }
};

export const exportXlsx = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, role, id: userId } = req.user!;
        const period = resolveReportPeriod(req.query.period, req.query.from, req.query.to);
        const { days: periodDays, since, until: now } = period;
        const readQuery = (key: string) => {
            const value = req.query[key];
            return typeof value === 'string' && value.trim() ? value.trim() : undefined;
        };
        const taskTypes = new Set(['SLA', 'ADHOC', 'PROJECT', 'CALL', 'MEETING', 'TRAINING', 'DOWNTIME']);
        const taskStatuses = new Set(['PENDING', 'IN_PROGRESS', 'REVIEW', 'COMPLETED', 'CANCELLED', 'PENDING_REVIEW', 'ON_HOLD']);
        const safeType = readQuery('type');
        const safeStatus = readQuery('status');
        const projectId = readQuery('projectId');
        const teamId = readQuery('teamId');
        const assigneeId = readQuery('assigneeId');
        const reviewerId = readQuery('reviewerId');
        const authorityMode = readQuery('authorityMode');
        const whereClauses: Prisma.TaskWhereInput[] = [
            { orgId, staleAt: null },
            {
                OR: [
                    { createdAt: { gte: since, lte: now } },
                    { scheduledDate: { gte: since, lte: now } },
                    { completedAt: { gte: since, lte: now } },
                ],
            },
        ];

        if (role === 'CLIENT') {
            whereClauses.push({ OR: [{ createdById: userId }, { assignedTo: userId }] });
        } else if (role === 'DOER') {
            whereClauses.push({ assignedTo: userId });
        } else if (role === 'REVIEWER') {
            whereClauses.push({ reviewerId: userId });
        }

        if (safeType && taskTypes.has(safeType)) {
            whereClauses.push({ type: safeType as TaskType });
        }

        if (safeStatus && taskStatuses.has(safeStatus)) {
            whereClauses.push({ status: safeStatus as TaskStatus });
        }

        if (projectId) whereClauses.push({ projectId });
        if (teamId) whereClauses.push({ teamId });
        if (authorityMode) whereClauses.push({ agentAuthorityMode: authorityMode });
        const isAdminOrSovereign = role === 'ADMIN' || role === 'SOVEREIGN_ADMIN';
        if (isAdminOrSovereign && assigneeId) whereClauses.push({ assignedTo: assigneeId });
        if (isAdminOrSovereign && reviewerId) whereClauses.push({ reviewerId });

        const tasks = await prisma.task.findMany({
            where: { AND: whereClauses },
            select: {
                id: true,
                title: true,
                type: true,
                status: true,
                assignedTo: true,
                agentAuthorityMode: true,
                priority: true,
                errorType: true,
                errorQty: true,
                clientRating: true,
                standardTime: true,
                actualHours: true,
                dueDate: true,
                completedAt: true,
                pickedUpAt: true,
                createdAt: true,
                assignee: { select: { firstName: true, lastName: true, email: true } },
                reviewer: { select: { firstName: true, lastName: true, email: true } },
                creator: { select: { firstName: true, lastName: true, email: true } },
            },
            orderBy: { completedAt: 'desc' },
        });

        const uname = (u: any) =>
            u ? [u.firstName, u.lastName].filter(Boolean).join(' ') || u.email : '';
        const minDiff = (a: Date | null, b: Date | null) =>
            a && b ? Math.round((new Date(a).getTime() - new Date(b).getTime()) / 60000) : null;
        const roundOne = (value: number) => Math.round(value * 10) / 10;

        // Sheet 1 — Task Log
        const taskLog = tasks.map(t => ({
            'Task ID':             t.id,
            'Title':               t.title,
            'Type':                t.type,
            'Status':              t.status,
            'Authority':           t.agentAuthorityMode,
            'Priority':            t.priority,
            'Assignee':            uname(t.assignee),
            'Reviewer':            uname(t.reviewer),
            'Client':              uname(t.creator),
            'Created':             t.createdAt?.toISOString() ?? '',
            'Picked Up':           t.pickedUpAt?.toISOString() ?? '',
            'Completed':           t.completedAt?.toISOString() ?? '',
            'Due Date':            t.dueDate?.toISOString() ?? '',
            'Standard Time (min)': t.standardTime ?? '',
            'Actual Hours':        t.actualHours ?? '',
            'Error Type':          t.errorType ?? '',
            'Error Qty':           t.errorQty ?? '',
            'Client Rating':       t.clientRating ?? '',
        }));

        // Sheet 2 — SLA Report
        const slaRows = tasks
            .filter(t => t.pickedUpAt && t.completedAt)
            .map(t => {
                const tat = minDiff(t.completedAt, t.pickedUpAt);
                const onTime = t.dueDate
                    ? new Date(t.completedAt!).getTime() <= new Date(t.dueDate).getTime()
                    : null;
                return {
                    'Task ID':             t.id,
                    'Title':               t.title,
                    'Assignee':            uname(t.assignee),
                    'Standard Time (min)': t.standardTime ?? '',
                    'TAT (min)':           tat ?? '',
                    'Due Date':            t.dueDate?.toISOString() ?? '',
                    'Completed':           t.completedAt?.toISOString() ?? '',
                    'On Time':             onTime == null ? '' : onTime ? 'Yes' : 'No',
                    'SLA Breach':          onTime == null ? '' : onTime ? 'No' : 'Yes',
                };
            });

        // Sheet 3 — Quality Report
        const qualityRows = tasks
            .filter(t => t.errorType)
            .map(t => ({
                'Task ID':    t.id,
                'Title':      t.title,
                'Assignee':   uname(t.assignee),
                'Error Type': t.errorType === 'SELF_CORRECTION'
                    ? 'Type 1 – Self Correction'
                    : 'Type 2 – Client Reported',
                'Error Qty':  t.errorQty ?? '',
                'Completed':  t.completedAt?.toISOString() ?? '',
            }));

        // Sheet 4 — CSAT Report
        const csatLabels = ['', 'Very Poor', 'Poor', 'Good', 'Very Good', 'Excellent'];
        const csatRows = tasks
            .filter(t => t.clientRating != null)
            .map(t => ({
                'Task ID':      t.id,
                'Title':        t.title,
                'Client':       uname(t.creator),
                'Assignee':     uname(t.assignee),
                'Rating (1–5)': t.clientRating,
                'Label':        csatLabels[t.clientRating!] ?? '',
                'Completed':    t.completedAt?.toISOString() ?? '',
            }));

        const heatmapDayMap = new Map<string, typeof tasks>();
        for (const task of tasks) {
            if (!task.completedAt) continue;
            const day = task.completedAt.toISOString().slice(0, 10);
            const rows = heatmapDayMap.get(day) ?? [];
            rows.push(task);
            heatmapDayMap.set(day, rows);
        }
        const heatmapRows = Array.from({ length: periodDays }, (_, index) => {
            const date = new Date(now);
            date.setUTCDate(now.getUTCDate() - (periodDays - index - 1));
            const day = date.toISOString().slice(0, 10);
            const rows = heatmapDayMap.get(day) ?? [];
            const rated = rows.filter(task => task.clientRating != null);
            const avgRating = rated.length > 0
                ? roundOne(rated.reduce((sum, task) => sum + task.clientRating!, 0) / rated.length)
                : null;
            const type1 = rows.filter(task => task.errorType === 'SELF_CORRECTION').length;
            const type2 = rows.filter(task => task.errorType === 'CLIENT_REPORTED').length;
            const qualitySignal = type2 > 0 ? 'Red' : type1 > 0 ? 'Amber' : rows.length > 0 ? 'Green' : 'Empty';
            const ratingSignal = avgRating == null ? null : avgRating >= 4 ? 'Green' : avgRating >= 3 ? 'Amber' : 'Red';
            return {
                'Date':              day,
                'Signal':            ratingSignal ?? qualitySignal,
                'Signal Source':     ratingSignal ? 'Customer Rating' : rows.length > 0 ? 'Quality/Error' : 'No Activity',
                'Completed':         rows.length,
                'Hours':             roundOne(rows.reduce((sum, task) => sum + (task.actualHours ?? 0) / 60, 0)),
                'Avg CSAT':          avgRating ?? '',
                'Rated Tasks':       rated.length,
                'No Error Tasks':    rows.filter(task => !task.errorType).length,
                'Type 1 Errors':     type1,
                'Type 2 Errors':     type2,
                'Representative Task': rows[0]?.title ?? '',
            };
        });

        // Sheet 5 — Employee Performance
        const completedForPerformance = tasks.filter((task) => task.status === 'COMPLETED');
        const assigneeIds = [...new Set(completedForPerformance.map((task) => task.assignedTo).filter((id): id is string => Boolean(id)))];
        const allocations = assigneeIds.length > 0
            ? await prisma.teamMember.findMany({
                where: {
                    userId: { in: assigneeIds },
                    leftAt: null,
                    team: { orgId, ...(teamId ? { id: teamId } : {}) },
                },
                select: { userId: true, allocationPct: true },
            })
            : [];
        const allocationByUser = new Map<string, number>();
        for (const membership of allocations) {
            allocationByUser.set(
                membership.userId,
                Math.max(allocationByUser.get(membership.userId) ?? 0, membership.allocationPct),
            );
        }
        const performanceByUser = new Map<string, typeof completedForPerformance>();
        for (const task of completedForPerformance) {
            const key = task.assignedTo ?? 'UNASSIGNED';
            const rows = performanceByUser.get(key) ?? [];
            rows.push(task);
            performanceByUser.set(key, rows);
        }
        const perfRows = Array.from(performanceByUser.entries()).map(([userId, rows]) => {
            const first = rows[0];
            const type1Count = rows.filter((task) => task.errorType === 'SELF_CORRECTION').length;
            const type2Count = rows.filter((task) => task.errorType === 'CLIENT_REPORTED').length;
            const errorCount = type1Count + type2Count;
            const withDue = rows.filter((task) => task.dueDate && task.completedAt);
            const onTime = withDue.filter((task) =>
                new Date(task.completedAt!).getTime() <= new Date(task.dueDate!).getTime(),
            ).length;
            const ratings = rows
                .map((task) => task.clientRating)
                .filter((rating): rating is number => rating != null);
            return {
                'Name':             uname(first.assignee) || 'Unassigned',
                'Email':            first.assignee?.email ?? '',
                'Completed':        rows.length,
                'Type 1 Errors':    type1Count,
                'Type 2 Errors':    type2Count,
                'Total Errors':     errorCount,
                'Efficiency %':     rows.length + errorCount > 0
                    ? Math.round((rows.length / (rows.length + errorCount)) * 100)
                    : 100,
                'On-Time %':        withDue.length > 0 ? Math.round((onTime / withDue.length) * 100) : '',
                'Avg CSAT ★':       ratings.length > 0
                    ? roundOne(ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length)
                    : '',
                'Disclosure Index': errorCount > 0 ? Math.round((type1Count / errorCount) * 100) : 100,
                'Allocation %':     allocationByUser.get(userId) ?? 100,
            };
        });

        const wb = XLSX.utils.book_new();
        const addSheet = (sheetName: string, rows: Record<string, any>[]) => {
            const ws = rows.length
                ? XLSX.utils.json_to_sheet(rows)
                : XLSX.utils.aoa_to_sheet([['No data in this period']]);
            XLSX.utils.book_append_sheet(wb, ws, sheetName);
        };

        addSheet('Task Log', taskLog);
        addSheet('SLA Report', slaRows);
        addSheet('Quality Report', qualityRows);
        addSheet('CSAT Report', csatRows);
        addSheet('Productivity Heatmap', heatmapRows);
        addSheet('Employee Performance', perfRows);

        const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
        const filename = `LENS_Report_${periodDays}d_${new Date().toISOString().slice(0, 10)}.xlsx`;

        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.send(buf);
    } catch (error) {
        next(error);
    }
};
