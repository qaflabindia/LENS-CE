import { Request, Response } from 'express';
import { SkillService } from '../services/skill.service.js';

interface LensUser {
    id: string;
    email: string;
    role: string;
    orgId: string;
    firstName?: string;
    lastName?: string;
}

// GET /api/skills
export async function listSkills(req: Request, res: Response): Promise<void> {
    const user = req.user as LensUser;
    try {
        const skills = await SkillService.listSkills(user.orgId);
        res.json({ data: skills });
    } catch (err) {
        res.status(500).json({ error: 'Failed to list skills', message: String(err) });
    }
}

// GET /api/skills/:name
export async function getSkill(req: Request, res: Response): Promise<void> {
    try {
        const skill = await SkillService.viewSkill(req.params.name);
        if (!skill) {
            res.status(404).json({ error: 'Skill not found' });
            return;
        }
        res.json({ data: skill });
    } catch (err) {
        res.status(500).json({ error: 'Failed to get skill', message: String(err) });
    }
}

// POST /api/skills
export async function createSkill(req: Request, res: Response): Promise<void> {
    const user = req.user as LensUser;
    const { name, content } = req.body as { name?: string; content?: string };

    if (!name || !content) {
        res.status(400).json({ error: 'name and content are required' });
        return;
    }

    try {
        const result = await SkillService.createSkill(name, content, user.orgId);
        if (!result.ok) {
            res.status(422).json({ error: result.message });
            return;
        }
        res.status(201).json({ data: result.skill, message: result.message });
    } catch (err) {
        res.status(500).json({ error: 'Failed to create skill', message: String(err) });
    }
}

// PUT /api/skills/:name
export async function updateSkill(req: Request, res: Response): Promise<void> {
    const { content } = req.body as { content?: string };

    if (!content) {
        res.status(400).json({ error: 'content is required' });
        return;
    }

    try {
        const result = await SkillService.editSkill(req.params.name, content);
        if (!result.ok) {
            res.status(422).json({ error: result.message });
            return;
        }
        res.json({ message: result.message });
    } catch (err) {
        res.status(500).json({ error: 'Failed to update skill', message: String(err) });
    }
}

// DELETE /api/skills/:name
export async function deleteSkill(req: Request, res: Response): Promise<void> {
    try {
        const result = await SkillService.deleteSkill(req.params.name);
        if (!result.ok) {
            res.status(422).json({ error: result.message });
            return;
        }
        res.json({ message: result.message });
    } catch (err) {
        res.status(500).json({ error: 'Failed to delete skill', message: String(err) });
    }
}
