import type { AttachedFile, ChatMessage } from './assistant-types';
import { activityFingerprint, extractDraftJson } from './assistant-constants';

export function visibleChatMessages(messages: ChatMessage[]): ChatMessage[] {
    return messages.filter((message) => {
        if (message.role === 'user') return true;
        if (message.role !== 'assistant') return false;
        return message.streaming
            || message.content.trim()
            || (message.proposals?.length ?? 0) > 0
            || Boolean(message.approval || message.takeover);
    });
}

/** Tool and thinking cards for the activity pane; repeats of the same tool call collapse into one row. */
export function collapseActivity(messages: ChatMessage[]): ChatMessage[] {
    const collapsed: ChatMessage[] = [];
    const indexByFingerprint = new Map<string, number>();

    for (const message of messages) {
        if (message.role !== 'tool' && message.role !== 'thinking') continue;
        if (message.role === 'thinking') {
            collapsed.push(message);
            continue;
        }

        const key = activityFingerprint(message);
        const existingIndex = indexByFingerprint.get(key);
        if (existingIndex === undefined) {
            indexByFingerprint.set(key, collapsed.length);
            collapsed.push(message);
            continue;
        }

        const previous = collapsed[existingIndex];
        collapsed[existingIndex] = {
            ...previous,
            ...message,
            id: previous.id,
            timestamp: previous.timestamp,
            toolDurationMs: message.toolDurationMs ?? previous.toolDurationMs,
        };
    }

    return collapsed;
}

export function latestDraftJson(chatMessages: ChatMessage[]): string | null {
    for (let i = chatMessages.length - 1; i >= 0; i--) {
        const msg = chatMessages[i];
        if (msg.role !== 'assistant' || msg.streaming) continue;
        const draft = extractDraftJson(msg.content);
        if (draft) return draft;
    }
    return null;
}

export function withAttachments(text: string, attachments: AttachedFile[]): string {
    if (attachments.length === 0) return text;
    const fileBlocks = attachments.map((f) =>
        f.uploadedAs
            ? `[File uploaded to shared folder: "${f.uploadedAs}" — use list_shared_files then read_shared_file("${f.uploadedAs}") to access it]`
            : `[Attached file: ${f.name}]\n\`\`\`\n${f.content}\n\`\`\``,
    );
    return fileBlocks.join('\n\n') + (text ? '\n\n' + text : '');
}

export function inlineAttachmentContexts(attachments: AttachedFile[]): string[] {
    return attachments
        .filter((file) => !file.uploadedAs)
        .map((file) => `[Attached file: ${file.name}]\n${file.content}`);
}

export function patchMessage(id: string, patch: Partial<ChatMessage>) {
    return (prev: ChatMessage[]) => prev.map((m) => (m.id === id ? { ...m, ...patch } : m));
}
