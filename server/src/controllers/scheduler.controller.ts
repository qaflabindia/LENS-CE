import { Request, Response, NextFunction } from 'express';
import { SchedulerService } from '../services/scheduler.service.js';
import { ScheduleImportService } from '../services/schedule-import.service.js';
import { AppError } from '../lib/app-error.js';

export const createSchedule = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, id: userId } = req.user!; // From auth middleware
        const result = await SchedulerService.createSchedule({
            ...req.body,
            orgId,
            createdById: userId,
        });
        res.status(201).json({
            status: 'success',
            data: result,
        });
    } catch (error) {
        next(error);
    }
};

export const getSchedules = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, role, id: userId } = req.user!;
        const schedules = await SchedulerService.getSchedules(orgId, role === 'CLIENT' ? userId : undefined);
        res.status(200).json({
            status: 'success',
            data: schedules,
        });
    } catch (error) {
        next(error);
    }
};

export const importSchedules = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, id: createdById } = req.user!;
        if (!req.file) {
            return next(new AppError('No file uploaded', 400));
        }
        const summary = await ScheduleImportService.importSchedulesFromBuffer(orgId, createdById, req.file.buffer);
        res.status(200).json({ status: 'success', data: summary });
    } catch (error) {
        next(error);
    }
};

export const updateSchedule = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId } = req.user!;
        const { id } = req.params;
        const result = await SchedulerService.updateSchedule(id, orgId, req.body);
        res.status(200).json({ status: 'success', data: result });
    } catch (error) {
        next(error);
    }
};

export const rollbackSchedule = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId } = req.user!;
        const { id } = req.params;
        const result = await SchedulerService.rollbackSchedule(id, orgId);
        res.status(200).json({
            status: 'success',
            data: result,
        });
    } catch (error) {
        next(error);
    }
};
