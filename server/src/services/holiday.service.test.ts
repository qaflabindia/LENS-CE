import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HolidayService } from './holiday.service.js';
import { AppError } from '../lib/app-error.js';

const state = vi.hoisted(() => ({
    holidaySets: [] as any[],
    holidays: [] as any[],
    users: [] as any[],
}));

vi.mock('../lib/prisma.js', () => ({
    default: {
        holidaySet: {
            findMany: vi.fn(async ({ where }: any) => {
                return state.holidaySets.filter((s) => s.orgId === where.orgId);
            }),
            findFirst: vi.fn(async ({ where }: any) => {
                return state.holidaySets.find((s) => s.id === where.id && (!where.orgId || s.orgId === where.orgId)) || null;
            }),
            findUnique: vi.fn(async ({ where }: any) => {
                if (where.id) return state.holidaySets.find((s) => s.id === where.id) || null;
                if (where.orgId_code) {
                    return state.holidaySets.find(
                        (s) => s.orgId === where.orgId_code.orgId && s.code === where.orgId_code.code,
                    ) || null;
                }
                return null;
            }),
            create: vi.fn(async ({ data }: any) => {
                const newSet = { id: `set-${Date.now()}`, ...data, holidays: [] };
                state.holidaySets.push(newSet);
                return newSet;
            }),
            update: vi.fn(async ({ where, data }: any) => {
                const idx = state.holidaySets.findIndex((s) => s.id === where.id);
                if (idx !== -1) {
                    state.holidaySets[idx] = { ...state.holidaySets[idx], ...data };
                    return state.holidaySets[idx];
                }
                return null;
            }),
            updateMany: vi.fn(async ({ where, data }: any) => {
                let count = 0;
                for (const s of state.holidaySets) {
                    if (s.orgId === where.orgId && (where.isDefault === undefined || s.isDefault === where.isDefault)) {
                        Object.assign(s, data);
                        count++;
                    }
                }
                return { count };
            }),
            delete: vi.fn(async ({ where }: any) => {
                const idx = state.holidaySets.findIndex((s) => s.id === where.id);
                if (idx !== -1) {
                    const [deleted] = state.holidaySets.splice(idx, 1);
                    return deleted;
                }
                return null;
            }),
        },
        holiday: {
            createMany: vi.fn(async ({ data }: any) => {
                state.holidays.push(...data);
                return { count: data.length };
            }),
            findFirst: vi.fn(async ({ where }: any) => {
                return state.holidays.find((h) => h.id === where.id && (!where.holidaySetId || h.holidaySetId === where.holidaySetId)) || null;
            }),
            update: vi.fn(async ({ where, data }: any) => {
                const idx = state.holidays.findIndex((h) => h.id === where.id);
                if (idx !== -1) {
                    state.holidays[idx] = { ...state.holidays[idx], ...data };
                    return state.holidays[idx];
                }
                return null;
            }),
            delete: vi.fn(async ({ where }: any) => {
                const idx = state.holidays.findIndex((h) => h.id === where.id);
                if (idx !== -1) {
                    const [deleted] = state.holidays.splice(idx, 1);
                    return deleted;
                }
                return null;
            }),
        },
        $transaction: vi.fn(async (cb: any) => {
            const tx = (await import('../lib/prisma.js')).default;
            return cb(tx);
        }),
    },
}));

describe('HolidayService', () => {
    beforeEach(() => {
        state.holidaySets = [];
        state.holidays = [];
        state.users = [];
    });

    it('creates a holiday set with normalized code and holidays', async () => {
        const result = await HolidayService.createHolidaySet('org-1', {
            name: 'India Regional 2026',
            holidays: [
                { name: 'Republic Day', date: '2026-01-26', isMandatory: true },
                { name: 'Independence Day', date: '2026-08-15', isMandatory: true },
            ],
        });

        expect(result).toBeDefined();
        expect(state.holidaySets).toHaveLength(1);
        expect(state.holidaySets[0].code).toBe('INDIA_REGIONAL_2026');
        expect(state.holidays).toHaveLength(2);
    });

    it('blocks duplicate holiday set codes within the same organization', async () => {
        state.holidaySets.push({
            id: 'set-existing',
            orgId: 'org-1',
            name: 'India Regional 2026',
            code: 'INDIA_REGIONAL_2026',
            isDefault: false,
        });

        await expect(
            HolidayService.createHolidaySet('org-1', {
                name: 'India Regional 2026',
            }),
        ).rejects.toThrow(AppError);
    });

    it('unsets previous default calendar when new default is created', async () => {
        state.holidaySets.push({
            id: 'set-old-default',
            orgId: 'org-1',
            name: 'Old Default',
            code: 'OLD_DEFAULT',
            isDefault: true,
        });

        await HolidayService.createHolidaySet('org-1', {
            name: 'New Default',
            isDefault: true,
        });

        const oldDefault = state.holidaySets.find((s) => s.id === 'set-old-default');
        expect(oldDefault?.isDefault).toBe(false);
    });

    it('blocks deletion of holiday set if users are mapped to it', async () => {
        state.holidaySets.push({
            id: 'set-assigned',
            orgId: 'org-1',
            name: 'Assigned Set',
            code: 'ASSIGNED_SET',
            _count: { users: 2 },
        });

        await expect(HolidayService.deleteHolidaySet('org-1', 'set-assigned')).rejects.toThrow(
            'Cannot delete holiday calendar: it is currently assigned to 2 user(s)',
        );
    });

    it('successfully adds new holidays to an existing calendar', async () => {
        state.holidaySets.push({
            id: 'set-1',
            orgId: 'org-1',
            name: 'Main Calendar',
            code: 'MAIN',
        });

        const res = await HolidayService.addHolidays('org-1', 'set-1', [
            { name: 'Diwali', date: '2026-11-08', isMandatory: true },
        ]);

        expect(res.count).toBe(1);
        expect(state.holidays).toHaveLength(1);
        expect(state.holidays[0].name).toBe('Diwali');
    });

    it('successfully updates an existing holiday', async () => {
        state.holidaySets.push({
            id: 'set-1',
            orgId: 'org-1',
            name: 'Main Calendar',
            code: 'MAIN',
        });
        state.holidays.push({
            id: 'h-1',
            holidaySetId: 'set-1',
            name: 'Diwali',
            date: new Date('2026-11-08T00:00:00.000Z'),
            isMandatory: true,
        });

        const updated = await HolidayService.updateHoliday('org-1', 'set-1', 'h-1', {
            name: 'Deepavali Festival',
            isMandatory: false,
        });

        expect(updated).toBeDefined();
        expect(updated?.name).toBe('Deepavali Festival');
        expect(updated?.isMandatory).toBe(false);
    });
});

