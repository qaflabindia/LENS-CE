import { Request, Response, NextFunction } from 'express';
import prisma from '../lib/prisma.js';
import { WorkforceService } from '../services/workforce.service.js';

export const getLiveness = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId } = req.user!;
        const data = await WorkforceService.getLiveness(orgId);
        res.json({ status: 'success', data });
    } catch (err) { next(err); }
};

export const getPortfolio = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId } = req.user!;
        const data = await WorkforceService.getPortfolio(orgId);
        res.json({ status: 'success', data });
    } catch (err) { next(err); }
};

export const getExceptions = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId } = req.user!;
        const limit = Math.min(Number(req.query.limit) || 50, 200);
        const data = await WorkforceService.getExceptions(orgId, limit);
        res.json({ status: 'success', data });
    } catch (err) { next(err); }
};

export const getPerformance = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId } = req.user!;
        const data = await WorkforceService.getPerformance(orgId);
        res.json({ status: 'success', data });
    } catch (err) { next(err); }
};

export const getMyDay = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId, id: userId } = req.user!;
        const data = await WorkforceService.getMyDay(orgId, userId);
        res.json({ status: 'success', data });
    } catch (err) { next(err); }
};

export const getNotificationSignals = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId } = req.user!;
        const data = await WorkforceService.getNotificationSignalMatrix(orgId);
        res.json({ status: 'success', data });
    } catch (err) { next(err); }
};

export const updateWorksiteType = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId } = req.user!;
        const { userId } = req.params;
        const { worksiteType } = req.body as { worksiteType: string };

        const allowed = ['ONSITE', 'REMOTE', 'HYBRID'];
        if (!allowed.includes(worksiteType)) {
            res.status(400).json({ status: 'fail', message: `worksiteType must be one of ${allowed.join(', ')}` });
            return;
        }

        const updated = await prisma.user.update({
            where: { id: userId, orgId },
            data: { worksiteType: worksiteType as any },
            select: { id: true, worksiteType: true },
        });
        res.json({ status: 'success', data: updated });
    } catch (err) { next(err); }
};
