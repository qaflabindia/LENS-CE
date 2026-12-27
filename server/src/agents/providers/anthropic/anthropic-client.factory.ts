import Anthropic from '@anthropic-ai/sdk';

export const createAnthropicClient = (apiKey: string, baseURL?: string, maxRetries?: number) => {
    return new Anthropic({
        apiKey,
        // Optional endpoint override. Undefined → the SDK default
        // (ANTHROPIC_BASE_URL env, else https://api.anthropic.com).
        ...(baseURL ? { baseURL } : {}),
        ...(typeof maxRetries === 'number' ? { maxRetries } : {}),
        defaultHeaders: {
            // Enables prompt caching on Claude 3.x models. Claude 4.x treats this as a no-op.
            'anthropic-beta': 'prompt-caching-2024-07-31',
        },
    });
};
