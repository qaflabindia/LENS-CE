import { Request, Response, NextFunction } from 'express';
import { NotificationService } from '../services/notification.service.js';
import { AppError } from '../lib/app-error.js';

export const getMyNotifications = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { id: userId } = req.user!;
        const limitRaw = Number(req.query.limit);
        const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.floor(limitRaw) : undefined;
        const notifications = await NotificationService.getMyNotifications(userId, limit);
        res.status(200).json({ status: 'success', data: notifications });
    } catch (error) {
        next(error);
    }
};

export const registerDevice = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { id: userId, orgId } = req.user!;
        const { token, platform } = req.body as { token?: string; platform?: string };
        if (!token || typeof token !== 'string') {
            throw new AppError('Device token is required', 400);
        }
        await NotificationService.registerDevice(userId, orgId, token, platform === 'android' ? 'android' : 'ios');
        res.status(200).json({ status: 'success', data: null });
    } catch (error) {
        next(error);
    }
};

export const unregisterDevice = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { id: userId } = req.user!;
        const token = req.params.token?.trim();
        if (!token) {
            throw new AppError('Device token is required', 400);
        }
        await NotificationService.unregisterDevice(userId, token);
        res.status(200).json({ status: 'success', data: null });
    } catch (error) {
        next(error);
    }
};

export const markAsRead = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { id: userId } = req.user!;
        const { id } = req.params;
        const updated = await NotificationService.markAsRead(id, userId);
        if (!updated) {
            throw new AppError('Notification not found', 404);
        }
        res.status(200).json({ status: 'success', data: null });
    } catch (error) {
        next(error);
    }
};

export const snoozeTaskHeartbeat = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { id: userId, orgId } = req.user!;
        const { taskId } = req.params;
        const result = await NotificationService.snoozeTaskHeartbeat(taskId, orgId, userId);
        if (!result) {
            throw new AppError('Task not found', 404);
        }
        res.status(200).json({ status: 'success', data: result });
    } catch (error) {
        next(error);
    }
};

export const stopTaskHeartbeat = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { id: userId, orgId } = req.user!;
        const { taskId } = req.params;
        const stopped = await NotificationService.stopTaskHeartbeat(taskId, orgId, userId);
        if (!stopped) {
            throw new AppError('Task not found', 404);
        }
        res.status(200).json({ status: 'success', data: { taskId } });
    } catch (error) {
        next(error);
    }
};
