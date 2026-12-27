import type { Request, Response } from 'express';
import { agenticPersonaProfileService } from '../services/agentic-persona-profile.service.js';

interface LensUser {
    id: string;
    orgId: string;
    role: string;
}

export async function listLixPersonas(req: Request, res: Response): Promise<void> {
    try {
        const query = typeof req.query.q === 'string' ? req.query.q : undefined;
        res.json({ data: await agenticPersonaProfileService.listVisible(req.user as LensUser, query) });
    } catch (err) {
        sendError(res, err, 'Failed to list Persona Passports');
    }
}

export async function getLixPersona(req: Request, res: Response): Promise<void> {
    try {
        res.json({ data: await agenticPersonaProfileService.getPassport(req.user as LensUser, req.params.personaId) });
    } catch (err) {
        sendError(res, err, 'Failed to get Persona Passport');
    }
}

export async function updateLixPersona(req: Request, res: Response): Promise<void> {
    try {
        res.json({ data: await agenticPersonaProfileService.updatePassport(req.user as LensUser, req.params.personaId, req.body) });
    } catch (err) {
        sendError(res, err, 'Failed to update Persona Passport');
    }
}

export async function publishLixPersona(req: Request, res: Response): Promise<void> {
    try {
        const body = req.body as { lixedinHandle?: string | null };
        res.json({ data: await agenticPersonaProfileService.publishPassport(req.user as LensUser, req.params.personaId, body.lixedinHandle) });
    } catch (err) {
        sendError(res, err, 'Failed to publish Persona Passport to Lixedin');
    }
}

export async function unpublishLixPersona(req: Request, res: Response): Promise<void> {
    try {
        res.json({ data: await agenticPersonaProfileService.unpublishPassport(req.user as LensUser, req.params.personaId) });
    } catch (err) {
        sendError(res, err, 'Failed to unpublish Persona Passport from Lixedin');
    }
}

export async function upsertLixPersonaCapability(req: Request, res: Response): Promise<void> {
    try {
        res.json({ data: await agenticPersonaProfileService.upsertCapability(req.user as LensUser, req.params.personaId, req.body) });
    } catch (err) {
        sendError(res, err, 'Failed to update Persona capability');
    }
}

export async function addLixPersonaTrustSnapshot(req: Request, res: Response): Promise<void> {
    try {
        res.status(201).json({ data: await agenticPersonaProfileService.addTrustSnapshot(req.user as LensUser, req.params.personaId, req.body) });
    } catch (err) {
        sendError(res, err, 'Failed to add Persona trust snapshot');
    }
}

export async function addLixPersonaPerformanceSnapshot(req: Request, res: Response): Promise<void> {
    try {
        res.status(201).json({ data: await agenticPersonaProfileService.addPerformanceSnapshot(req.user as LensUser, req.params.personaId, req.body) });
    } catch (err) {
        sendError(res, err, 'Failed to add Persona performance snapshot');
    }
}

export async function addLixPersonaIncident(req: Request, res: Response): Promise<void> {
    try {
        res.status(201).json({ data: await agenticPersonaProfileService.addIncident(req.user as LensUser, req.params.personaId, req.body) });
    } catch (err) {
        sendError(res, err, 'Failed to add Persona incident');
    }
}

function sendError(res: Response, err: unknown, fallback: string) {
    const message = err instanceof Error ? err.message : fallback;
    res.status(400).json({ message });
}
