import { Request, Response } from 'express';
import prisma from '../lib/prisma.js';
import { PromptStudioService, type PromptProgramInput, type PromptProgramUpdateInput } from '../services/prompt-studio.service.js';
import { SkillForgeService, type SkillDefinitionInput, type SkillDefinitionUpdateInput } from '../services/skill-forge.service.js';
import { isJsonRecord } from '../services/intelligence-exchange.types.js';

interface LensUser {
    id: string;
    email: string;
    role: string;
    orgId: string;
}

const promptStudio = new PromptStudioService();
const skillForge = new SkillForgeService();

export async function listPrograms(req: Request, res: Response): Promise<void> {
    const user = req.user as LensUser;
    try {
        res.json({ data: await promptStudio.listPrograms(user.orgId) });
    } catch (err) {
        sendError(res, err, 'Failed to list Programs');
    }
}

export async function getProgram(req: Request, res: Response): Promise<void> {
    const user = req.user as LensUser;
    try {
        const program = await promptStudio.getProgram(user.orgId, req.params.id);
        if (!program) {
            res.status(404).json({ error: 'Program not found' });
            return;
        }
        res.json({ data: program });
    } catch (err) {
        sendError(res, err, 'Failed to get Program');
    }
}

export async function createProgram(req: Request, res: Response): Promise<void> {
    const user = req.user as LensUser;
    try {
        const authorDid = await resolveAuthorDid(user);
        const program = await promptStudio.createProgram(user.orgId, authorDid, req.body as PromptProgramInput);
        res.status(201).json({ data: program });
    } catch (err) {
        sendError(res, err, 'Failed to create Program');
    }
}

export async function updateProgram(req: Request, res: Response): Promise<void> {
    const user = req.user as LensUser;
    try {
        const program = await promptStudio.updateProgram(user.orgId, req.params.id, req.body as PromptProgramUpdateInput);
        res.json({ data: program });
    } catch (err) {
        sendError(res, err, 'Failed to update Program');
    }
}

export async function previewProgram(req: Request, res: Response): Promise<void> {
    const user = req.user as LensUser;
    try {
        const body = isJsonRecord(req.body) ? req.body : {};
        const input = isJsonRecord(body.input) ? body.input : {};
        const providerKey = typeof body.providerKey === 'string' ? body.providerKey : null;
        const renderOnly = body.renderOnly === true;
        const preview = await promptStudio.previewProgram({
            orgId: user.orgId,
            id: req.params.id,
            input,
            providerKey,
            renderOnly,
        });
        res.json({ data: preview });
    } catch (err) {
        sendError(res, err, 'Failed to preview Program');
    }
}

export async function testProgram(req: Request, res: Response): Promise<void> {
    const user = req.user as LensUser;
    try {
        const body = isJsonRecord(req.body) ? req.body : {};
        const providerKey = typeof body.providerKey === 'string' ? body.providerKey : null;
        res.json({ data: await promptStudio.runTests(user.orgId, req.params.id, providerKey) });
    } catch (err) {
        sendError(res, err, 'Failed to test Program');
    }
}

export async function publishProgram(req: Request, res: Response): Promise<void> {
    const user = req.user as LensUser;
    try {
        const body = isJsonRecord(req.body) ? req.body : {};
        const providerKey = typeof body.providerKey === 'string' ? body.providerKey : null;
        res.json({ data: await promptStudio.publishProgram(user.orgId, req.params.id, providerKey) });
    } catch (err) {
        sendError(res, err, 'Failed to publish Program');
    }
}

export async function listSkillDefinitions(req: Request, res: Response): Promise<void> {
    const user = req.user as LensUser;
    try {
        res.json({ data: await skillForge.listSkills(user.orgId) });
    } catch (err) {
        sendError(res, err, 'Failed to list Skill definitions');
    }
}

export async function getSkillDefinition(req: Request, res: Response): Promise<void> {
    const user = req.user as LensUser;
    try {
        const skill = await skillForge.getSkill(user.orgId, req.params.id);
        if (!skill) {
            res.status(404).json({ error: 'Skill definition not found' });
            return;
        }
        res.json({ data: skill });
    } catch (err) {
        sendError(res, err, 'Failed to get Skill definition');
    }
}

export async function createSkillDefinition(req: Request, res: Response): Promise<void> {
    const user = req.user as LensUser;
    try {
        const authorDid = await resolveAuthorDid(user);
        const skill = await skillForge.createSkill(user.orgId, authorDid, req.body as SkillDefinitionInput);
        res.status(201).json({ data: skill });
    } catch (err) {
        sendError(res, err, 'Failed to create Skill definition');
    }
}

export async function updateSkillDefinition(req: Request, res: Response): Promise<void> {
    const user = req.user as LensUser;
    try {
        const skill = await skillForge.updateSkill(user.orgId, req.params.id, req.body as SkillDefinitionUpdateInput);
        res.json({ data: skill });
    } catch (err) {
        sendError(res, err, 'Failed to update Skill definition');
    }
}

export async function testSkillDefinition(req: Request, res: Response): Promise<void> {
    const user = req.user as LensUser;
    try {
        const body = isJsonRecord(req.body) ? req.body : {};
        const providerKey = typeof body.providerKey === 'string' ? body.providerKey : null;
        res.json({ data: await skillForge.runTests(user.orgId, req.params.id, providerKey) });
    } catch (err) {
        sendError(res, err, 'Failed to test Skill definition');
    }
}

export async function executeSkillDefinition(req: Request, res: Response): Promise<void> {
    const user = req.user as LensUser;
    try {
        const body = isJsonRecord(req.body) ? req.body : {};
        const input = isJsonRecord(body.input) ? body.input : {};
        const providerKey = typeof body.providerKey === 'string' ? body.providerKey : null;
        const renderOnlyPrograms = body.renderOnlyPrograms === true;
        const execution = await skillForge.executeSkill({
            orgId: user.orgId,
            id: req.params.id,
            input,
            providerKey,
            renderOnlyPrograms,
        });
        res.json({ data: execution });
    } catch (err) {
        sendError(res, err, 'Failed to execute Skill definition');
    }
}

export async function publishSkillDefinition(req: Request, res: Response): Promise<void> {
    const user = req.user as LensUser;
    try {
        const body = isJsonRecord(req.body) ? req.body : {};
        const providerKey = typeof body.providerKey === 'string' ? body.providerKey : null;
        res.json({ data: await skillForge.publishSkill(user.orgId, req.params.id, providerKey) });
    } catch (err) {
        sendError(res, err, 'Failed to publish Skill definition');
    }
}

async function resolveAuthorDid(user: LensUser): Promise<string> {
    const record = await prisma.user.findFirst({
        where: { id: user.id, orgId: user.orgId },
        select: { did: true },
    });
    return record?.did || `user:${user.id}`;
}

function sendError(res: Response, err: unknown, fallback: string): void {
    const message = err instanceof Error ? err.message : String(err);
    const status = message.includes('not found') || message.includes('not available') ? 404 : 422;
    res.status(status).json({ error: fallback, message });
}
