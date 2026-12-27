import type { NormalizedProviderResponse, NormalizedToolCall } from '../../types.js';

const asContentBlocks = (response: any): any[] => {
    return Array.isArray(response?.content) ? response.content : [];
};

export const extractAnthropicTextBlocks = (response: any): string[] => {
    return asContentBlocks(response)
        .filter((block) => block?.type === 'text' && typeof block.text === 'string')
        .map((block) => block.text);
};

export const extractAnthropicToolCalls = (response: any): NormalizedToolCall[] => {
    return asContentBlocks(response)
        .filter((block) => block?.type === 'tool_use' && typeof block.name === 'string')
        .map((block) => ({
            id: String(block.id),
            name: String(block.name),
            input: typeof block.input === 'object' && block.input !== null ? block.input : {},
            providerName: String(block.name),
            providerMetadata: {
                providerBlockType: block.type,
            },
        }));
};

export const normalizeAnthropicResponse = (response: any): NormalizedProviderResponse => {
    const textBlocks = extractAnthropicTextBlocks(response);
    const toolCalls = extractAnthropicToolCalls(response);

    return {
        text: textBlocks.join('\n').trim() || null,
        toolCalls,
        finishReason: response?.stop_reason || null,
        usage: response?.usage || null,
        providerMetadata: {
            id: response?.id || null,
            model: response?.model || null,
            type: response?.type || null,
            role: response?.role || null,
        },
    };
};
