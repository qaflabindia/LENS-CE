import { Request, Response, NextFunction } from 'express';
import { AppError } from '../lib/app-error.js';
import { isSovereignAdminIdentity } from '../lib/tenant-access.js';

export const requireSovereignAdmin = (req: Request, _res: Response, next: NextFunction) => {
    const user = req.user;

    if (!user) {
        return next(new AppError('You are not logged in. Please log in to get access.', 401));
    }

    if (!isSovereignAdminIdentity(user.role, user.email)) {
        return next(new AppError('Sovereign Admin access required', 403));
    }

    next();
};
