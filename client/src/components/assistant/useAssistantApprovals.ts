import { useCallback } from 'react';
import type React from 'react';
import type { ApprovalState, ChatMessage, ChatTurn, RequestOrigin } from './assistant-types';
import { conversationFor } from './assistant-constants';

interface ApprovalDeps {
    messages: ChatMessage[];
    isStreaming: boolean;
    setMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
    setStreamError: (message: string | null) => void;
    setInput: React.Dispatch<React.SetStateAction<string>>;
    newReply: (question: string) => ChatMessage;
    chatRequestBody: (history: ChatTurn[], extra?: Record<string, unknown>) => Record<string, unknown>;
    runChatRequest: (body: Record<string, unknown>, reply: ChatMessage, origin: RequestOrigin) => Promise<{ ok: boolean; status?: number }>;
}

/** Answers to the approval and take-over cards the agent stream puts in the chat. */
export function useAssistantApprovals({
    messages,
    isStreaming,
    setMessages,
    setStreamError,
    setInput,
    newReply,
    chatRequestBody,
    runChatRequest,
}: ApprovalDeps) {
    const answerApproval = useCallback(async (cardId: string, decision: 'approve' | 'deny', scope: 'once' | 'run') => {
        const approval = messages.find((m) => m.id === cardId)?.approval;
        if (!approval || approval.state !== 'waiting' || isStreaming) return;
        const setCardState = (state: ApprovalState) => setMessages((prev) => prev.map((m) => (
            m.id === cardId && m.approval ? { ...m, approval: { ...m.approval, state } } : m
        )));
        setStreamError(null);
        setCardState(decision === 'deny' ? 'denied' : scope === 'run' ? 'approved_run' : 'approved_once');
        const question = [...messages].reverse().find((m) => m.role === 'user')?.content ?? '';
        const reply = newReply(question);
        setMessages((prev) => [...prev, reply]);
        const result = await runChatRequest(
            chatRequestBody(conversationFor(messages), { approval: { toolCallId: approval.toolCallId, decision, scope } }),
            reply,
            { text: question, approvalCardId: cardId },
        );
        if (!result.ok) setCardState(result.status === 410 ? 'expired' : 'waiting');
    }, [chatRequestBody, isStreaming, messages, newReply, runChatRequest, setMessages, setStreamError]);

    const answerTakeover = useCallback(async (cardId: string, takeOver: boolean) => {
        const takeover = messages.find((m) => m.id === cardId)?.takeover;
        if (!takeover || takeover.state !== 'waiting' || isStreaming) return;
        const { origin } = takeover;
        setStreamError(null);
        if (!takeOver) {
            setMessages((prev) => prev
                .filter((m) => m.id !== cardId && m.id !== origin.userMessageId)
                .map((m) => (m.id === origin.approvalCardId && m.approval ? { ...m, approval: { ...m.approval, state: 'waiting' as const } } : m)));
            if (origin.userMessageId) setInput((current) => (current.trim() ? current : origin.text));
            return;
        }
        const setCardState = (state: 'waiting' | 'taken_over') => setMessages((prev) => prev.map((m) => (
            m.id === cardId && m.takeover ? { ...m, takeover: { ...m.takeover, state } } : m
        )));
        setCardState('taken_over');
        const reply = newReply(origin.text);
        setMessages((prev) => [...prev, reply]);
        const result = await runChatRequest({ ...takeover.body, takeOver: true }, reply, origin);
        if (!result.ok) setCardState('waiting');
    }, [isStreaming, messages, newReply, runChatRequest, setInput, setMessages, setStreamError]);

    return { answerApproval, answerTakeover };
}
