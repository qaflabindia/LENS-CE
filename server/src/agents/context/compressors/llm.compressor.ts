/**
 * LlmContextCompressor
 *
 * Middle-only context compression using an auxiliary LLM — defaults to
 * Gemini 2.0 Flash via Google's OpenAI-compatible endpoint so that the
 * primary model's Anthropic prompt-cache key for the conversation head
 * is never touched.
 *
 * Strategy:
 *   1. Protect head (turn 0, the original task prompt) and tail (last 4 turns).
 *   2. Extract the middle turns (everything between head and tail).
 *   3. Serialise the middle turns into plain text.
 *   4. Call the auxiliary model with a compression prompt.
 *   5. Inject the summary as a user context note prepended to the first
 *      surviving user message in the tail (same pattern as compactHistory).
 *
 * Config keys (from org.settings.contextCompression.config):
 *   auxModel    — model id, default: "gemini-2.0-flash"
 *   auxApiKey   — API key for the auxiliary model provider
 *   auxBaseUrl  — base URL (OpenAI-compatible), default: Google AI gateway
 *   threshold   — fraction of maxTokens that triggers compression (default: 0.85)
 */

import type { ContextCompressor, CompressParams } from '../types.js';
import type { ConversationMessage } from '../../types.js';
import { GOOGLE_AI_BASE_URL } from '../../constants.js';
import { createOpenAICompatibleChatCompletion } from '../../providers/openai-compatible/openai-compatible-completion.js';
import { estimateTokens, turnToText, buildCompressedHistory } from './shared.js';

const DEFAULT_MODEL = 'gemini-2.0-flash';
const DEFAULT_THRESHOLD = 0.85;
const COMPRESS_PROMPT =
    'You are a conversation summariser for an AI agent system. ' +
    'Below are the middle turns of an agent conversation that has been trimmed for context management. ' +
    'Write a concise but complete summary (max 900 words) that preserves: ' +
    '(1) all tool calls and their outcomes, ' +
    '(2) key decisions and reasoning steps, ' +
    '(3) any errors encountered and how they were handled, ' +
    '(4) the current progress state. ' +
    'Write in third-person past tense. Output only the summary text — no headers, no meta-commentary.';

export interface LlmCompressorConfig {
    auxModel?: string;
    auxApiKey: string;
    auxBaseUrl?: string;
    threshold?: number;
}

export class LlmContextCompressor implements ContextCompressor {
    private readonly model: string;
    private readonly apiKey: string;
    private readonly baseUrl: string;
    private readonly threshold: number;

    constructor(config: LlmCompressorConfig) {
        this.model = config.auxModel ?? DEFAULT_MODEL;
        this.apiKey = config.auxApiKey;
        this.baseUrl = config.auxBaseUrl ?? GOOGLE_AI_BASE_URL;
        this.threshold = config.threshold ?? DEFAULT_THRESHOLD;
    }

    shouldCompress(history: ConversationMessage[], maxTokens: number): boolean {
        return estimateTokens(history) > this.threshold * maxTokens;
    }

    async compress(params: CompressParams): Promise<ConversationMessage[]> {
        const { history } = params;
        if (history.length < 6) return history;

        const head = history[0];
        const tailStart = Math.max(1, history.length - 4);
        const middle = history.slice(1, tailStart);
        const tail = history.slice(tailStart);

        if (middle.length === 0) return history;

        const middleText = middle.map((m) => turnToText(m)).join('\n\n');

        try {
            const summary = await createOpenAICompatibleChatCompletion({
                apiKey: this.apiKey,
                baseUrl: this.baseUrl,
                model: this.model,
                maxTokens: 1200,
                systemPrompt: COMPRESS_PROMPT,
                userPrompt: middleText,
            });
            if (!summary) return history;

            return buildCompressedHistory(head, summary, tail);
        } catch (err) {
            console.warn('[Compression:LLM] auxiliary model call failed, skipping compression:', err);
            return history;
        }
    }
}
