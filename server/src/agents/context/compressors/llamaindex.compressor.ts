/**
 * LlamaIndexContextCompressor
 *
 * Compresses conversation history using LlamaIndex's SummaryIndex, which
 * builds a tree-structured index over conversation turns and queries it
 * with an LLM to produce a dense summary.
 *
 * Same middle-only protection strategy as the LLM compressor:
 *   - head  (turn 0) preserved verbatim
 *   - tail  (last 4 turns) preserved verbatim
 *   - middle → SummaryIndex → single dense summary injected into tail
 *
 * Uses OpenAI-compatible LLM for the SummaryIndex query (NOT Claude) so
 * the primary model's prompt-cache key remains stable.
 *
 * Config keys (from org.settings.contextCompression.config):
 *   openaiApiKey  — OpenAI API key (for LLM + embeddings)
 *   auxModel      — model for summarisation, default: "gpt-4o-mini"
 *   threshold     — fraction of maxTokens to trigger compression (default: 0.85)
 */

import type { ContextCompressor, CompressParams } from '../types.js';
import type { ConversationMessage } from '../../types.js';
import { estimateTokens, turnToText, buildCompressedHistory } from './shared.js';

const DEFAULT_MODEL = 'gpt-4o-mini';
const DEFAULT_THRESHOLD = 0.85;
const SUMMARY_QUERY =
    'Provide a concise but complete summary (max 900 words) of this conversation history. ' +
    'Preserve all tool calls and outcomes, key decisions, reasoning steps, errors encountered, ' +
    'and current progress state. Third-person past tense. No headers or meta-commentary.';

export interface LlamaIndexCompressorConfig {
    openaiApiKey: string;
    auxModel?: string;
    threshold?: number;
}

export class LlamaIndexContextCompressor implements ContextCompressor {
    private readonly openaiApiKey: string;
    private readonly model: string;
    private readonly threshold: number;

    constructor(config: LlamaIndexCompressorConfig) {
        this.openaiApiKey = config.openaiApiKey;
        this.model = config.auxModel ?? DEFAULT_MODEL;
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

        try {
            // Lazy-import to avoid startup cost when compressor is not configured.
            // Use TreeSummarize directly — it accepts { llm } as a typed first-class
            // option (BaseSynthesizerOptions.llm) so Settings.llm is never mutated
            // (multi-tenant safe).  No SummaryIndex needed: TreeSummarize takes raw
            // TextNode arrays directly via synthesize(), skipping the index layer.
            const { TreeSummarize, TextNode } = await import('llamaindex');
            const { OpenAI: LIOpenAI } = await import('@llamaindex/openai');

            const llm = new LIOpenAI({
                model: this.model,
                apiKey: this.openaiApiKey,
            });

            const synthesizer = new TreeSummarize({ llm });

            const nodes = middle.map((m, i) => ({
                node: new TextNode({ text: turnToText(m, { tool: 'Tool', result: 'Result' }), id_: `turn-${i}` }),
                score: 1,
            }));

            const result = await synthesizer.synthesize({
                query: SUMMARY_QUERY,
                nodes,
            });
            const summary = result.toString().trim();

            if (!summary) return history;

            return buildCompressedHistory(head, summary, tail, ' via LlamaIndex SummaryIndex');
        } catch (err) {
            console.warn('[Compression:LlamaIndex] SummaryIndex compression failed, skipping:', err);
            return history;
        }
    }
}
