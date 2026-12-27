import { CAPABILITY_NAMES } from '../../constants.js';
import { registerCapability } from '../capability.registry.js';
import { ok } from '../helpers.js';
import { SkillService } from '../../../services/skill.service.js';

type SkillCuratorInput = {
    action?: 'status' | 'preview' | 'run_transitions';
    staleAfterDays?: number;
    archiveAfterDays?: number;
};

function days(value: number | undefined, fallback: number): number {
    if (!value || !Number.isFinite(value) || value < 1) return fallback;
    return Math.floor(value);
}

registerCapability(
    {
        name: CAPABILITY_NAMES.SKILL_CURATOR,
        description: 'Inspect and maintain the agent-created skill library lifecycle. This only reports or transitions agent-created skills; system skills and pinned skills are protected.',
        inputSchema: {
            type: 'object',
            properties: {
                action: {
                    type: 'string',
                    enum: ['status', 'preview', 'run_transitions'],
                    description: 'status reports skill lifecycle state; preview shows stale/archive transitions; run_transitions applies the lifecycle transitions.',
                    default: 'status',
                },
                staleAfterDays: {
                    type: 'integer',
                    description: 'Idle days before active agent-created skills become stale. Defaults to 30.',
                    minimum: 1,
                },
                archiveAfterDays: {
                    type: 'integer',
                    description: 'Idle days before stale agent-created skills are archived. Defaults to 90.',
                    minimum: 1,
                },
            },
            required: [],
            additionalProperties: false,
        },
        allowedRoles: ['DOER', 'REVIEWER'],
        idempotent: true,
        mutatesTask: false,
        riskLevel: 'WRITE',
        toolset: 'skills',
        maxOutputChars: 12000,
    },
    async (call) => {
        const input = call.input as SkillCuratorInput;
        const action = input.action ?? 'status';
        const staleAfterDays = days(input.staleAfterDays, 30);
        const archiveAfterDays = days(input.archiveAfterDays, 90);

        if (action === 'preview') {
            const transitions = await SkillService.previewCuratorTransitions(staleAfterDays, archiveAfterDays);
            return ok({
                action,
                staleAfterDays,
                archiveAfterDays,
                transitionCount: transitions.length,
                transitions,
            });
        }

        if (action === 'run_transitions') {
            const transitions = await SkillService.runCuratorTransitions(staleAfterDays, archiveAfterDays);
            return ok({
                action,
                staleAfterDays,
                archiveAfterDays,
                ...transitions,
            });
        }

        const status = await SkillService.getCuratorStatus(call.orgId);
        return ok({
            action,
            staleAfterDays,
            archiveAfterDays,
            ...status,
            hint: 'For a dry run, call skill_curator with action="preview". To apply lifecycle transitions, call action="run_transitions".',
        });
    },
);
