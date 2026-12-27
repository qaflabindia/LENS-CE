import type { Request, Response } from 'express';
import { agentPersonaService } from '../services/agent-persona.service.js';

function orgId(req: Request): string {
    return (req.user as any).orgId as string;
}

export async function listPersonas(req: Request, res: Response): Promise<void> {
    const personas = await agentPersonaService.list(orgId(req));
    res.json({ personas });
}

export async function getPersona(req: Request, res: Response): Promise<void> {
    try {
        const persona = await agentPersonaService.get(req.params.id, orgId(req));
        res.json({ persona });
    } catch (err: any) {
        res.status(404).json({ message: err.message });
    }
}

export async function createPersona(req: Request, res: Response): Promise<void> {
    try {
        const persona = await agentPersonaService.create({
            orgId: orgId(req),
            creatorUserId: (req.user as any)?.id,
            ...req.body,
        });
        res.status(201).json({ persona });
    } catch (err: any) {
        res.status(400).json({ message: err.message });
    }
}

export async function updatePersona(req: Request, res: Response): Promise<void> {
    try {
        const persona = await agentPersonaService.update(req.params.id, orgId(req), req.body);
        res.json({ persona });
    } catch (err: any) {
        res.status(400).json({ message: err.message });
    }
}

export async function deletePersona(req: Request, res: Response): Promise<void> {
    try {
        await agentPersonaService.remove(req.params.id, orgId(req));
        res.status(204).end();
    } catch (err: any) {
        res.status(404).json({ message: err.message });
    }
}

export async function pausePersona(req: Request, res: Response): Promise<void> {
    try {
        const persona = await agentPersonaService.pause(req.params.id, orgId(req), req.body.reason);
        res.json({ persona });
    } catch (err: any) {
        res.status(404).json({ message: err.message });
    }
}

export async function resumePersona(req: Request, res: Response): Promise<void> {
    try {
        const persona = await agentPersonaService.resume(req.params.id, orgId(req));
        res.json({ persona });
    } catch (err: any) {
        res.status(404).json({ message: err.message });
    }
}

export async function checkPersonaBudget(req: Request, res: Response): Promise<void> {
    const result = await agentPersonaService.checkBudget(req.params.id, orgId(req));
    res.json(result);
}

export async function addPersonaToCluster(req: Request, res: Response): Promise<void> {
    try {
        const { teamId, allocationPct, isReviewer } = req.body;
        if (!teamId) {
            res.status(400).json({ message: 'teamId is required.' });
            return;
        }
        const membership = await agentPersonaService.addToCluster(
            req.params.id, teamId, orgId(req), { allocationPct, isReviewer },
        );
        res.status(201).json({ membership });
    } catch (err: any) {
        res.status(400).json({ message: err.message });
    }
}

export async function removePersonaFromCluster(req: Request, res: Response): Promise<void> {
    try {
        await agentPersonaService.removeFromCluster(req.params.id, req.params.teamId, orgId(req));
        res.status(204).end();
    } catch (err: any) {
        res.status(404).json({ message: err.message });
    }
}
