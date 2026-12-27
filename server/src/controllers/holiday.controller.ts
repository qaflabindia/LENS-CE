import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { HolidayService } from '../services/holiday.service.js';
import { AppError } from '../lib/app-error.js';

const holidayItemSchema = z.object({
    name: z.string().trim().min(1, 'Holiday name is required'),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}/, 'Date must be in YYYY-MM-DD format'),
    isMandatory: z.boolean().optional(),
});

const createHolidaySetSchema = z.object({
    name: z.string().trim().min(1, 'Calendar name is required'),
    code: z.string().trim().optional(),
    description: z.string().trim().nullable().optional(),
    timezone: z.string().trim().optional(),
    isDefault: z.boolean().optional(),
    holidays: z.array(holidayItemSchema).optional(),
});

const updateHolidaySetSchema = z.object({
    name: z.string().trim().min(1).optional(),
    code: z.string().trim().optional(),
    description: z.string().trim().nullable().optional(),
    timezone: z.string().trim().optional(),
    isDefault: z.boolean().optional(),
});

const addHolidaysSchema = z.object({
    holidays: z.array(holidayItemSchema).min(1, 'At least one holiday is required'),
});

const updateHolidaySchema = z.object({
    name: z.string().trim().min(1).optional(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}/, 'Date must be in YYYY-MM-DD format').optional(),
    isMandatory: z.boolean().optional(),
});

export const getHolidaySets = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const { orgId } = req.user!;
        const sets = await HolidayService.getHolidaySets(orgId);
        res.status(200).json({ status: 'success', data: sets });
    } catch (error) {
        next(error);
    }
};

export const getHolidaySetById = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const { orgId } = req.user!;
        const { id } = req.params;
        const set = await HolidayService.getHolidaySetById(orgId, id);
        res.status(200).json({ status: 'success', data: set });
    } catch (error) {
        next(error);
    }
};

export const createHolidaySet = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const { orgId } = req.user!;
        const parsed = createHolidaySetSchema.parse(req.body);
        const result = await HolidayService.createHolidaySet(orgId, parsed);
        res.status(201).json({ status: 'success', data: result });
    } catch (error) {
        next(error);
    }
};

export const updateHolidaySet = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const { orgId } = req.user!;
        const { id } = req.params;
        const parsed = updateHolidaySetSchema.parse(req.body);
        const result = await HolidayService.updateHolidaySet(orgId, id, parsed);
        res.status(200).json({ status: 'success', data: result });
    } catch (error) {
        next(error);
    }
};

export const deleteHolidaySet = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const { orgId } = req.user!;
        const { id } = req.params;
        await HolidayService.deleteHolidaySet(orgId, id);
        res.status(200).json({ status: 'success', message: 'Holiday calendar deleted successfully' });
    } catch (error) {
        next(error);
    }
};

export const addHolidays = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const { orgId } = req.user!;
        const { id } = req.params;
        const parsed = addHolidaysSchema.parse(req.body);
        const result = await HolidayService.addHolidays(orgId, id, parsed.holidays);
        res.status(200).json({ status: 'success', data: result });
    } catch (error) {
        next(error);
    }
};

export const updateHoliday = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const { orgId } = req.user!;
        const { id, holidayId } = req.params;
        if (!holidayId) {
            throw new AppError('Holiday ID is required', 400);
        }
        const parsed = updateHolidaySchema.parse(req.body);
        const result = await HolidayService.updateHoliday(orgId, id, holidayId, parsed);
        res.status(200).json({ status: 'success', data: result });
    } catch (error) {
        next(error);
    }
};

export const deleteHoliday = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const { orgId } = req.user!;
        const { id, holidayId } = req.params;
        if (!holidayId) {
            throw new AppError('Holiday ID is required', 400);
        }
        await HolidayService.deleteHoliday(orgId, id, holidayId);
        res.status(200).json({ status: 'success', message: 'Holiday removed successfully' });
    } catch (error) {
        next(error);
    }
};

