import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../lib/app-error.js';
import { protect } from '../middleware/auth.middleware.js';
import { requireSovereignAdmin } from '../middleware/sovereignAdmin.middleware.js';
import { communityLicenseService } from './community-license.service.js';

const router = Router();

const reply = (read: (req: Request) => Promise<unknown>) =>
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
        try {
            res.json({ status: 'success', data: await read(req) });
        } catch (err) {
            next(err);
        }
    };

const notIncluded = (_req: Request, _res: Response, next: NextFunction): void => {
    next(new AppError('Issuing and changing licences is not part of Community Edition.', 501));
};

router.use(protect);
router.get('/my', reply((req) => communityLicenseService.describe(req.user!.orgId)));
router.use(requireSovereignAdmin);
router.get('/', reply(() => communityLicenseService.describeAll()));
router.post('/', notIncluded);
router.patch('/:id', notIncluded);
router.delete('/:id', notIncluded);

export default router;
