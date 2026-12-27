/**
 * FailedLoopFilter
 *
 * Removes repeated consecutive failed tool-call loops from conversation history
 * before the history is compressed or sent to the LLM.
 *
 * Rules applied in order:
 *  1. Governance BLOCKED results   → replaced with a compact placeholder once the
 *                                    model has answered them; until then the denial
 *                                    stays whole so the model reads its user hint.
 *  2. Guardrail GUARDRAIL results  → always replaced with compact placeholder.
 *  3. Same tool + same input failing ≥ 2 consecutive times
 *     → all but the first assistant text are dropped; the result is collapsed
 *       to "[failed: tool_name × N — ERROR_CODE]".
 *  4. A single error on first attempt with unique input → kept (informative).
 *  5. Successful tool calls → always kept.
 *  6. Assistant reasoning text before a failed turn → always kept.
 *
 * The filter returns a new array and does not mutate the input.
 */

import type { ConversationMessage, ConversationContentPart } from '../types.js';

type ToolResultPart = Extract<ConversationContentPart, { type: 'tool_result' }>;
type ToolUsePart   = Extract<ConversationContentPart, { type: 'tool_use' }>;

const BLOCKED_PREFIX   = 'BLOCKED:';
const GUARDRAIL_PREFIX = 'GUARDRAIL:';

function getToolUseParts(msg: ConversationMessage): ToolUsePart[] {
    if (msg.role !== 'assistant') return [];
    return msg.content.filter((p): p is ToolUsePart => p.type === 'tool_use');
}

function getToolResultParts(msg: ConversationMessage): ToolResultPart[] {
    if (msg.role !== 'user') return [];
    return msg.content.filter((p): p is ToolResultPart => p.type === 'tool_result');
}

function extractErrorCode(content: string): string {
    const m = content.match(/^Code:\s*([A-Z0-9_]+)/m) ?? content.match(/ERROR:\s*([A-Z0-9_]+)/);
    return m?.[1] ?? 'ERROR';
}

function extractGroundingLine(content: string, field: string): string | null {
    const match = content.match(new RegExp(`^${field}:\\s*(.+)$`, 'm'));
    return match?.[1]?.trim() ?? null;
}

function blockedPlaceholder(toolName: string, reason: string): ConversationMessage {
    const short = reason.slice(BLOCKED_PREFIX.length).split('\n')[0].trim().slice(0, 80);
    return {
        role: 'user',
        content: [{
            type: 'text',
            text: `[blocked: ${toolName} - ${short}]`,
        }],
    };
}

function guardrailPlaceholder(toolName: string): ConversationMessage {
    return {
        role: 'user',
        content: [{
            type: 'text',
            text: `[guardrail: ${toolName}]`,
        }],
    };
}

function collapsedFailurePlaceholder(
    toolCallId: string,
    toolName: string,
    count: number,
    errorCode: string,
    originalContent: string,
): ConversationMessage {
    const cause = extractGroundingLine(originalContent, 'Cause');
    const fingerprint = extractGroundingLine(originalContent, 'Fingerprint');
    const diagnostic = extractGroundingLine(originalContent, 'Diagnostic');
    return {
        role: 'user',
        content: [{
            type: 'tool_result',
            toolCallId,
            content: [
                `[failed: ${toolName} × ${count} — ${errorCode}]`,
                cause ? `Cause: ${cause.slice(0, 500)}` : null,
                fingerprint ? `Fingerprint: ${fingerprint}` : null,
                diagnostic ? `Diagnostic: ${diagnostic}` : null,
            ].filter(Boolean).join('\n'),
            isError: true,
        }],
    };
}

interface FailPair {
    assistantIdx: number;
    resultIdx:    number;
    toolCallId:   string;
    toolName:     string;
    inputKey:     string;
    isError:      boolean;
    errorContent: string;
}

export function filterFailedLoops(history: ConversationMessage[]): ConversationMessage[] {
    if (history.length < 4) return history;

    // Identify consecutive (assistant tool_use, user tool_result) pairs
    const pairs: FailPair[] = [];
    for (let i = 0; i < history.length - 1; i++) {
        const aMsg = history[i];
        const rMsg = history[i + 1];
        const uses    = getToolUseParts(aMsg);
        const results = getToolResultParts(rMsg);
        if (uses.length === 1 && results.length === 1) {
            pairs.push({
                assistantIdx: i,
                resultIdx:    i + 1,
                toolCallId:   uses[0].toolCallId,
                toolName:     uses[0].name,
                inputKey:     JSON.stringify(uses[0].input),
                isError:      Boolean(results[0].isError),
                errorContent: results[0].content,
            });
        }
    }

    let lastAssistantIdx = -1;
    for (let i = history.length - 1; i >= 0; i--) {
        if (history[i].role === 'assistant') { lastAssistantIdx = i; break; }
    }

    // Decide which indices to drop/replace
    const drop    = new Set<number>();
    const replace = new Map<number, ConversationMessage>();

    for (let p = 0; p < pairs.length; p++) {
        const pair = pairs[p];
        if (!pair.isError) continue;

        const content = pair.errorContent;

        if (content.startsWith(BLOCKED_PREFIX)) {
            if (pair.assistantIdx < lastAssistantIdx) {
                replace.set(pair.resultIdx, blockedPlaceholder(pair.toolName, content));
                drop.add(pair.assistantIdx);
            }
            continue;
        }

        // Always compact guardrail hits
        if (content.startsWith(GUARDRAIL_PREFIX)) {
            replace.set(pair.resultIdx, guardrailPlaceholder(pair.toolName));
            drop.add(pair.assistantIdx);
            continue;
        }

        // Find how long the same-tool same-input failure run extends
        let runEnd = p;
        while (
            runEnd + 1 < pairs.length &&
            pairs[runEnd + 1].toolName === pair.toolName &&
            pairs[runEnd + 1].inputKey === pair.inputKey &&
            pairs[runEnd + 1].isError
        ) {
            runEnd++;
        }

        const runLength = runEnd - p + 1;
        if (runLength >= 2) {
            const errorCode = extractErrorCode(content);
            // Keep the first assistant reasoning message but replace its result
            replace.set(
                pair.resultIdx,
                collapsedFailurePlaceholder(pair.toolCallId, pair.toolName, runLength, errorCode, content),
            );
            // Drop all subsequent retry pairs entirely
            for (let r = p + 1; r <= runEnd; r++) {
                drop.add(pairs[r].assistantIdx);
                drop.add(pairs[r].resultIdx);
            }
            p = runEnd;
        }
        // Single unique failure: keep as-is
    }

    return history
        .map((msg, idx) => replace.has(idx) ? replace.get(idx)! : msg)
        .filter((_, idx) => !drop.has(idx));
}
