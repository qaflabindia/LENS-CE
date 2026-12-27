import type { AgentChatStreamEvent } from './assistant-types';

export async function consumeAssistantStream(
    reader: ReadableStreamDefaultReader<Uint8Array>,
    onEvent: (event: AgentChatStreamEvent) => void,
): Promise<void> {
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
            if (!line.startsWith('data: ')) continue;
            let event: AgentChatStreamEvent;
            try {
                event = JSON.parse(line.slice(6)) as AgentChatStreamEvent;
            } catch {
                continue;
            }
            // Outside the try: the 'error' event handler throws so the caller can show it.
            onEvent(event);
        }
    }
}
