import { CAPABILITY_NAMES } from '../../constants.js';
import { registerCapability } from '../capability.registry.js';
import { ok } from '../helpers.js';
import { SkillService } from '../../../services/skill.service.js';
import { getCachedSkills, setCachedSkills } from '../session-registry-cache.js';

registerCapability(
    {
        name: CAPABILITY_NAMES.SKILLS_LIST,
        description: 'List available domain skills with their names and descriptions. Call this only when the user explicitly asks what skills are available, or when you need to find a skill name before calling skill_view. Do NOT call this automatically at the start of every task.',
        inputSchema: {
            type: 'object',
            properties: {
                force: { type: 'boolean', description: 'Set true to bypass the session cache and re-fetch from the skill registry.' },
            },
            additionalProperties: false,
        },
        allowedRoles: ['RECEIVER', 'DOER', 'REVIEWER'],
        idempotent: true,
        mutatesTask: false,
        riskLevel: 'READ',
        toolset: 'skills',
    },
    async (call) => {
        const { force } = call.input as { force?: boolean };
        const sessionKey = call.sessionKey ?? call.orgId;

        if (!force) {
            const cached = getCachedSkills(call.orgId, sessionKey);
            if (cached) {
                const ageMin = Math.round((Date.now() - cached.cachedAt) / 60_000);
                return ok({
                    skills: cached.skills,
                    count: cached.count,
                    cached: true,
                    cachedAgeMinutes: ageMin,
                    hint: 'Results from session cache. Pass force: true to refresh.',
                });
            }
        }

        const skills = await SkillService.listSkills(call.orgId);
        const mapped = skills.map((s) => ({
            name: s.name,
            description: s.description,
            version: s.version,
            category: s.category,
            tags: s.tags,
        }));

        setCachedSkills(call.orgId, sessionKey, { skills: mapped, count: mapped.length });
        return ok({ skills: mapped, count: mapped.length });
    },
);
