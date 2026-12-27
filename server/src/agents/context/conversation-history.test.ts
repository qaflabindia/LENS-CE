import { describe, expect, it } from 'vitest';
import { sanitizeConversationHistory } from './conversation-history.js';

describe('sanitizeConversationHistory', () => {
    it('removes empty text blocks and drops messages left without content', () => {
        expect(sanitizeConversationHistory([
            { role: 'assistant', content: [{ type: 'text', text: '' }] },
            { role: 'assistant', content: [{ type: 'text', text: '   ' }] },
            { role: 'user', content: [{ type: 'text', text: 'Continue.' }] },
        ])).toEqual([
            { role: 'user', content: [{ type: 'text', text: 'Continue.' }] },
        ]);
    });

    it('preserves tool blocks when an adjacent text block is empty', () => {
        expect(sanitizeConversationHistory([
            {
                role: 'assistant',
                content: [
                    { type: 'text', text: '' },
                    { type: 'tool_use', toolCallId: 'tool-1', name: 'code_write_file', input: { filePath: 'main.py' } },
                ],
            },
            {
                role: 'user',
                content: [{ type: 'tool_result', toolCallId: 'tool-1', content: 'Missing content', isError: true }],
            },
        ])).toEqual([
            {
                role: 'assistant',
                content: [
                    { type: 'tool_use', toolCallId: 'tool-1', name: 'code_write_file', input: { filePath: 'main.py' } },
                ],
            },
            {
                role: 'user',
                content: [{ type: 'tool_result', toolCallId: 'tool-1', content: 'Missing content', isError: true }],
            },
        ]);
    });
});
