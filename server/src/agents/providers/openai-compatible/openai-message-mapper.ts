import type { ConversationMessage } from '../../types.js';
import type OpenAI from 'openai';

type OAIMessage = OpenAI.Chat.ChatCompletionMessageParam;

/**
 * Convert LENS normalized conversation history to OpenAI-compatible messages.
 *
 * Mapping rules:
 *  - user  text parts            → user  message (string content)
 *  - user  tool_result parts     → individual "tool" role messages (one per result)
 *  - assistant text parts        → assistant message content string
 *  - assistant tool_use parts    → assistant message with tool_calls array
 *
 * OpenAI does not allow mixing regular text and tool results in a single user
 * message, so a user message that contains tool_result parts is emitted as
 * separate "tool" role entries (one per result), preceding any text parts.
 */
export function toLensMessagesToOpenAI(
    messages: ConversationMessage[],
    systemPrompt?: string | null,
): OAIMessage[] {
    const result: OAIMessage[] = [];

    if (systemPrompt) {
        result.push({ role: 'system', content: systemPrompt });
    }

    for (const msg of messages) {
        if (msg.role === 'assistant') {
            const textParts = msg.content.filter((p) => p.type === 'text');
            const toolUseParts = msg.content.filter((p) => p.type === 'tool_use');

            const toolCalls: OpenAI.Chat.ChatCompletionMessageToolCall[] = toolUseParts.map(
                (p) => {
                    if (p.type !== 'tool_use') throw new Error('unexpected');
                    return {
                        id: p.toolCallId,
                        type: 'function',
                        function: {
                            name: p.name,
                            arguments: JSON.stringify(p.input),
                        },
                    };
                },
            );

            const assistantMsg: OpenAI.Chat.ChatCompletionAssistantMessageParam = {
                role: 'assistant',
                content: textParts.map((p) => (p.type === 'text' ? p.text : '')).join('') || null,
            };
            if (toolCalls.length > 0) {
                assistantMsg.tool_calls = toolCalls;
            }
            result.push(assistantMsg);
            continue;
        }

        // user role — may contain text parts and/or tool_result parts
        const toolResults = msg.content.filter((p) => p.type === 'tool_result');
        const textParts = msg.content.filter((p) => p.type === 'text');

        // Emit tool results first as individual "tool" role messages
        for (const part of toolResults) {
            if (part.type !== 'tool_result') continue;
            result.push({
                role: 'tool',
                tool_call_id: part.toolCallId,
                content: part.content,
            });
        }

        // Then any plain text user turns
        if (textParts.length > 0) {
            const text = textParts.map((p) => (p.type === 'text' ? p.text : '')).join('');
            if (text.trim()) {
                result.push({ role: 'user', content: text });
            }
        }
    }

    return result;
}
