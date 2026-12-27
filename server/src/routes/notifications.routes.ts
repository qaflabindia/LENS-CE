import { Router } from 'express';
import {
    getMyNotifications,
    markAsRead,
    registerDevice,
    snoozeTaskHeartbeat,
    stopTaskHeartbeat,
    unregisterDevice,
} from '../controllers/notifications.controller.js';
import { protect } from '../middleware/auth.middleware.js';

const router = Router();

router.use(protect);

router.get('/', getMyNotifications);
router.post('/devices', registerDevice);
router.delete('/devices/:token', unregisterDevice);
router.post('/tasks/:taskId/heartbeat/snooze', snoozeTaskHeartbeat);
router.post('/tasks/:taskId/heartbeat/stop', stopTaskHeartbeat);
router.patch('/:id/read', markAsRead);

export default router;
