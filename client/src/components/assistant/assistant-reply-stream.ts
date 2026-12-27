import type React from 'react';
import type { AgentChatStreamEvent, ChatMessage, RequestOrigin } from './assistant-types';
import { settleWaiting, TASK_MUTATING_TOOLS } from './assistant-constants';

type SetMessages = React.Dispatch<React.SetStateAction<ChatMessage[]>>;
type StreamEvent<T extends AgentChatStreamEvent['type']> = Extract<AgentChatStreamEvent, { type: T }>;

interface ReplyStreamOptions {
    reply: ChatMessage;
    origin: RequestOrigin;
    body: Record<string, unknown>;
    setMessages: SetMessages;
    newReply: (question: string) => ChatMessage;
    toolStartTimes: Map<string, number>;
    onTaskMutated?: () => void;
}

/**
 * Tracks the assistant reply a single chat request is writing into, and applies
 * each SSE event to the message list. An 'error' event throws so the caller can
 * show it.
 */
export function createReplyStream({
    reply,
    origin,
    body,
    setMessages,
    newReply,
    toolStartTimes,
    onTaskMutated,
}: ReplyStreamOptions) {
    let replyId: string | null = reply.id;
    let accumulated = '';
    let producedText = false;

    const close = () => {
        if (!replyId) return;
        const id = replyId;
        const text = accumulated;
        setMessages((prev) => prev.flatMap((m) => {
            if (m.id !== id) return [m];
            return text ? [{ ...m, content: text, streaming: false }] : [];
        }));
        replyId = null;
        accumulated = '';
    };
    const addCard = (card: ChatMessage) => setMessages((prev) => [...prev, card]);
    const thinkingCard = (content: string): ChatMessage => ({
        id: `think-${Date.now()}-${Math.random()}`,
        role: 'thinking',
        content,
        timestamp: Date.now(),
    });

    const onTextDelta = (text: string) => {
        if (!replyId) {
            const next = newReply(origin.text);
            replyId = next.id;
            addCard(next);
        }
        accumulated += text;
        producedText = true;
        const id = replyId;
        const snapshot = accumulated;
        setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, content: snapshot, streaming: true } : m)));
    };

    const onToolStart = (event: StreamEvent<'tool_start'>) => {
        const name = typeof event.toolName === 'string' ? event.toolName : null;
        const tId = typeof event.toolId === 'string' ? event.toolId : `tool-${Date.now()}`;
        toolStartTimes.set(tId, Date.now());
        addCard({
            id: `tmsg-${tId}`,
            role: 'tool',
            content: '',
            timestamp: Date.now(),
            toolId: tId,
            toolName: name ?? undefined,
            toolInput: event.input ?? undefined,
            toolStatus: 'running',
        });
    };

    const onToolResult = (event: StreamEvent<'tool_result'>) => {
        const tId = typeof event.toolId === 'string' ? event.toolId : null;
        const startTime = tId ? toolStartTimes.get(tId) : undefined;
        const durationMs = startTime != null ? Date.now() - startTime : undefined;
        const toolName = typeof event.toolName === 'string' ? event.toolName : String(event.toolName ?? 'Tool');
        const result = event.result && typeof event.result === 'object'
            ? { content: String(event.result.content ?? ''), isError: Boolean(event.result.isError) }
            : { content: String(event.result ?? ''), isError: false };
        setMessages((prev) => prev.map((m) => {
            if (m.role === 'tool' && m.toolStatus === 'running' && (tId ? m.toolId === tId : true)) {
                return {
                    ...m,
                    toolResult: result,
                    toolStatus: (result.isError ? 'error' : 'done') as 'error' | 'done',
                    toolDurationMs: durationMs,
                };
            }
            return m;
        }));
        const id = replyId;
        if (id && !result.isError && result.content) {
            setMessages((prev) => prev.map((m) =>
                m.id === id
                    ? { ...m, evaluationContexts: [...(m.evaluationContexts ?? []), `${toolName}: ${result.content}`] }
                    : m,
            ));
        }
        if (!result.isError && TASK_MUTATING_TOOLS.has(toolName)) {
            onTaskMutated?.();
        }
    };

    const onSteerReceived = (event: StreamEvent<'steer_received'>) => {
        for (const text of event.consoleMessages ?? []) {
            addCard(thinkingCard(`Message from the Command Center console: ${text}`));
        }
        const delivered = event.messages ?? [];
        if (delivered.length === 0) return;
        close();
        const next = newReply(delivered.join('\n\n'));
        replyId = next.id;
        setMessages((prev) => {
            const updated = settleWaiting(prev, delivered, undefined);
            return [...updated.filter((m) => !m.steer), next, ...updated.filter((m) => m.steer)];
        });
    };

    const handle = (event: AgentChatStreamEvent) => {
        if ((event.type === 'delta' || event.type === 'text_delta') && typeof event.text === 'string') {
            onTextDelta(event.text);
        } else if (event.type === 'thinking_delta' && typeof event.text === 'string') {
            addCard(thinkingCard(event.text));
        } else if (event.type === 'tool_start') {
            onToolStart(event);
        } else if (event.type === 'tool_result') {
            onToolResult(event);
        } else if (event.type === 'approval_required') {
            close();
            addCard({
                id: `approval-${event.toolCallId}`,
                role: 'assistant',
                content: '',
                timestamp: Date.now(),
                approval: {
                    toolCallId: event.toolCallId,
                    capabilityName: event.capabilityName,
                    input: event.input ?? {},
                    message: event.message ?? '',
                    state: 'waiting',
                },
            });
        } else if (event.type === 'takeover_required') {
            close();
            addCard({
                id: `takeover-${Date.now()}`,
                role: 'assistant',
                content: '',
                timestamp: Date.now(),
                takeover: { holders: event.holders ?? [], state: 'waiting', body, origin },
            });
        } else if (event.type === 'steer_received') {
            onSteerReceived(event);
        } else if (event.type === 'steer_returned') {
            const returned = event.messages ?? [];
            if (returned.length > 0) setMessages((prev) => settleWaiting(prev, returned, 'queued'));
        } else if (event.type === 'done') {
            close();
        } else if (event.type === 'error') {
            throw new Error(typeof event.message === 'string' ? event.message : 'Stream error');
        }
    };

    return { handle, close, producedText: () => producedText };
}
