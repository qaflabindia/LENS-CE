import { CAPABILITY_NAMES } from '../../constants.js';
import { registerCapability } from '../capability.registry.js';
import { ok, fail } from '../helpers.js';
import { SkillService } from '../../../services/skill.service.js';

registerCapability(
    {
        name: CAPABILITY_NAMES.SKILL_VIEW,
        description: 'Load the full procedure of a named skill. Call this after skills_list to read the complete instructions for a specific skill before executing a specialized task.',
        inputSchema: {
            type: 'object',
            properties: {
                name: { type: 'string', description: 'Skill name as returned by skills_list (e.g. "document-review", "data-entry").' },
            },
            required: ['name'],
            additionalProperties: false,
        },
        allowedRoles: ['RECEIVER', 'DOER', 'REVIEWER'],
        idempotent: true,
        mutatesTask: false,
        riskLevel: 'READ',
        toolset: 'skills',
    },
    async (call) => {
        const input = call.input as { name: string };
        const skill = await SkillService.viewSkill(input.name);
        if (!skill) {
            return fail(`Skill "${input.name}" not found. Use skills_list to see available skills.`, 'NOT_FOUND', false);
        }
        await SkillService.touchUse(input.name);
        return ok({
            name: skill.name,
            description: skill.description,
            version: skill.version,
            category: skill.category,
            tags: skill.tags,
            body: skill.body,
        });
    },
);
