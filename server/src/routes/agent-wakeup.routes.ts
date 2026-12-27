import { Router } from 'express';
import { protect, restrictTo } from '../middleware/auth.middleware.js';
import {
    cancelWakeup,
    listWakeupsByPersona,
    listWakeupsByTask,
} from '../controllers/agent-wakeup.controller.js';

const router = Router();

router.use(protect);

// GET /api/agent-wakeups/tasks/:taskId  — wakeup history for a task
router.get('/tasks/:taskId',               listWakeupsByTask);
// GET /api/agent-wakeups/personas/:personaId  — wakeup history for a persona
router.get('/personas/:personaId',         listWakeupsByPersona);
// DELETE /api/agent-wakeups/:id  — cancel a queued/claimed wakeup (ADMIN)
router.delete('/:id', restrictTo('ADMIN'), cancelWakeup);

export default router;
