import { CAPABILITY_NAMES } from '../../constants.js';
import { registerCapability } from '../capability.registry.js';
import { ok, fail } from '../helpers.js';
import { SkillService } from '../../../services/skill.service.js';
import { TaskService } from '../../../services/task.service.js';

registerCapability(
    {
        name: CAPABILITY_NAMES.SKILL_MANAGE,
        description: 'Create, patch, edit, or delete a domain skill. Use this to capture reusable execution patterns or improve existing procedures based on task experience.',
        inputSchema: {
            type: 'object',
            properties: {
                action: {
                    type: 'string',
                    enum: ['create', 'patch', 'edit', 'delete'],
                    description: '"create" — new skill from full SKILL.md content. "patch" — targeted find-and-replace (preferred for small fixes). "edit" — full rewrite. "delete" — archive (recoverable).',
                },
                name: { type: 'string', description: 'Skill name. Lowercase letters, digits, hyphens, underscores, dots. Max 64 chars.' },
                content: { type: 'string', description: 'Full SKILL.md text including frontmatter (--- block). Required for create and edit.' },
                old_string: { type: 'string', description: 'Exact text to replace. Required for patch.' },
                new_string: { type: 'string', description: 'Replacement text. Required for patch.' },
                replace_all: { type: 'boolean', description: 'Replace all occurrences when patching (default false).' },
            },
            required: ['action', 'name'],
            additionalProperties: false,
        },
        allowedRoles: ['DOER', 'REVIEWER'],
        idempotent: false,
        mutatesTask: false,
        riskLevel: 'WRITE',
        toolset: 'skills',
    },
    async (call, ctx) => {
        const input = call.input as {
            action: 'create' | 'patch' | 'edit' | 'delete';
            name: string;
            content?: string;
            old_string?: string;
            new_string?: string;
            replace_all?: boolean;
        };

        let result;
        switch (input.action) {
            case 'create':
                if (!input.content) return fail('content is required for create.', 'INVALID_INPUT', false);
                result = await SkillService.createSkill(input.name, input.content, call.orgId);
                break;
            case 'edit':
                if (!input.content) return fail('content is required for edit.', 'INVALID_INPUT', false);
                result = await SkillService.editSkill(input.name, input.content);
                break;
            case 'patch':
                if (!input.old_string || input.new_string === undefined) {
                    return fail('old_string and new_string are required for patch.', 'INVALID_INPUT', false);
                }
                result = await SkillService.patchSkill(input.name, input.old_string, input.new_string, input.replace_all);
                break;
            case 'delete':
                result = await SkillService.deleteSkill(input.name);
                break;
            default:
                return fail(`Unknown skill_manage action: ${(input as { action: string }).action}`, 'INVALID_INPUT', false);
        }

        if (!result.ok) return fail(result.message, 'SKILL_MANAGE_ERROR', false);

        const agent = {
            userId: ctx.agentUserId,
            orgId: call.orgId,
            taskId: call.taskId,
            role: call.agentRole as 'DOER' | 'REVIEWER',
            email: ctx.agentEmail,
            sessionKey: ctx.sessionKey,
        };
        await TaskService.logAgentEvent(agent, call.taskId, 'SKILL_MANAGED', {
            action: input.action,
            skillName: input.name,
            message: result.message,
        });
        return ok({ action: input.action, name: input.name, message: result.message });
    },
);
