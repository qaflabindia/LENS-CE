import { Router, type Request, type Response, type NextFunction } from 'express';
import { protect, restrictTo } from '../middleware/auth.middleware.js';
import prisma from '../lib/prisma.js';
import { storeMemory } from '../agents/memory/lens-memory.provider.js';
import type { MemoryType, AgentRole } from '@prisma/client';

const router = Router();
router.use(protect);

// GET /api/agent-memory — list memories for the org (all users can read)
router.get('/', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const { agentRole, type, limit = '50' } = req.query;
        const memories = await prisma.agentMemory.findMany({
            where: {
                orgId: req.user!.orgId,
                ...(agentRole ? { agentRole: agentRole as AgentRole } : {}),
                ...(type ? { type: type as MemoryType } : {}),
            },
            orderBy: [{ accessCount: 'desc' }, { createdAt: 'desc' }],
            take: Math.min(Number(limit), 200),
        });
        res.json({ data: memories });
    } catch (err) { next(err); }
});

// POST /api/agent-memory — manually inject a memory (ADMIN only)
router.post('/', restrictTo('ADMIN'), async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const { agentRole, type, content, confidence } = req.body;
        if (!type || !content) {
            res.status(400).json({ error: 'type and content are required' });
            return;
        }
        await storeMemory({
            orgId: req.user!.orgId,
            agentRole: agentRole ?? null,
            type: type as MemoryType,
            content,
            confidence: confidence ?? 1.0,
        });
        res.status(201).json({ ok: true });
    } catch (err) { next(err); }
});

// PATCH /api/agent-memory/:id — update content or confidence (ADMIN only)
router.patch('/:id', restrictTo('ADMIN'), async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const existing = await prisma.agentMemory.findFirst({
            where: { id: req.params.id, orgId: req.user!.orgId },
        });
        if (!existing) { res.status(404).json({ error: 'Not found' }); return; }

        const { content, confidence, type } = req.body;
        const updated = await prisma.agentMemory.update({
            where: { id: req.params.id },
            data: {
                ...(content !== undefined && { content }),
                ...(confidence !== undefined && { confidence }),
                ...(type !== undefined && { type: type as MemoryType }),
            },
        });
        res.json({ data: updated });
    } catch (err) { next(err); }
});

// DELETE /api/agent-memory/:id — remove a memory (ADMIN only)
router.delete('/:id', restrictTo('ADMIN'), async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const existing = await prisma.agentMemory.findFirst({
            where: { id: req.params.id, orgId: req.user!.orgId },
        });
        if (!existing) { res.status(404).json({ error: 'Not found' }); return; }

        await prisma.agentMemory.delete({ where: { id: req.params.id } });
        res.status(204).end();
    } catch (err) { next(err); }
});

export default router;
