import type { ConversationMessage } from '../types.js';

export function sanitizeConversationHistory(
    messages: ConversationMessage[],
): ConversationMessage[] {
    return messages.flatMap((message) => {
        const content = message.content.filter((part) => (
            part.type !== 'text' || part.text.trim().length > 0
        ));
        return content.length > 0 ? [{ ...message, content }] : [];
    });
}
