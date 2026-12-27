import { z } from 'zod';

const DUE_TIME_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

export const createScheduleSchema = z.object({
    body: z.object({
        projectId: z.string().min(1, 'projectId is required'),
        title: z.string().min(3, 'title is too short'),
        description: z.string().optional(),
        narration: z.string().optional(),
        type: z.enum(['SLA', 'ADHOC', 'PROJECT', 'CALL', 'MEETING', 'TRAINING', 'DOWNTIME']),
        priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']),
        standardQty: z.number().min(1, 'standardQty must be >= 1'),
        standardTime: z.number().min(1, 'standardTime must be >= 1'),
        frequency: z.string().min(1, 'frequency is required'),
        startDate: z.string().datetime('startDate must be ISO datetime').or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'startDate must be YYYY-MM-DD or ISO datetime')),
        endDate: z.string().datetime('endDate must be ISO datetime').or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'endDate must be YYYY-MM-DD or ISO datetime')),
        assignedTo: z.string().uuid('assignedTo must be a valid UUID').optional().nullable(),
        dueTime: z.string().regex(DUE_TIME_REGEX, 'dueTime must be in HH:mm format').optional().nullable(),
    }),
});

