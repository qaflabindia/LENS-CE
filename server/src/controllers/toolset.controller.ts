import { Request, Response, NextFunction } from 'express';
import { ToolsetService } from '../services/toolset.service.js';
import { AppError } from '../lib/app-error.js';

export const listToolsets = async (_req: Request, res: Response, next: NextFunction) => {
    try {
        const toolsets = await ToolsetService.listAll();
        res.status(200).json({ status: 'success', data: toolsets });
    } catch (err) {
        next(err);
    }
};

export const enableToolset = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { role, id: userId } = req.user!;
        const { name } = req.params;
        const toolset = await ToolsetService.enable(name, { userId, role });
        res.status(200).json({ status: 'success', data: toolset });
    } catch (err: any) {
        next(err instanceof AppError ? err : new AppError(err.message || 'Failed to enable toolset', 400));
    }
};

export const disableToolset = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { role, id: userId } = req.user!;
        if (role !== 'SOVEREIGN_ADMIN') {
            throw new AppError('Only Sovereign Admin can disable a toolset.', 403);
        }
        const { name } = req.params;
        const toolset = await ToolsetService.disable(name, { userId, role });
        res.status(200).json({ status: 'success', data: toolset });
    } catch (err: any) {
        next(err instanceof AppError ? err : new AppError(err.message || 'Failed to disable toolset', 400));
    }
};
