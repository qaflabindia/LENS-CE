import { Router, Request, Response } from 'express';
import { protect } from '../middleware/auth.middleware.js';
import { PlatformWatchdogService } from '../services/focus.service.js';
import { organizationMetricsService } from '../services/organization-metrics.service.js';
import { PlatformDashboardService } from '../services/platform-dashboard.service.js';

const router = Router();

type LensUser = {
    id: string;
    orgId: string;
    role: string;
};

function lensUser(req: Request): LensUser | null {
    const user = req.user as LensUser | undefined;
    if (!user?.id || !user.orgId || !user.role) return null;
    return user;
}

router.get('/snapshot', protect, (req: Request, res: Response) => {
    const user = lensUser(req);
    if (!user) {
        res.status(401).json({ message: 'Unauthorized' });
        return;
    }
    const snapshot = PlatformWatchdogService.getLatestSnapshot(user.orgId);
    if (!snapshot) {
        res.status(202).json({ message: 'Snapshot not yet available — watchdog tick pending', data: null });
        return;
    }
    res.json({ data: snapshot });
});

router.get('/dashboard', protect, async (req: Request, res: Response): Promise<void> => {
    const user = lensUser(req);
    if (!user) {
        res.status(401).json({ message: 'Unauthorized' });
        return;
    }
    const dashboard = await organizationMetricsService.getDashboard(user.orgId);
    res.json({ data: dashboard });
});

async function sendDashboardRollup(req: Request, res: Response): Promise<void> {
    const user = lensUser(req);
    if (!user) {
        res.status(401).json({ message: 'Unauthorized' });
        return;
    }
    const dashboard = await PlatformDashboardService.getDashboardRollup(user);
    res.json({ data: dashboard });
}

router.get('/dashboard-rollup', protect, sendDashboardRollup);

export default router;
