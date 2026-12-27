import { Router } from 'express';
import { protect, restrictTo } from '../middleware/auth.middleware.js';
import * as workforce from '../controllers/workforce.controller.js';

const router = Router();

router.get('/liveness',             protect, workforce.getLiveness);
router.get('/portfolio',            protect, restrictTo('ADMIN'), workforce.getPortfolio);
router.get('/performance',          protect, restrictTo('ADMIN'), workforce.getPerformance);
router.get('/my-day',               protect, workforce.getMyDay);
router.get('/exceptions',           protect, restrictTo('ADMIN'), workforce.getExceptions);
router.get('/notification-signals', protect, restrictTo('ADMIN'), workforce.getNotificationSignals);
router.patch('/users/:userId/worksite', protect, restrictTo('ADMIN'), workforce.updateWorksiteType);

export default router;
