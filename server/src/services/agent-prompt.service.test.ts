import { describe, expect, it } from 'vitest';
import { AgentPromptService } from './agent-prompt.service.js';

describe('AgentPromptService', () => {
    it('renders the staged flow and compact indexes instead of static capability schemas', async () => {
        const prompt = await new AgentPromptService().render('DOER', {
            task: {
                id: 'task-1',
                title: 'Prepare MIS',
                description: 'Use the uploaded workbook.',
            },
            orgId: 'org-1',
            sessionKey: 'session-1',
            agentDid: 'did:lens:test',
            makerCheckerPolicy: 'Maker-checker applies.',
            sandboxProfile: 'lens-agent-governed',
            toolIndex: '<available_tools>\n  - list_shared_files: Resolve files.\n</available_tools>',
            skillIndex: '<available_skills>\n  - data-operations: Work with tabular data.\n</available_skills>',
        });

        expect(prompt).toContain('## Required Agent Flow');
        expect(prompt).toContain('list_shared_files: Resolve files.');
        expect(prompt).toContain('data-operations: Work with tabular data.');
        expect(prompt).not.toContain('### `claim_task`');
        expect(prompt).not.toContain('{{TOOL_INDEX}}');
        expect(prompt).not.toContain('{{SKILL_INDEX}}');
    });
});
