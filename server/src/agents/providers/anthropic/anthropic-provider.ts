import { ANTHROPIC_PROVIDER_KEY, DEFAULT_ANTHROPIC_MODEL } from '../../constants.js';
import type { AgentRunEvent, AgentRunInput, ConversationMessage, ConversationContentPart } from '../../types.js';
import type { AgentProvider } from '../../cognition/agent-provider.js';
import { createAnthropicClient } from './anthropic-client.factory.js';
import { mapCapabilitiesToAnthropicTools } from './anthropic-tool-mapper.js';
import {
    extractAnthropicTextBlocks,
    extractAnthropicToolCalls,
    normalizeAnthropicResponse,
} from './anthropic-response-normalizer.js';
import { sanitizeConversationHistory } from '../../context/conversation-history.js';

const now = () => new Date().toISOString();

const numberSetting = (
    settings: Record<string, unknown> | undefined,
    key: string,
    fallback: number,
) => {
    const value = settings?.[key];
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
};

// ── Normalized → Anthropic message conversion ────────────────────────────────

type CacheControl = { type: 'ephemeral' };

type AnthropicContentBlock =
    | { type: 'text'; text: string; cache_control?: CacheControl }
    | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown>; cache_control?: CacheControl }
    | { type: 'tool_result'; tool_use_id: string; content: string; is_error?: boolean; cache_control?: CacheControl };

type AnthropicMessage = {
    role: 'user' | 'assistant';
    content: AnthropicContentBlock[];
};

const toAnthropicContentBlock = (part: ConversationContentPart): AnthropicContentBlock => {
    switch (part.type) {
        case 'text':
            return { type: 'text', text: part.text };
        case 'tool_use':
            return { type: 'tool_use', id: part.toolCallId, name: part.name, input: part.input };
        case 'tool_result':
            return {
                type: 'tool_result',
                tool_use_id: part.toolCallId,
                content: part.content,
                is_error: part.isError ?? false,
            };
    }
};

const toAnthropicMessage = (msg: ConversationMessage): AnthropicMessage => ({
    role: msg.role,
    content: msg.content.map(toAnthropicContentBlock),
});

// ── Provider ────────────────────────────────────────────────────────────────

export class AnthropicAgentProvider implements AgentProvider {
    readonly providerKey = ANTHROPIC_PROVIDER_KEY;
    private readonly client: ReturnType<typeof createAnthropicClient>;

    constructor(input: { apiKey: string; baseUrl?: string; maxRetries?: number }) {
        this.client = createAnthropicClient(input.apiKey, input.baseUrl, input.maxRetries);
    }

    async *run(input: AgentRunInput): AsyncIterable<AgentRunEvent> {
        yield {
            type: 'status',
            status: 'RUNNING',
            message: 'Anthropic provider run started.',
            at: now(),
        };

        // Use normalized conversation history when provided (multi-turn continuations
        // from ToolCallLoopRunner). Fall back to a single user message on the first turn.
        const sourceMessages = input.messages && input.messages.length > 0
            ? input.messages
            : [{ role: 'user' as const, content: [{ type: 'text' as const, text: input.prompt }] }];
        const messages = sanitizeConversationHistory(sourceMessages).map(toAnthropicMessage);
        if (messages.length === 0) {
            throw new Error('Anthropic request has no non-empty conversation content.');
        }

        // Mark the last user message as a prompt-cache breakpoint so Anthropic caches
        // the full conversation history on each turn. Subsequent turns pay only for the
        // delta rather than re-encoding the entire history.
        for (let i = messages.length - 1; i >= 0; i--) {
            const msg = messages[i];
            if (msg.role === 'user' && msg.content.length > 0) {
                const last = msg.content[msg.content.length - 1];
                msg.content[msg.content.length - 1] = { ...last, cache_control: { type: 'ephemeral' } };
                break;
            }
        }

        const callPurpose = input.runId.includes(':')
            ? input.runId.split(':').at(-1) || 'agent-turn'
            : 'agent-turn';
        const startTime = Date.now();
        const anthropicTools = mapCapabilitiesToAnthropicTools(input.capabilities);
        // Logged before the request goes out (not derived from the response), so
        // the true outbound payload size is visible even when the call fails —
        // e.g. an overloaded_error never returns usage stats to measure it from.
        // ~4 chars/token is the standard rough estimator for English/JSON text.
        const systemChars = input.systemPrompt?.length ?? 0;
        const toolsChars = JSON.stringify(anthropicTools).length;
        const messagesChars = JSON.stringify(messages).length;
        console.log(
            `[LLM→] session=${(input.sessionKey ?? input.runId).slice(-12)} ` +
            `purpose=${callPurpose} ` +
            `model=${input.providerConfig.model || DEFAULT_ANTHROPIC_MODEL} ` +
            `tools=${input.capabilities?.length ?? 0} ` +
            `history=${messages.length} msgs ` +
            `payload[system:${systemChars}c/~${Math.round(systemChars / 4)}tok ` +
            `tools:${toolsChars}c/~${Math.round(toolsChars / 4)}tok ` +
            `messages:${messagesChars}c/~${Math.round(messagesChars / 4)}tok ` +
            `total~${Math.round((systemChars + toolsChars + messagesChars) / 4)}tok]`,
        );
        const stream = this.client.messages.stream(
            {
                model: input.providerConfig.model || DEFAULT_ANTHROPIC_MODEL,
                max_tokens: numberSetting(input.providerConfig.settings, 'maxTokens', 8192),
                // Send system prompt as a cached content block so it is not re-encoded
                // on every turn. The model receives it identically each time.
                system: input.systemPrompt
                    ? [{ type: 'text' as const, text: input.systemPrompt, cache_control: { type: 'ephemeral' as const } }]
                    : undefined,
                messages: messages as Parameters<typeof this.client.messages.stream>[0]['messages'],
                tools: anthropicTools,
            },
            { signal: input.signal },
        );

        let emittedTextDelta = false;
        for await (const chunk of stream) {
            if (chunk.type === 'content_block_delta' && chunk.delta.type === 'text_delta') {
                emittedTextDelta = true;
                yield {
                    type: 'text_delta',
                    text: chunk.delta.text,
                    at: now(),
                };
            }
        }

        const response = await stream.finalMessage();
        const latencyMs = Date.now() - startTime;
        const { ProviderUsageService } = await import('../../../services/provider-usage.service.js');

        // ── Structured per-turn log ────────────────────────────────────────────
        // One line per LLM call so token costs are always visible in server logs.
        // Format: [LLM] session | model | prompt:N cache_write:N cache_read:N out:N | latency | cost
        const rawUsageForLog = response.usage as {
            input_tokens: number;
            output_tokens: number;
            cache_creation_input_tokens?: number;
            cache_read_input_tokens?: number;
        };
        {
            const cacheW = rawUsageForLog.cache_creation_input_tokens ?? 0;
            const cacheR = rawUsageForLog.cache_read_input_tokens    ?? 0;
            const cost = ProviderUsageService.calculateEstimatedCost({
                promptTokens: rawUsageForLog.input_tokens,
                completionTokens: rawUsageForLog.output_tokens,
                totalTokens: rawUsageForLog.input_tokens + rawUsageForLog.output_tokens + cacheW + cacheR,
                latencyMs,
                model: response.model,
                provider: ANTHROPIC_PROVIDER_KEY,
                cacheCreationTokens: cacheW,
                cacheReadTokens: cacheR,
            });
            console.log(
                `[LLM] session=${(input.sessionKey ?? input.runId).slice(-12)} ` +
                `purpose=${callPurpose} ` +
                `model=${response.model} ` +
                `prompt:${rawUsageForLog.input_tokens} ` +
                `cache_write:${cacheW} ` +
                `cache_read:${cacheR} ` +
                `out:${rawUsageForLog.output_tokens} ` +
                `total_ctx:${rawUsageForLog.input_tokens + cacheW + cacheR} ` +
                `latency:${latencyMs}ms ` +
                `est_cost:$${cost.toFixed(6)}`,
            );
        }

        // Record economic telemetry.
        // Anthropic splits input into three buckets when prompt-caching is active:
        //   input_tokens              — net new tokens charged at full rate ($3/MTok)
        //   cache_creation_input_tokens — tokens written to the cache (1.25× rate)
        //   cache_read_input_tokens   — tokens served from cache (0.1× rate, ~30×
        //                               cheaper than full price)
        // LENS records all three so cost estimates match what Anthropic bills and
        // the console totals align with internal telemetry.
        const usage = response.usage as {
            input_tokens: number;
            output_tokens: number;
            cache_creation_input_tokens?: number;
            cache_read_input_tokens?: number;
        };
        const cacheCreate = usage.cache_creation_input_tokens ?? 0;
        const cacheRead   = usage.cache_read_input_tokens    ?? 0;
        await ProviderUsageService.recordUsage(input.orgId, input.sessionKey ?? input.runId, {
            provider:              ANTHROPIC_PROVIDER_KEY,
            model:                 response.model,
            promptTokens:          usage.input_tokens,
            completionTokens:      usage.output_tokens,
            totalTokens:           usage.input_tokens + usage.output_tokens + cacheCreate + cacheRead,
            cacheCreationTokens:   cacheCreate,
            cacheReadTokens:       cacheRead,
            latencyMs,
        });

        if (!emittedTextDelta) {
            for (const text of extractAnthropicTextBlocks(response)) {
                yield {
                    type: 'text_delta',
                    text,
                    at: now(),
                };
            }
        }

        for (const toolCall of extractAnthropicToolCalls(response)) {
            yield {
                type: 'tool_call',
                toolCall,
                at: now(),
            };
        }

        yield {
            type: 'done',
            response: normalizeAnthropicResponse(response),
            at: now(),
        };
    }
}
