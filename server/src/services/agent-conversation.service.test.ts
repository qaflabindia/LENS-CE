import { beforeEach, describe, expect, it, vi } from 'vitest';

const { updateMany } = vi.hoisted(() => ({ updateMany: vi.fn() }));

vi.mock('../lib/prisma.js', () => ({
    default: {
        workflowConversation: { updateMany },
    },
}));

import {
    agentDisplayMessagesFromHistory,
    resetTaskAgentConversations,
    shouldRestoreAgentConversation,
} from './agent-conversation.service.js';

describe('agent conversation scope', () => {
    beforeEach(() => {
        updateMany.mockReset();
        updateMany.mockResolvedValue({ count: 1 });
    });

    it('starts fresh for reclaimable (terminal) task states and reclaiming roles', () => {
        expect(shouldRestoreAgentConversation('COMPLETED', 'DOER')).toBe(false);
        expect(shouldRestoreAgentConversation('CANCELLED', 'ADMIN')).toBe(false);
        expect(shouldRestoreAgentConversation('CANCELLED', 'SOVEREIGN_ADMIN')).toBe(false);
    });

    it('restores the paused exchange for an approval answer on a finished task', () => {
        expect(shouldRestoreAgentConversation('COMPLETED', 'DOER', true)).toBe(true);
        expect(shouldRestoreAgentConversation('CANCELLED', 'ADMIN', true)).toBe(true);
    });

    it('retains the current claim conversation and reviewer context', () => {
        expect(shouldRestoreAgentConversation('IN_PROGRESS', 'DOER')).toBe(true);
        expect(shouldRestoreAgentConversation('PENDING', 'ADMIN')).toBe(true);
        expect(shouldRestoreAgentConversation('PENDING_REVIEW', 'REVIEWER')).toBe(true);
    });

    it('keeps the doer in their existing conversation while a task sits in the reviewer lane', () => {
        expect(shouldRestoreAgentConversation('PENDING_REVIEW', 'DOER')).toBe(true);
        expect(shouldRestoreAgentConversation('PENDING_REVIEW', 'ADMIN')).toBe(true);
        expect(shouldRestoreAgentConversation('PENDING_REVIEW', 'SOVEREIGN_ADMIN')).toBe(true);
    });

    it('restores visible text without tool results or runtime injections', () => {
        expect(agentDisplayMessagesFromHistory([
            { role: 'assistant', content: [{ type: 'text', text: 'LENS Agent · "Sales MIS"' }] },
            { role: 'user', content: [{ type: 'text', text: 'Prepare the current report.' }] },
            { role: 'assistant', content: [{ type: 'tool_use', name: 'read_shared_file' }] },
            { role: 'user', content: [{ type: 'tool_result', content: 'private tool output' }] },
            { role: 'user', content: [{ type: 'text', text: '[RUNTIME STATE]\ninternal state' }] },
            { role: 'assistant', content: [{ type: 'text', text: 'The report is ready.' }] },
        ])).toEqual([
            { role: 'assistant', content: 'LENS Agent · "Sales MIS"' },
            { role: 'user', content: 'Prepare the current report.' },
            { role: 'assistant', content: 'The report is ready.' },
        ]);
    });

    it('resets only the selected task conversation scope', async () => {
        await resetTaskAgentConversations('current-occurrence');

        expect(updateMany).toHaveBeenCalledWith({
            where: { taskId: 'current-occurrence' },
            data: {
                agentMessages: [],
                chatHistory: expect.anything(),
            },
        });
    });
});
