import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
    createdTasks: [] as any[],
    reviewerNotifications: [] as any[],
    orgFiscalYearStart: null as Date | null,
    orgFiscalYearEnd: null as Date | null,
    userHolidaySetId: null as string | null,
    defaultHolidaySetId: null as string | null,
    mockHolidays: [] as any[],
}));

const notifyFirstAssignment = vi.hoisted(() => vi.fn());
const getOccurrences = vi.hoisted(() => vi.fn(() => ([
    new Date('2026-04-20T00:00:00.000Z'),
    new Date('2026-04-21T00:00:00.000Z'),
    new Date('2026-04-22T00:00:00.000Z'),
])));

vi.mock('../lib/prisma.js', () => ({
    default: {
        organization: {
            findUnique: vi.fn(async () => ({
                fiscalYearStart: state.orgFiscalYearStart,
                fiscalYearEnd: state.orgFiscalYearEnd,
            })),
        },
        user: {
            findUnique: vi.fn(async () => ({
                holidaySetId: state.userHolidaySetId,
            })),
        },
        holidaySet: {
            findFirst: vi.fn(async () => (state.defaultHolidaySetId ? { id: state.defaultHolidaySetId } : null)),
        },
        holiday: {
            findMany: vi.fn(async () => state.mockHolidays),
        },
        scheduleRequest: {
            findUnique: vi.fn(async () => ({
                orgId: 'org-1',
                assignedTo: 'doer-1',
                startDate: new Date('2026-04-20T00:00:00.000Z'),
                endDate: new Date('2026-04-22T00:00:00.000Z'),
                holidaySetId: null,
            })),
        },
        $transaction: vi.fn(async (callback: any) => {
            const existingSchedule = {
                id: 'schedule-1',
                orgId: 'org-1',
                projectId: 'project-1',
                title: 'Daily Sales MIS',
                description: 'Recurring SLA task',
                narration: 'Narration',
                type: 'SLA',
                priority: 'MEDIUM',
                standardQty: 1,
                standardTime: 60,
                frequency: 'd',
                startDate: new Date('2026-04-20T00:00:00.000Z'),
                endDate: new Date('2026-04-22T00:00:00.000Z'),
                dueTime: '17:00',
                assignedTo: 'doer-1',
                teamId: null,
                reviewerId: 'reviewer-1',
                createdById: 'client-1',
                _count: { tasks: 1 },
            };
            const tx = {
                scheduleRequest: {
                    create: vi.fn(async ({ data }: any) => ({
                        id: 'schedule-1',
                        ...data,
                    })),
                    findUnique: vi.fn(async () => existingSchedule),
                    update: vi.fn(async ({ data }: any) => ({
                        ...existingSchedule,
                        ...Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined)),
                    })),
                },
                task: {
                    createMany: vi.fn(async ({ data }: any) => {
                        state.createdTasks = data.map((entry: any) => ({ ...entry }));
                        return { count: state.createdTasks.length };
                    }),
                    deleteMany: vi.fn(async () => ({ count: 0 })),
                    findFirst: vi.fn(async ({ where }: any) => {
                        if (where?.id) {
                            return { sequenceId: 'sequence-1' };
                        }
                        return { id: 'origin-task-1', originTaskId: 'origin-task-1', sequenceId: 'sequence-1' };
                    }),
                    findMany: vi.fn(async () => state.createdTasks.map((entry: any) => ({
                        id: entry.id,
                        title: entry.title,
                    }))),
                },
                notification: {
                    createMany: vi.fn(async ({ data }: any) => {
                        state.reviewerNotifications.push(...data);
                        return { count: data.length };
                    }),
                },
            };
            return callback(tx);
        }),
    },
}));

vi.mock('../utils/workdayCalculator.js', () => ({
    WorkdayCalculator: {
        getOccurrences,
        formatDateKey: (date: Date) => {
            const year = date.getFullYear();
            const month = String(date.getMonth() + 1).padStart(2, '0');
            const day = String(date.getDate()).padStart(2, '0');
            return `${year}-${month}-${day}`;
        },
    },
}));

vi.mock('./team-resolver.service.js', () => ({
    TeamResolverService: {
        resolveAssignmentContext: vi.fn(async () => ({
            teamId: null,
            reviewerId: null,
        })),
    },
}));

vi.mock('./notification.service.js', () => ({
    NotificationService: {
        notifyFirstAssignment,
    },
}));

describe('SchedulerService notification normalization', async () => {
    const { SchedulerService } = await import('./scheduler.service.js');

    beforeEach(() => {
        state.createdTasks = [];
        state.reviewerNotifications = [];
        state.orgFiscalYearStart = null;
        state.orgFiscalYearEnd = null;
        state.userHolidaySetId = null;
        state.defaultHolidaySetId = null;
        state.mockHolidays = [];
        notifyFirstAssignment.mockReset();
        getOccurrences.mockClear();
        getOccurrences.mockReturnValue([
            new Date('2026-04-20T00:00:00.000Z'),
            new Date('2026-04-21T00:00:00.000Z'),
            new Date('2026-04-22T00:00:00.000Z'),
        ]);
    });

    it('emits one canonical first-assignment signal for recurring schedules', async () => {
        await SchedulerService.createSchedule({
            orgId: 'org-1',
            projectId: 'project-1',
            title: 'Daily Sales MIS',
            description: 'Recurring SLA task',
            narration: 'Narration',
            type: 'SLA',
            priority: 'MEDIUM',
            standardQty: 1,
            standardTime: 60,
            frequency: 'd',
            startDate: '2026-04-20T00:00:00.000Z',
            endDate: '2026-04-22T00:00:00.000Z',
            assignedTo: 'doer-1',
            dueTime: '17:00',
            createdById: 'client-1',
        });

        expect(state.createdTasks).toHaveLength(3);
        expect(notifyFirstAssignment).toHaveBeenCalledTimes(1);
        expect(notifyFirstAssignment).toHaveBeenCalledWith(expect.objectContaining({
            orgId: 'org-1',
            assigneeUserId: 'doer-1',
            taskId: state.createdTasks[0].id,
            taskTitle: 'Daily Sales MIS',
        }));
    });

    it('uses fiscal context and does not emit reviewer notifications for regenerated schedule tasks', async () => {
        state.orgFiscalYearStart = new Date('2026-04-01T00:00:00.000Z');
        state.orgFiscalYearEnd = new Date('2027-03-31T00:00:00.000Z');

        await SchedulerService.updateSchedule('schedule-1', 'org-1', {
            endDate: '2026-04-22T00:00:00.000Z',
        });

        expect(getOccurrences).toHaveBeenCalledWith(
            'd',
            expect.any(Date),
            new Date('2026-04-22T00:00:00.000Z'),
            expect.objectContaining({
                fyStart: state.orgFiscalYearStart,
                fyEnd: state.orgFiscalYearEnd,
            }),
        );
        expect(state.createdTasks).toHaveLength(3);
        expect(state.reviewerNotifications).toHaveLength(0);
        expect(notifyFirstAssignment).toHaveBeenCalledTimes(1);
        expect(notifyFirstAssignment).toHaveBeenCalledWith(expect.objectContaining({
            orgId: 'org-1',
            assigneeUserId: 'doer-1',
            taskId: state.createdTasks[0].id,
            taskTitle: 'Daily Sales MIS',
        }));
    });

    it('resolves assignee holiday set and passes holiday dates to WorkdayCalculator', async () => {
        state.userHolidaySetId = 'set-delhi';
        state.mockHolidays = [
            { id: 'h-1', date: new Date('2026-04-21T00:00:00.000Z'), name: 'Regional Holiday', isMandatory: true },
        ];

        await SchedulerService.createSchedule({
            orgId: 'org-1',
            projectId: 'project-1',
            title: 'Daily Sales MIS',
            description: 'Recurring SLA task',
            narration: 'Narration',
            type: 'SLA',
            priority: 'MEDIUM',
            standardQty: 1,
            standardTime: 60,
            frequency: 'd',
            startDate: '2026-04-20T00:00:00.000Z',
            endDate: '2026-04-22T00:00:00.000Z',
            assignedTo: 'doer-1',
            dueTime: '17:00',
            createdById: 'client-1',
        });

        expect(getOccurrences).toHaveBeenCalledWith(
            'd',
            new Date('2026-04-20T00:00:00.000Z'),
            new Date('2026-04-22T00:00:00.000Z'),
            expect.objectContaining({
                holidays: new Set(['2026-04-21']),
            }),
        );
    });
});
