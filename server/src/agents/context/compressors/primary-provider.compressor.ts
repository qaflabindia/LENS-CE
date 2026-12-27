/**
 * PrimaryProviderCompressor
 *
 * LLM-based context compressor that reuses the org's already-configured
 * primary provider credentials, routing to the fastest available model in
 * that provider family so compression doesn't burn primary-model tokens.
 *
 * Provider → compression model:
 *   anthropic   → claude-haiku-4-5-20251001
 *   openai      → gpt-4o-mini
 *   google-ai   → gemini-2.0-flash
 *   groq        → llama-3.1-8b-instant
 *   together    → meta-llama/Llama-3.2-3B-Instruct-Turbo
 *   openrouter  → meta-llama/llama-3.2-3b-instruct:free
 *   ollama      → primary model (local, no cost concern)
 *   huggingface → primary model
 *
 * The compress prompt explicitly excludes failed loops — FailedLoopFilter
 * strips them before this compressor runs, so the summary never re-introduces
 * noise from repeated errors or governance blocks.
 */

import type { ContextCompressor, CompressParams } from '../types.js';
import type { ConversationMessage } from '../../types.js';
import { estimateTokens, turnToText, buildCompressedHistory } from './shared.js';
import {
    ANTHROPIC_PROVIDER_KEY,
    OPENAI_PROVIDER_KEY,
    GOOGLE_AI_PROVIDER_KEY,
    GROQ_PROVIDER_KEY,
    TOGETHER_PROVIDER_KEY,
    OPENROUTER_PROVIDER_KEY,
    OLLAMA_PROVIDER_KEY,
    GOOGLE_AI_BASE_URL,
    OPENAI_BASE_URL,
    OPENROUTER_BASE_URL,
    GROQ_BASE_URL,
    TOGETHER_BASE_URL,
    OLLAMA_BASE_URL,
    HUGGINGFACE_BASE_URL,
} from '../../constants.js';
import { createOpenAICompatibleChatCompletion } from '../../providers/openai-compatible/openai-compatible-completion.js';
import { createAnthropicClient } from '../../providers/anthropic/anthropic-client.factory.js';

export const DEFAULT_COMPRESSION_THRESHOLD = 0.75;

const COMPRESSION_MODELS: Readonly<Record<string, string>> = {
    [ANTHROPIC_PROVIDER_KEY]:  'claude-haiku-4-5-20251001',
    [OPENAI_PROVIDER_KEY]:     'gpt-4o-mini',
    [GOOGLE_AI_PROVIDER_KEY]:  'gemini-2.0-flash',
    [GROQ_PROVIDER_KEY]:       'llama-3.1-8b-instant',
    [TOGETHER_PROVIDER_KEY]:   'meta-llama/Llama-3.2-3B-Instruct-Turbo',
    [OPENROUTER_PROVIDER_KEY]: 'meta-llama/llama-3.2-3b-instruct:free',
};

const BASE_URLS: Readonly<Record<string, string>> = {
    [OPENAI_PROVIDER_KEY]:     OPENAI_BASE_URL,
    [GOOGLE_AI_PROVIDER_KEY]:  GOOGLE_AI_BASE_URL,
    [GROQ_PROVIDER_KEY]:       GROQ_BASE_URL,
    [TOGETHER_PROVIDER_KEY]:   TOGETHER_BASE_URL,
    [OPENROUTER_PROVIDER_KEY]: OPENROUTER_BASE_URL,
    [OLLAMA_PROVIDER_KEY]:     OLLAMA_BASE_URL,
    'huggingface':             HUGGINGFACE_BASE_URL,
};

const COMPRESS_PROMPT =
    'You are a context compressor for an AI agent system. ' +
    'Summarise the key reasoning steps and successful tool outcomes from the turns below. ' +
    'Failed or retried tool attempts, governance blocks, and guardrail events have already been removed — do not reference them. ' +
    'Preserve: decisions made, data discovered, provenance, constraints, current task progress state. ' +
    'Max 900 words. Third-person past tense. No headers, no bullet points.';

export interface PrimaryProviderCompressorConfig {
    providerKey:   string;
    apiKey:        string;
    primaryModel:  string;
    threshold?:    number;
}

export class PrimaryProviderCompressor implements ContextCompressor {
    private readonly providerKey:       string;
    private readonly apiKey:            string;
    private readonly compressionModel:  string;
    private readonly threshold:         number;

    constructor(config: PrimaryProviderCompressorConfig) {
        this.providerKey      = config.providerKey;
        this.apiKey           = config.apiKey;
        this.compressionModel = COMPRESSION_MODELS[config.providerKey] ?? config.primaryModel;
        this.threshold        = config.threshold ?? DEFAULT_COMPRESSION_THRESHOLD;
    }

    shouldCompress(history: ConversationMessage[], maxTokens: number): boolean {
        return estimateTokens(history) > this.threshold * maxTokens;
    }

    async compress(params: CompressParams): Promise<ConversationMessage[]> {
        const { history } = params;
        if (history.length < 6) return history;

        const head      = history[0];
        const tailStart = Math.max(1, history.length - 4);
        const middle    = history.slice(1, tailStart);
        const tail      = history.slice(tailStart);

        if (middle.length === 0) return history;

        const middleText = middle.map((m) => turnToText(m)).join('\n\n');

        try {
            const summary = this.providerKey === ANTHROPIC_PROVIDER_KEY
                ? await this.compressWithAnthropic(middleText)
                : await this.compressWithOpenAICompatible(middleText);

            if (!summary) return history;
            return buildCompressedHistory(
                head,
                summary,
                tail,
                ` — ${middle.length} turns via ${this.providerKey}/${this.compressionModel}`,
            );
        } catch (err) {
            console.warn('[Compression:PrimaryProvider] compression call failed, falling back to deterministic:', err);
            return history;
        }
    }

    private async compressWithAnthropic(middleText: string): Promise<string | null> {
        const client   = createAnthropicClient(this.apiKey);
        const response = await client.messages.create({
            model:      this.compressionModel,
            max_tokens: 1200,
            system:     COMPRESS_PROMPT,
            messages:   [{ role: 'user', content: middleText }],
        });
        const block = response.content.find((b) => b.type === 'text');
        return block?.type === 'text' ? block.text.trim() : null;
    }

    private async compressWithOpenAICompatible(middleText: string): Promise<string | null> {
        const baseUrl = BASE_URLS[this.providerKey] ?? OPENAI_BASE_URL;
        return createOpenAICompatibleChatCompletion({
            apiKey:       this.apiKey,
            baseUrl,
            model:        this.compressionModel,
            maxTokens:    1200,
            systemPrompt: COMPRESS_PROMPT,
            userPrompt:   middleText,
        });
    }
}
