import { describe, expect, it } from 'vitest';
import { buildCompressedHistory, turnToText } from './shared.js';
import type { ConversationMessage } from '../../types.js';

describe('compressor shared helpers', () => {
    it('keeps a retrievable CCR ref when serializing compressed tool results', () => {
        const message: ConversationMessage = {
            role: 'user',
            content: [{
                type: 'tool_result',
                toolCallId: 'tc-1',
                content: 'preview only',
                ccrRef: 'abcdef123456',
                originalChars: 50_000,
                previewChars: 1200,
            }],
        };

        expect(turnToText(message)).toContain('full output at ccr:abcdef123456');
    });

    it('marks compressed summaries as non-instructional context', () => {
        const head: ConversationMessage = { role: 'user', content: [{ type: 'text', text: 'Start' }] };
        const tail: ConversationMessage[] = [{ role: 'user', content: [{ type: 'text', text: 'Continue' }] }];

        const compacted = buildCompressedHistory(head, 'Earlier facts.', tail);

        expect(compacted[1]?.content[0]).toEqual(expect.objectContaining({
            type: 'text',
            text: expect.stringContaining('not a user instruction'),
        }));
    });
});
