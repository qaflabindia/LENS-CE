import { describe, expect, it } from 'vitest';

import type { ConversationMessage } from '../types.js';
import { filterFailedLoops } from './failed-loop-filter.js';

describe('filterFailedLoops', () => {
    it('preserves blocked governance context as text after dropping the invalid tool pair', () => {
        const history: ConversationMessage[] = [
            { role: 'user', content: [{ type: 'text', text: 'Start.' }] },
            {
                role: 'assistant',
                content: [{
                    type: 'tool_use',
                    toolCallId: 'call-1',
                    name: 'approve_task',
                    input: {},
                }],
            },
            {
                role: 'user',
                content: [{
                    type: 'tool_result',
                    toolCallId: 'call-1',
                    content: 'BLOCKED: approval requires a human checkpoint',
                    isError: true,
                }],
            },
            { role: 'assistant', content: [{ type: 'text', text: 'I was blocked.' }] },
        ];

        expect(filterFailedLoops(history)).toEqual([
            { role: 'user', content: [{ type: 'text', text: 'Start.' }] },
            {
                role: 'user',
                content: [{ type: 'text', text: '[blocked: approve_task - approval requires a human checkpoint]' }],
            },
            { role: 'assistant', content: [{ type: 'text', text: 'I was blocked.' }] },
        ]);
    });

    it('keeps only the reason line of a structured denial in the placeholder', () => {
        const history: ConversationMessage[] = [
            { role: 'user', content: [{ type: 'text', text: 'Start.' }] },
            {
                role: 'assistant',
                content: [{ type: 'tool_use', toolCallId: 'call-1', name: 'code_write_file', input: {} }],
            },
            {
                role: 'user',
                content: [{
                    type: 'tool_result',
                    toolCallId: 'call-1',
                    content: 'BLOCKED: Task is COMPLETED; capability code_write_file is not allowed.\n'
                        + 'Retryable: false\nUser hint: The task is COMPLETED, so it can be read but not changed.',
                    isError: true,
                }],
            },
            { role: 'assistant', content: [{ type: 'text', text: 'The task is finished.' }] },
        ];

        expect(filterFailedLoops(history)[1]).toEqual({
            role: 'user',
            content: [{ type: 'text', text: '[blocked: code_write_file - Task is COMPLETED; capability code_write_file is not allowed.]' }],
        });
    });

    it('keeps the latest denial whole until the model has answered it', () => {
        const history: ConversationMessage[] = [
            { role: 'user', content: [{ type: 'text', text: 'Hi.' }] },
            { role: 'assistant', content: [{ type: 'text', text: 'Hello.' }] },
            { role: 'user', content: [{ type: 'text', text: 'Update the report.' }] },
            {
                role: 'assistant',
                content: [{ type: 'tool_use', toolCallId: 'call-1', name: 'code_write_file', input: {} }],
            },
            {
                role: 'user',
                content: [{
                    type: 'tool_result',
                    toolCallId: 'call-1',
                    content: 'BLOCKED: Task is COMPLETED; capability code_write_file is not allowed.\n'
                        + 'Retryable: false\nUser hint: The task is COMPLETED, so it can be read but not changed.',
                    isError: true,
                }],
            },
        ];

        expect(filterFailedLoops(history)).toEqual(history);
    });

    it('deduplicates retries without discarding the original root cause', () => {
        const failure = [
            'ERROR',
            'Code: SCRIPT_FAILED',
            "Cause: ModuleNotFoundError: No module named 'pandas'",
            'Fingerprint: abcdef1234567890',
            'Diagnostic: ccr:diagnostic123',
        ].join('\n');
        const history: ConversationMessage[] = [
            { role: 'user', content: [{ type: 'text', text: 'Start.' }] },
            { role: 'assistant', content: [{ type: 'tool_use', toolCallId: 'call-1', name: 'code_run_script', input: { filePath: 'inspect.py' } }] },
            { role: 'user', content: [{ type: 'tool_result', toolCallId: 'call-1', content: failure, isError: true }] },
            { role: 'assistant', content: [{ type: 'tool_use', toolCallId: 'call-2', name: 'code_run_script', input: { filePath: 'inspect.py' } }] },
            { role: 'user', content: [{ type: 'tool_result', toolCallId: 'call-2', content: failure, isError: true }] },
        ];

        const compacted = filterFailedLoops(history);
        const serialized = JSON.stringify(compacted);
        expect(serialized).toContain('SCRIPT_FAILED');
        expect(serialized).toContain("ModuleNotFoundError: No module named 'pandas'");
        expect(serialized).toContain('abcdef1234567890');
        expect(serialized).toContain('ccr:diagnostic123');
        expect(serialized.match(/ModuleNotFoundError/g)).toHaveLength(1);
    });
});
