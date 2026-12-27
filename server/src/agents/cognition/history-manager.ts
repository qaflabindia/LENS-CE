/**
 * HistoryManager
 *
 * Stateless helpers for ConversationMessage[] manipulation: dangling-tool
 * repair, checkpoint compaction, and message inspection utilities.
 *
 * All public methods either take a history array and mutate it in-place
 * (repair) or return a new array (compact). The runner holds a single
 * `historyMgr` instance configured with the per-session token budget.
 */

import type { ConversationMessage, ConversationContentPart } from '../types.js';
import { compactHistoryDeterministically, estimateTokens } from '../context/compressors/shared.js';
import { filterFailedLoops } from './failed-loop-filter.js';

export class HistoryManager {
    constructor(private readonly maxHistoryTokens: number) {}

    /**
     * Compact history for checkpoint persistence. Preserves an optional tail
     * of messages verbatim (the last assistant turn + its results) so a
     * resumed session starts with the correct pending context.
     */
    compactCheckpointHistory(history: ConversationMessage[], preservedTailMessages = 0): ConversationMessage[] {
        const budget  = Math.min(this.maxHistoryTokens, 20_000);
        // Strip repeated failure loops before compaction so the compressor
        // never summarises noise from retried errors or governance blocks.
        const cleaned = filterFailedLoops(history);
        if (preservedTailMessages <= 0 || cleaned.length <= preservedTailMessages) {
            return compactHistoryDeterministically(cleaned, budget, 10);
        }

        const splitAt = cleaned.length - preservedTailMessages;
        const preservedTail = cleaned.slice(splitAt);
        const tailTokens = estimateTokens(preservedTail);
        const prefixBudget = Math.max(4_000, budget - tailTokens);
        return [
            ...compactHistoryDeterministically(cleaned.slice(0, splitAt), prefixBudget, 8),
            ...preservedTail,
        ];
    }

    /**
     * Repair dangling tool_use blocks in a history array.
     *
     * An assistant message that ends with tool_use blocks must always be
     * immediately followed by a user message carrying exactly the matching
     * tool_result blocks. When a session is resumed from a checkpoint that
     * was persisted mid-turn, the trailing tool_use blocks may be missing
     * their results. This method inserts synthetic error results so the
     * provider sees a valid alternating sequence.
     *
     * Also fixes the degenerate case where a user message mixes text and
     * tool_result blocks (a wire-format violation) by splitting them.
     */
    repairDanglingToolUse(history: ConversationMessage[]): void {
        const repaired: ConversationMessage[] = [];

        for (let index = 0; index < history.length; index += 1) {
            const message = history[index];
            const toolUseIds = this.toolUseIds(message);
            if (toolUseIds.length > 0) {
                repaired.push(message);
                const resultById = new Map<string, Extract<ConversationContentPart, { type: 'tool_result' }>>();
                const deferredTextMessages: ConversationMessage[] = [];
                let scanIndex = index + 1;

                for (; scanIndex < history.length; scanIndex += 1) {
                    const nextMessage = history[scanIndex];
                    if (nextMessage.role === 'assistant') break;

                    for (const part of this.toolResultParts(nextMessage)) {
                        if (toolUseIds.includes(part.toolCallId) && !resultById.has(part.toolCallId)) {
                            resultById.set(part.toolCallId, part);
                        }
                    }

                    const textParts = this.textParts(nextMessage);
                    if (textParts.length > 0) {
                        deferredTextMessages.push({ role: 'user', content: textParts });
                    }
                }

                repaired.push({
                    role: 'user',
                    content: toolUseIds.map((toolCallId) =>
                        resultById.get(toolCallId) ?? this.syntheticDanglingToolResult(toolCallId),
                    ),
                });
                repaired.push(...deferredTextMessages);
                index = scanIndex - 1;
                continue;
            }

            const resultParts = this.toolResultParts(message);
            if (resultParts.length > 0) {
                const textParts = this.textParts(message);
                if (textParts.length > 0) {
                    repaired.push({ role: 'user', content: textParts });
                }
                continue;
            }

            repaired.push(message);
        }

        history.splice(0, history.length, ...repaired);
    }

    // ── Private helpers ───────────────────────────────────────────────────────

    private toolUseIds(message: ConversationMessage | undefined): string[] {
        if (!message || message.role !== 'assistant') return [];
        return message.content
            .filter((part) => part.type === 'tool_use')
            .map((part) => part.toolCallId);
    }

    private toolResultParts(message: ConversationMessage | undefined): Extract<ConversationContentPart, { type: 'tool_result' }>[] {
        if (!message || message.role !== 'user') return [];
        return message.content.filter((part): part is Extract<ConversationContentPart, { type: 'tool_result' }> =>
            part.type === 'tool_result',
        );
    }

    private textParts(message: ConversationMessage): ConversationContentPart[] {
        return message.content.filter((part) => part.type === 'text');
    }

    private syntheticDanglingToolResult(toolCallId: string): Extract<ConversationContentPart, { type: 'tool_result' }> {
        return {
            type: 'tool_result' as const,
            toolCallId,
            content: 'Previous session stopped before this tool ran. Re-plan from the current runtime state; do not assume this tool changed state.',
            isError: true,
        };
    }
}
