import { describe, expect, it, vi, beforeEach } from 'vitest';
import { getInsights, getExportData } from './reports.controller.js';
import { TaskService } from '../services/task.service.js';

vi.mock('../services/task.service.js', () => ({
    TaskService: {
        getInsights: vi.fn(),
        getTasks: vi.fn(),
    },
}));

vi.mock('../lib/prisma.js', () => ({
    default: {
        task: {
            findMany: vi.fn().mockResolvedValue([]),
        },
        teamMember: {
            findMany: vi.fn().mockResolvedValue([]),
        },
    },
}));

describe('ReportsController', () => {
    let mockReq: any;
    let mockRes: any;
    let mockNext: any;

    beforeEach(() => {
        vi.clearAllMocks();
        mockReq = {
            user: {
                id: 'user-1',
                orgId: 'org-1',
                role: 'ADMIN',
            },
            query: {},
        };
        mockRes = {
            status: vi.fn().mockReturnThis(),
            json: vi.fn().mockReturnThis(),
            setHeader: vi.fn(),
            send: vi.fn(),
        };
        mockNext = vi.fn();
    });

    it('getInsights calls TaskService.getInsights with multi-tenant orgId and resolved period', async () => {
        const mockInsights = {
            totalVolume: 42,
            totalHours: 120,
            qualityRate: 98,
            efficiencyRate: 95,
        };
        (TaskService.getInsights as any).mockResolvedValue(mockInsights);

        mockReq.query = {
            period: '30',
            type: 'SLA',
            status: 'COMPLETED',
        };

        await getInsights(mockReq, mockRes, mockNext);

        expect(TaskService.getInsights).toHaveBeenCalledTimes(1);
        expect(TaskService.getInsights).toHaveBeenCalledWith(
            'org-1',
            30,
            { role: 'ADMIN', userId: 'user-1' },
            expect.objectContaining({ type: 'SLA', status: 'COMPLETED' }),
            expect.objectContaining({ days: 30 }),
        );
        expect(mockRes.status).toHaveBeenCalledWith(200);
        expect(mockRes.json).toHaveBeenCalledWith({
            status: 'success',
            data: mockInsights,
        });
    });

    it('getInsights supports custom date range', async () => {
        (TaskService.getInsights as any).mockResolvedValue({ totalVolume: 10 });

        mockReq.query = {
            period: 'custom',
            from: '2026-05-01',
            to: '2026-05-15',
        };

        await getInsights(mockReq, mockRes, mockNext);

        expect(TaskService.getInsights).toHaveBeenCalledWith(
            'org-1',
            15,
            { role: 'ADMIN', userId: 'user-1' },
            expect.anything(),
            expect.objectContaining({
                days: 15,
                label: '2026-05-01 → 2026-05-15',
            }),
        );
    });

    it('getExportData returns completed tasks for export', async () => {
        const mockTasks = [{ id: 'task-1', title: 'Monthly Reconciliation' }];
        (TaskService.getTasks as any).mockResolvedValue(mockTasks);

        await getExportData(mockReq, mockRes, mockNext);

        expect(TaskService.getTasks).toHaveBeenCalledWith('org-1', 'ADMIN', '', { status: 'COMPLETED' });
        expect(mockRes.status).toHaveBeenCalledWith(200);
        expect(mockRes.json).toHaveBeenCalledWith({
            status: 'success',
            data: mockTasks,
        });
    });
});

