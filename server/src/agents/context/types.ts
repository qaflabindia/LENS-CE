import type { ConversationMessage } from '../types.js';

export interface CompressParams {
    history: ConversationMessage[];
    /** Original system prompt — protected from compression. */
    systemPrompt?: string;
    /**
     * Token budget for history. Compression triggers at `threshold × maxTokens`.
     * Defaults to the ToolCallLoopRunner's maxHistoryTokens (100 000).
     */
    maxTokens: number;
    orgId: string;
    sessionId?: string;
}

export interface ContextCompressor {
    /**
     * Returns true when history has grown past the configured threshold
     * and should be compressed before the next provider turn.
     */
    shouldCompress(history: ConversationMessage[], maxTokens: number): boolean;

    /**
     * Compresses the conversation history by summarising the middle turns
     * (everything except the initial user message and the last 4 turns),
     * using an auxiliary model that is NOT the primary Claude model so that
     * the Anthropic prompt-cache key for the head of conversation is preserved.
     *
     * Always returns a valid alternating user/assistant sequence.
     */
    compress(params: CompressParams): Promise<ConversationMessage[]>;
}
