import type { Request, Response } from 'express';
import { agentWakeupService } from '../services/agent-wakeup.service.js';

function orgId(req: Request): string {
    return (req.user as any).orgId as string;
}

export async function listWakeupsByTask(req: Request, res: Response): Promise<void> {
    const wakeups = await agentWakeupService.listByTask(req.params.taskId, orgId(req));
    res.json({ wakeups });
}

export async function listWakeupsByPersona(req: Request, res: Response): Promise<void> {
    const wakeups = await agentWakeupService.listByPersona(req.params.personaId, orgId(req));
    res.json({ wakeups });
}

export async function cancelWakeup(req: Request, res: Response): Promise<void> {
    try {
        await agentWakeupService.cancel(req.params.id, orgId(req));
        res.status(204).end();
    } catch (err: any) {
        res.status(400).json({ message: err.message });
    }
}
