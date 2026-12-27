import { describe, expect, it } from 'vitest';
import {
    extractAnthropicTextBlocks,
    extractAnthropicToolCalls,
    normalizeAnthropicResponse,
} from './anthropic-response-normalizer.js';

const textOnlyResponse = {
    id: 'msg_abc',
    model: 'claude-sonnet-4-6',
    type: 'message',
    role: 'assistant',
    stop_reason: 'end_turn',
    usage: { input_tokens: 10, output_tokens: 20 },
    content: [
        { type: 'text', text: 'Hello, world.' },
    ],
};

const toolUseResponse = {
    id: 'msg_def',
    model: 'claude-sonnet-4-6',
    type: 'message',
    role: 'assistant',
    stop_reason: 'tool_use',
    usage: { input_tokens: 15, output_tokens: 5 },
    content: [
        { type: 'tool_use', id: 'tu_1', name: 'claim_task', input: { taskId: 'task-1' } },
    ],
};

describe('extractAnthropicTextBlocks', () => {
    it('extracts text from text blocks', () => {
        expect(extractAnthropicTextBlocks(textOnlyResponse)).toEqual(['Hello, world.']);
    });

    it('returns empty array when no text blocks present', () => {
        expect(extractAnthropicTextBlocks(toolUseResponse)).toEqual([]);
    });

    it('ignores non-text blocks', () => {
        const mixed = { content: [
            { type: 'tool_use', id: 'x', name: 'foo', input: {} },
            { type: 'text', text: 'Some text' },
        ]};
        expect(extractAnthropicTextBlocks(mixed)).toEqual(['Some text']);
    });
});

describe('extractAnthropicToolCalls', () => {
    it('extracts tool_use blocks as NormalizedToolCall', () => {
        const calls = extractAnthropicToolCalls(toolUseResponse);
        expect(calls).toHaveLength(1);
        expect(calls[0]).toMatchObject({
            id: 'tu_1',
            name: 'claim_task',
            input: { taskId: 'task-1' },
            providerName: 'claim_task',
        });
    });

    it('returns empty array for text-only response', () => {
        expect(extractAnthropicToolCalls(textOnlyResponse)).toEqual([]);
    });

    it('defaults input to empty object when input is null', () => {
        const resp = { content: [{ type: 'tool_use', id: 'x', name: 'foo', input: null }] };
        const calls = extractAnthropicToolCalls(resp);
        expect(calls[0].input).toEqual({});
    });
});

describe('normalizeAnthropicResponse', () => {
    it('normalizes text-only response', () => {
        const norm = normalizeAnthropicResponse(textOnlyResponse);
        expect(norm.text).toBe('Hello, world.');
        expect(norm.toolCalls).toEqual([]);
        expect(norm.finishReason).toBe('end_turn');
        expect(norm.usage).toMatchObject({ input_tokens: 10, output_tokens: 20 });
    });

    it('normalizes tool-use response', () => {
        const norm = normalizeAnthropicResponse(toolUseResponse);
        expect(norm.text).toBeNull();
        expect(norm.toolCalls).toHaveLength(1);
        expect(norm.finishReason).toBe('tool_use');
    });

    it('includes provider metadata', () => {
        const norm = normalizeAnthropicResponse(textOnlyResponse);
        expect(norm.providerMetadata).toMatchObject({
            id: 'msg_abc',
            model: 'claude-sonnet-4-6',
        });
    });

    it('handles empty/null response gracefully', () => {
        const norm = normalizeAnthropicResponse(null);
        expect(norm.text).toBeNull();
        expect(norm.toolCalls).toEqual([]);
        expect(norm.finishReason).toBeNull();
    });
});
