import { Router } from 'express';
import { protect, restrictTo } from '../middleware/auth.middleware.js';
import { approveCheckpoint, cancelSession, getCommandCenterIndex, getSessionDetail, getSessionEvents, getSessionTrust, getSessionTurns, listSessions, retrySession, sendOperatorMessage } from '../controllers/agent-session.controller.js';

const router = Router();

// --- Administrative Session Surface (Secured via User Auth) ---
router.get('/command-center', protect, getCommandCenterIndex);
router.get('/sessions', protect, listSessions);
router.get('/sessions/:id', protect, getSessionDetail);
router.get('/sessions/:id/events', protect, getSessionEvents);
router.post('/sessions/:id/cancel', protect, cancelSession);
router.post('/sessions/:id/operator-message', protect, sendOperatorMessage);
router.post('/sessions/:id/approve-checkpoint', protect, approveCheckpoint);
router.post('/sessions/:id/retry', protect, retrySession);
router.get('/sessions/:id/trust', protect, restrictTo('ADMIN'), getSessionTrust);
router.get('/sessions/:id/turns', protect, restrictTo('ADMIN'), getSessionTurns);

export default router;
