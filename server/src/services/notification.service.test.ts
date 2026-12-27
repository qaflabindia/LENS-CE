import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
    notifications: [] as Array<any>,
}));

const matchesWhere = (where: any, record: any) => {
    if (!where) return true;
    if (where.userId && record.userId !== where.userId) return false;
    if (where.taskId && record.taskId !== where.taskId) return false;
    if (where.type && record.type !== where.type) return false;
    if (where.message?.contains && !String(record.message || '').includes(where.message.contains)) return false;
    if (where.createdAt?.gte && new Date(record.createdAt).getTime() < new Date(where.createdAt).getTime()) return false;
    if (where.OR) {
        const matchesAny = where.OR.some((cond: any) => {
            if ('task' in cond) {
                if (cond.task === null) {
                    return !record.task;
                }
                if (cond.task.staleAt === null) {
                    return record.task && record.task.staleAt === null;
                }
            }
            return true;
        });
        if (!matchesAny) return false;
    }
    return true;
};

vi.mock('../lib/prisma.js', () => ({
    default: {
        notification: {
            findFirst: vi.fn(async ({ where }: any) => {
                return state.notifications.find((record) => matchesWhere(where, record)) ?? null;
            }),
            findMany: vi.fn(async ({ where, orderBy, take }: any) => {
                let rows = state.notifications.filter((record) => matchesWhere(where, record));
                if (orderBy?.createdAt === 'desc') {
                    rows = rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
                }
                if (typeof take === 'number') {
                    rows = rows.slice(0, take);
                }
                return rows;
            }),
            create: vi.fn(async ({ data }: any) => {
                const created = {
                    id: `notif-${state.notifications.length + 1}`,
                    isRead: false,
                    createdAt: new Date(),
                    ...data,
                };
                state.notifications.push(created);
                return created;
            }),
        },
        task: {
            findMany: vi.fn(async () => []),
        },
    },
}));

vi.mock('../lib/socket.js', () => ({
    emitToUser: vi.fn(),
}));

describe('NotificationService assignment dedupe', async () => {
    const { NotificationService } = await import('./notification.service.js');

    beforeEach(() => {
        state.notifications.length = 0;
    });

    it('creates only one first-assignment notification per task-user pair', async () => {
        await NotificationService.notifyFirstAssignment({
            orgId: 'org-1',
            taskId: 'task-1',
            taskTitle: 'Daily Sales MIS',
            assigneeUserId: 'doer-1',
            dueDate: new Date('2026-04-20T09:30:00.000Z'),
        });

        await NotificationService.notifyFirstAssignment({
            orgId: 'org-1',
            taskId: 'task-1',
            taskTitle: 'Daily Sales MIS',
            assigneeUserId: 'doer-1',
            dueDate: new Date('2026-04-20T09:30:00.000Z'),
        });

        expect(state.notifications).toHaveLength(1);
        expect(state.notifications[0]?.type).toBe('TASK_ASSIGNED');
        expect(state.notifications[0]?.message).toContain('[FIRST_ASSIGNMENT]');
    });

    it('suppresses sequence-required when queue-entered already emitted assignment notice', async () => {
        await NotificationService.notifyQueueEntered({
            orgId: 'org-1',
            taskId: 'task-1',
            taskTitle: 'Daily Sales MIS',
            assigneeUserId: 'doer-1',
        });

        await NotificationService.notifySequenceRequired({
            orgId: 'org-1',
            taskId: 'task-1',
            taskTitle: 'Daily Sales MIS',
            assigneeUserId: 'doer-1',
            sequenceId: null,
        });

        expect(state.notifications).toHaveLength(1);
        expect(state.notifications[0]?.message).toContain('[QUEUE_ENTERED]');
    });

    it('returns an intelligent deduped notification feed ranked by severity', async () => {
        state.notifications.push(
            {
                id: 'n1',
                userId: 'doer-1',
                orgId: 'org-1',
                taskId: 'task-a',
                type: 'TASK_ASSIGNED',
                message: '[FIRST_ASSIGNMENT] New assignment: A.',
                isRead: false,
                createdAt: new Date('2026-04-20T10:00:00.000Z'),
            },
            {
                id: 'n2',
                userId: 'doer-1',
                orgId: 'org-1',
                taskId: 'task-a',
                type: 'TASK_ASSIGNED',
                message: '[FIRST_ASSIGNMENT] New assignment: A.',
                isRead: false,
                createdAt: new Date('2026-04-20T10:01:00.000Z'),
            },
            {
                id: 'n3',
                userId: 'doer-1',
                orgId: 'org-1',
                taskId: 'task-b',
                type: 'TASK_OVERDUE',
                message: 'CRITICAL: Mission B has exceeded SLA.',
                isRead: false,
                createdAt: new Date('2026-04-20T10:02:00.000Z'),
            },
        );

        const feed = await NotificationService.getMyNotifications('doer-1', 10);
        expect(feed).toHaveLength(2);
        expect(feed[0]?.type).toBe('TASK_OVERDUE');
        expect(feed[0]?.intelligence?.severity).toBe('critical');
        expect(feed[1]?.taskId).toBe('task-a');
        expect(feed[1]?.dedupeCount).toBe(2);
        expect(feed[1]?.marker).toBe('FIRST_ASSIGNMENT');
    });

    it('excludes notifications for stale tasks', async () => {
        state.notifications.push(
            {
                id: 'n-not-stale',
                userId: 'doer-2',
                orgId: 'org-1',
                taskId: 'task-not-stale',
                task: { staleAt: null },
                type: 'TASK_ASSIGNED',
                message: '[FIRST_ASSIGNMENT] New assignment: Not Stale.',
                isRead: false,
                createdAt: new Date(),
            },
            {
                id: 'n-stale',
                userId: 'doer-2',
                orgId: 'org-1',
                taskId: 'task-stale',
                task: { staleAt: new Date() },
                type: 'TASK_ASSIGNED',
                message: '[FIRST_ASSIGNMENT] New assignment: Stale.',
                isRead: false,
                createdAt: new Date(),
            },
            {
                id: 'n-global',
                userId: 'doer-2',
                orgId: 'org-1',
                taskId: null,
                task: null,
                type: 'TASK_ASSIGNED',
                message: '[FIRST_ASSIGNMENT] New assignment: Global.',
                isRead: false,
                createdAt: new Date(),
            }
        );

        const feed = await NotificationService.getMyNotifications('doer-2', 10);
        expect(feed).toHaveLength(2);
        const ids = feed.map(n => n.id);
        expect(ids).toContain('n-not-stale');
        expect(ids).toContain('n-global');
        expect(ids).not.toContain('n-stale');
    });
});
