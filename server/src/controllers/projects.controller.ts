import { Request, Response, NextFunction } from 'express';
import prisma from '../lib/prisma.js';

export const getProjects = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { orgId } = req.user!;
        const projects = await prisma.project.findMany({
            where: { orgId }
        });
        res.status(200).json({ status: 'success', data: projects });
    } catch (error) {
        next(error);
    }
};
