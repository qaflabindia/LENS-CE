import { Router, type Request, type Response, type NextFunction } from 'express';
import { protect, restrictTo } from '../middleware/auth.middleware.js';
import { AgentCronService } from '../services/agent-cron.service.js';
import type { AgentRole } from '@prisma/client';

const router = Router();
router.use(protect);

// Only admins manage cron jobs
const adminOnly = restrictTo('ADMIN');

// GET /api/agent-cron — list all cron jobs for the org
router.get('/', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const jobs = await AgentCronService.list(req.user!.orgId);
        res.json({ data: jobs });
    } catch (err) { next(err); }
});

// GET /api/agent-cron/:id — get single job
router.get('/:id', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const job = await AgentCronService.get(req.params.id, req.user!.orgId);
        if (!job) { res.status(404).json({ error: 'Cron job not found' }); return; }
        res.json({ data: job });
    } catch (err) { next(err); }
});

// POST /api/agent-cron — create a cron job
router.post('/', adminOnly, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const { projectId, agentUserId, name, description, cronExpr, timezone,
                agentRole, prompt, providerKey, model } = req.body;

        if (!projectId || !agentUserId || !name || !cronExpr || !prompt) {
            res.status(400).json({ error: 'projectId, agentUserId, name, cronExpr, and prompt are required' });
            return;
        }

        const job = await AgentCronService.create(req.user!.orgId, req.user!.id, {
            projectId, agentUserId, name, description, cronExpr, timezone,
            agentRole: agentRole as AgentRole | undefined,
            prompt, providerKey, model,
        });
        res.status(201).json({ data: job });
    } catch (err) { next(err); }
});

// PATCH /api/agent-cron/:id — update (schedule, prompt, toggle, etc.)
router.patch('/:id', adminOnly, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const updated = await AgentCronService.update(req.params.id, req.user!.orgId, req.body);
        res.json({ data: updated });
    } catch (err) { next(err); }
});

// DELETE /api/agent-cron/:id — delete and deregister
router.delete('/:id', adminOnly, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        await AgentCronService.delete(req.params.id, req.user!.orgId);
        res.status(204).end();
    } catch (err) { next(err); }
});

// POST /api/agent-cron/:id/trigger — manual immediate run
router.post('/:id/trigger', adminOnly, async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const job = await AgentCronService.trigger(req.params.id, req.user!.orgId);
        res.json({ data: { queued: true, jobId: job.id, name: job.name } });
    } catch (err) { next(err); }
});

export default router;
