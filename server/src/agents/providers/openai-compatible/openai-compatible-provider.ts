/**
 * OpenAICompatibleAgentProvider
 *
 * Implements the AgentProvider interface against any OpenAI-compatible Chat
 * Completions API.  Covers:
 *
 *   - OpenAI          (baseUrl: https://api.openai.com/v1)
 *   - OpenRouter      (baseUrl: https://openrouter.ai/api/v1)
 *   - Custom endpoint (baseUrl: from AgentProviderConfig.settings.baseUrl)
 *
 * Streaming is handled via the official OpenAI SDK's stream helper which
 * accumulates tool-call argument deltas and emits a final message.
 */

import OpenAI from 'openai';
import type { AgentRunEvent, AgentRunInput } from '../../types.js';
import type { AgentProvider } from '../../cognition/agent-provider.js';
import { mapCapabilitiesToOpenAITools } from './openai-tool-mapper.js';
import { toLensMessagesToOpenAI } from './openai-message-mapper.js';
import { OPENAI_PROVIDER_KEY, OPENROUTER_PROVIDER_KEY } from '../../constants.js';
import { sanitizeConversationHistory } from '../../context/conversation-history.js';

const now = () => new Date().toISOString();

const DEFAULT_MAX_TOKENS = 4096;

const numberSetting = (
    settings: Record<string, unknown> | undefined,
    key: string,
    fallback: number,
) => {
    const v = settings?.[key];
    return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
};

export interface OpenAICompatibleProviderConfig {
    apiKey: string;
    baseUrl: string;
    /** Extra headers forwarded to every request (e.g. OpenRouter app headers). */
    extraHeaders?: Record<string, string>;
    /** SDK-level retry ceiling for 408/409/429/5xx responses. SDK default is 2. */
    maxRetries?: number;
}

export class OpenAICompatibleAgentProvider implements AgentProvider {
    readonly providerKey: string;
    private readonly client: OpenAI;
    private readonly extraHeaders: Record<string, string>;

    constructor(config: OpenAICompatibleProviderConfig) {
        this.client = new OpenAI({
            apiKey: config.apiKey,
            baseURL: config.baseUrl,
            ...(typeof config.maxRetries === 'number' ? { maxRetries: config.maxRetries } : {}),
        });
        this.extraHeaders = config.extraHeaders ?? {};
        // Derive a stable providerKey from the baseUrl for telemetry
        this.providerKey = config.baseUrl.includes('openrouter') ? OPENROUTER_PROVIDER_KEY : OPENAI_PROVIDER_KEY;
    }

    async *run(input: AgentRunInput): AsyncIterable<AgentRunEvent> {
        yield { type: 'status', status: 'RUNNING', message: 'OpenAI-compatible provider run started.', at: now() };

        const sourceMessages = input.messages ?? [{
            role: 'user' as const,
            content: [{ type: 'text' as const, text: input.prompt }],
        }];
        const sanitizedMessages = sanitizeConversationHistory(sourceMessages);
        if (sanitizedMessages.length === 0) {
            throw new Error('OpenAI-compatible request has no non-empty conversation content.');
        }
        const messages = toLensMessagesToOpenAI(sanitizedMessages, input.systemPrompt);

        const tools = mapCapabilitiesToOpenAITools(input.capabilities);
        const maxTokens = numberSetting(input.providerConfig.settings, 'maxTokens', DEFAULT_MAX_TOKENS);

        const callPurpose = input.runId.includes(':')
            ? input.runId.split(':').at(-1) || 'agent-turn'
            : 'agent-turn';
        const startTime = Date.now();
        console.log(
            `[LLM→] session=${(input.sessionKey ?? input.runId).slice(-12)} ` +
            `purpose=${callPurpose} ` +
            `model=${input.providerConfig.model} ` +
            `tools=${input.capabilities?.length ?? 0} ` +
            `history=${messages.length} msgs`,
        );

        const stream = await this.client.chat.completions.stream(
            {
                model: input.providerConfig.model,
                max_tokens: maxTokens,
                messages,
                tools: tools.length > 0 ? tools : undefined,
                tool_choice: tools.length > 0 ? 'auto' : undefined,
                stream: true,
            },
            {
                signal: input.signal,
                headers: Object.keys(this.extraHeaders).length > 0 ? this.extraHeaders : undefined,
            },
        );

        let emittedTextDelta = false;

        for await (const chunk of stream) {
            const delta = chunk.choices?.[0]?.delta;
            if (delta?.content) {
                emittedTextDelta = true;
                yield { type: 'text_delta', text: delta.content, at: now() };
            }
        }

        const response = await stream.finalChatCompletion();
        const latencyMs = Date.now() - startTime;

        // Record usage telemetry + structured log
        if (response.usage) {
            console.log(
                `[LLM] session=${(input.sessionKey ?? input.runId).slice(-12)} ` +
                `purpose=${callPurpose} ` +
                `model=${response.model} ` +
                `prompt:${response.usage.prompt_tokens} ` +
                `out:${response.usage.completion_tokens} ` +
                `total_ctx:${response.usage.total_tokens} ` +
                `latency:${latencyMs}ms`,
            );
            const { ProviderUsageService } = await import('../../../services/provider-usage.service.js');
            await ProviderUsageService.recordUsage(input.orgId, input.sessionKey ?? input.runId, {
                provider: this.providerKey,
                model: response.model,
                promptTokens: response.usage.prompt_tokens,
                completionTokens: response.usage.completion_tokens,
                totalTokens: response.usage.total_tokens,
                latencyMs,
            });
        }

        const choice = response.choices?.[0];
        const assistantMsg = choice?.message;

        // Emit any text that wasn't streamed (some models buffer it)
        if (!emittedTextDelta && assistantMsg?.content) {
            yield { type: 'text_delta', text: assistantMsg.content, at: now() };
        }

        // Emit tool calls
        if (assistantMsg?.tool_calls) {
            for (const tc of assistantMsg.tool_calls) {
                let parsedInput: Record<string, unknown> = {};
                try { parsedInput = JSON.parse(tc.function.arguments || '{}'); } catch { /* malformed JSON */ }

                yield {
                    type: 'tool_call',
                    toolCall: {
                        id: tc.id,
                        name: tc.function.name,
                        input: parsedInput,
                        providerName: tc.function.name,
                        providerMetadata: { type: 'function' },
                    },
                    at: now(),
                };
            }
        }

        yield {
            type: 'done',
            response: {
                text: assistantMsg?.content ?? null,
                toolCalls: (assistantMsg?.tool_calls ?? []).map((tc) => ({
                    id: tc.id,
                    name: tc.function.name,
                    input: (() => { try { return JSON.parse(tc.function.arguments); } catch { return {}; } })(),
                })),
                finishReason: choice?.finish_reason ?? null,
                usage: response.usage ? (response.usage as unknown as Record<string, unknown>) : null,
                providerMetadata: { id: response.id, model: response.model },
            },
            at: now(),
        };
    }
}
