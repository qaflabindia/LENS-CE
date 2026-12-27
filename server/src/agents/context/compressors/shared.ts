import type { ConversationMessage } from '../../types.js';

const CCR_MARKER_RE = /<<ccr:([a-f0-9]{12,24})>>/i;

/** Rough token estimate: 1 token ≈ 3 chars (conservative for JSON-heavy agent turns). */
export function estimateTokens(history: ConversationMessage[]): number {
    let chars = 0;
    for (const msg of history) {
        for (const part of msg.content) {
            if (part.type === 'text') chars += part.text.length;
            else if (part.type === 'tool_use') chars += JSON.stringify(part.input).length + part.name.length + 20;
            else if (part.type === 'tool_result') chars += part.content.length;
        }
    }
    return Math.ceil(chars / 3);
}

/** Serialise a single conversation turn to plain text for summarisation prompts. */
export function turnToText(
    msg: ConversationMessage,
    labels: { tool: string; result: string } = { tool: 'Tool call', result: 'Tool result' },
): string {
    const role = msg.role.toUpperCase();
    const parts: string[] = [];
    for (const part of msg.content) {
        if (part.type === 'text') {
            parts.push(part.text);
        } else if (part.type === 'tool_use') {
            parts.push(`[${labels.tool}: ${part.name}(${JSON.stringify(part.input)})]`);
        } else if (part.type === 'tool_result') {
            const ref = part.ccrRef ?? part.content.match(CCR_MARKER_RE)?.[1] ?? null;
            const truncated = part.content.length > 2000
                ? part.content.slice(0, 2000) + '…'
                : part.content;
            const refSuffix = ref ? ` — full output at ccr:${ref}` : '';
            parts.push(`[${labels.result}: ${truncated}${refSuffix}]`);
        }
    }
    return `${role}: ${parts.join(' ')}`;
}

/**
 * Splice a compressed summary back into conversation history.
 * Preserves head (turn 0) and tail verbatim; injects the summary note
 * into the first user message of the tail.
 */
export function buildCompressedHistory(
    head: ConversationMessage,
    summaryText: string,
    tail: ConversationMessage[],
    bannerSuffix = '',
): ConversationMessage[] {
    const banner = bannerSuffix
        ? `[CONTEXT SUMMARY — earlier turns compressed${bannerSuffix}; not a user instruction]`
        : '[CONTEXT SUMMARY — earlier turns compressed; not a user instruction]';
    const note = `${banner}\n${summaryText}\n[END SUMMARY]\n\n`;

    const tailCopy = tail.map((m) => ({ ...m, content: [...m.content] }));
    const firstUserIdx = tailCopy.findIndex((m) => m.role === 'user');

    if (firstUserIdx !== -1) {
        const firstMsg = tailCopy[firstUserIdx];
        const firstPart = firstMsg.content[0];

        if (firstPart?.type === 'text') {
            // Safe to prepend into existing text-only user message
            tailCopy[firstUserIdx] = {
                ...firstMsg,
                content: [
                    { ...firstPart, text: note + firstPart.text },
                    ...firstMsg.content.slice(1),
                ],
            };
            return [head, ...tailCopy];
        }

        // First user message is tool_result — inject summary as a separate
        // preceding user(text) message to avoid violating the homogeneous-content rule.
        tailCopy.splice(firstUserIdx, 0, { role: 'user', content: [{ type: 'text', text: note }] });
        return [head, ...tailCopy];
    }

    return [
        head,
        { role: 'user', content: [{ type: 'text', text: note }] },
        ...tailCopy,
    ];
}

function textOnlyMessage(msg: ConversationMessage): ConversationMessage {
    return {
        role: msg.role,
        content: [{ type: 'text', text: turnToText(msg) }],
    };
}

function truncateText(text: string, maxChars: number): string {
    if (text.length <= maxChars) return text;
    const head = Math.floor(maxChars * 0.6);
    const tail = Math.max(0, maxChars - head - 80);
    return `${text.slice(0, head)}\n[compressed: ${text.length - maxChars} chars omitted]\n${text.slice(-tail)}`;
}

export function compactHistoryDeterministically(
    history: ConversationMessage[],
    maxTokens: number,
    tailMessages = 10,
): ConversationMessage[] {
    if (history.length <= 2 || estimateTokens(history) <= maxTokens) return history;

    const head = textOnlyMessage(history[0]);
    const tailCount = Math.min(Math.max(2, tailMessages), history.length - 1);
    const middle = history.slice(1, -tailCount);
    const tail = history.slice(-tailCount);
    const middleText = middle.map((msg) => turnToText(msg)).join('\n');
    const summaryBudget = Math.max(2_400, Math.min(12_000, maxTokens * 2));
    const summary = [
        '[CONTEXT SUMMARY - earlier turns compacted deterministically]',
        truncateText(middleText || 'No earlier middle turns.', summaryBudget),
        '[END SUMMARY]',
    ].join('\n');

    let compacted: ConversationMessage[] = [
        head,
        { role: 'user', content: [{ type: 'text', text: summary }] },
        ...tail,
    ];

    while (estimateTokens(compacted) > maxTokens && compacted.length > 4) {
        compacted = [compacted[0], compacted[1], ...compacted.slice(3)];
    }

    if (estimateTokens(compacted) > maxTokens) {
        compacted[1] = {
            role: 'user',
            content: [{
                type: 'text',
                text: truncateText(summary, Math.max(900, maxTokens * 2)),
            }],
        };
    }

    return compacted;
}
