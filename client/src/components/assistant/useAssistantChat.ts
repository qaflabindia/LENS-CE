import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuthStore } from '../../store/authStore';
import type {
    ChatMessage,
    ChatTurn,
    OrgUser,
    RequestOrigin,
    SkillProposal,
    TaskContext,
} from './assistant-types';
import { conversationFor, estimateTokens, settleOpenCards } from './assistant-constants';
import { useAssistantFiles } from './useAssistantFiles';
import { useAssistantProviders } from './useAssistantProviders';
import { consumeAssistantStream } from './assistant-stream-runner';
import { useAssistantSession } from './useAssistantSession';
import { useAssistantInput, useResponseMode } from './useAssistantInput';
import { useAssistantApprovals } from './useAssistantApprovals';
import { useAssistantCommands } from './useAssistantCommands';
import { createReplyStream } from './assistant-reply-stream';
import {
    collapseActivity,
    inlineAttachmentContexts,
    latestDraftJson,
    patchMessage,
    visibleChatMessages,
    withAttachments,
} from './assistant-message-views';
import {
    clearStoredConversation,
    tenantHeaders,
    errorMessageFrom,
    postChat,
    requestResponseScore,
} from './assistant-requests';

export interface UseAssistantChatOptions {
    isOpen: boolean;
    mode?: 'workflow' | 'agent';
    taskContext?: TaskContext;
    conversationKey?: number;
    pendingQuery?: string;
    onPendingQuerySent?: () => void;
    onTaskMutated?: () => void;
    onApplyDraft?: (rawJson: string) => void | Promise<void>;
    onClose: () => void;
}

const prependToInput = (text: string) => (current: string) => (current.trim() ? `${text}\n\n${current}` : text);

export function useAssistantChat({
    isOpen,
    mode = 'workflow',
    taskContext,
    conversationKey,
    pendingQuery,
    onPendingQuerySent,
    onTaskMutated,
    onApplyDraft,
    onClose,
}: UseAssistantChatOptions) {
    const { activeOrgId, user } = useAuthStore();
    const orgId = activeOrgId || user?.orgId || '';

    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [isStreaming, setIsStreaming] = useState(false);
    const [streamError, setStreamError] = useState<string | null>(null);
    const [sessionReady, setSessionReady] = useState(false);
    const [headerTitle, setHeaderTitle] = useState<string | undefined>(taskContext?.title);
    const [maxToolTurns, setMaxToolTurns] = useState(10);
    const [isApplyingDraft, setIsApplyingDraft] = useState(false);
    const [responseMode, setResponseMode] = useResponseMode(mode, orgId);

    const toolStartTimesRef = useRef<Map<string, number>>(new Map());
    const abortRef = useRef<AbortController | null>(null);
    const activeStreamsRef = useRef(0);
    const bottomRef = useRef<HTMLDivElement>(null);
    const activityBottomRef = useRef<HTMLDivElement>(null);

    const {
        attachments,
        setAttachments,
        isDragOver,
        fileInputRef,
        handleFileInput,
        handleDragOver,
        handleDragLeave,
        handleDrop,
    } = useAssistantFiles(mode, tenantHeaders);

    const {
        providers,
        selectedProvider,
        selectedModel,
        orgUsers,
        mentionQuery,
        setMentionQuery,
        setMentionAnchorPos,
        handleModelSelect,
        handleMentionSelect: baseHandleMentionSelect,
    } = useAssistantProviders(isOpen, orgId, tenantHeaders);

    const { input, setInput, slashQuery, setSlashQuery, inputRef, handleInputChange } =
        useAssistantInput(isOpen, setMentionQuery, setMentionAnchorPos);

    const handleMentionSelect = useCallback((u: OrgUser) => {
        baseHandleMentionSelect(u, input, inputRef, (newVal) => setInput(newVal));
    }, [baseHandleMentionSelect, input, inputRef, setInput]);

    const chatMessages = useMemo(() => visibleChatMessages(messages), [messages]);
    const activityMessages = useMemo(() => collapseActivity(messages), [messages]);
    const tokenCount = useMemo(() => estimateTokens(chatMessages), [chatMessages]);
    const draftJson = useMemo(() => latestDraftJson(chatMessages), [chatMessages]);

    const { persistConversation } = useAssistantSession({
        isOpen,
        mode,
        taskContext,
        conversationKey,
        tenantHeaders,
        messages,
        setMessages,
        setAttachments,
        setHeaderTitle,
        setStreamError,
        sessionReady,
        setSessionReady,
    });

    useEffect(() => {
        bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
        activityBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [messages]);

    useEffect(() => () => { abortRef.current?.abort(); }, []);

    useEffect(() => {
        if (isStreaming) return;
        const unread = messages.filter((m) => m.steer === 'queued');
        if (unread.length === 0) return;
        setMessages((prev) => prev.filter((m) => m.steer !== 'queued'));
        setInput(prependToInput(unread.map((m) => m.content).join('\n\n')));
        setStreamError('The agent finished before it read your message, so it was not sent. It is back in the message box.');
    }, [isStreaming, messages, setInput]);

    const applyProposalRef = useRef<((p: SkillProposal) => void) | null>(null);
    const handleApplyProposal = useCallback((proposal: SkillProposal) => {
        applyProposalRef.current?.(proposal);
    }, []);

    const beginStream = () => {
        activeStreamsRef.current += 1;
        setIsStreaming(true);
    };
    const endStream = () => {
        activeStreamsRef.current -= 1;
        setIsStreaming(activeStreamsRef.current > 0);
    };

    const { handleSlashSelect, runTextCommand } = useAssistantCommands({
        mode,
        inputRef,
        setInput,
        setSlashQuery,
        setMessages,
        setStreamError,
        setHeaderTitle,
        setResponseMode,
        beginStream,
        endStream,
    });

    const chatRequestBody = useCallback((history: ChatTurn[], extra: Record<string, unknown> = {}): Record<string, unknown> => ({
        messages: history,
        taskContext,
        model: selectedModel,
        maxToolTurns,
        ...(responseMode === 'caveman' && { cavemanMode: true }),
        ...(mode === 'agent' && responseMode === 'mece' && { meceMode: true }),
        ...extra,
    }), [taskContext, selectedModel, maxToolTurns, responseMode, mode]);

    const newReply = useCallback((question: string, contexts: string[] = []): ChatMessage => ({
        id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        role: 'assistant',
        content: '',
        streaming: true,
        timestamp: Date.now(),
        evaluationQuestion: question || 'Evaluate the attached information.',
        evaluationContexts: contexts,
        evaluationModel: selectedModel,
    }), [selectedModel]);

    const runChatRequest = useCallback(async (
        body: Record<string, unknown>,
        reply: ChatMessage,
        origin: RequestOrigin,
        prepared?: { response: Response; controller: AbortController },
    ): Promise<{ ok: boolean; status?: number }> => {
        beginStream();
        if (!prepared) abortRef.current?.abort();
        const controller = prepared?.controller ?? new AbortController();
        abortRef.current = controller;

        const stream = createReplyStream({
            reply,
            origin,
            body,
            setMessages,
            newReply,
            toolStartTimes: toolStartTimesRef.current,
            onTaskMutated,
        });

        try {
            const resp = prepared?.response ?? await postChat(mode, body, tenantHeaders(), controller.signal);

            if (resp.status === 202) {
                stream.close();
                setStreamError('This chat is already working in another window, so your message went to it.');
                return { ok: true };
            }
            if (!resp.ok) {
                if (resp.status === 401) throw new Error('Session expired — please refresh and log in again.');
                const message = await errorMessageFrom(resp);
                stream.close();
                setStreamError(message);
                return { ok: false, status: resp.status };
            }

            const reader = resp.body?.getReader();
            if (!reader) throw new Error('No response stream');
            await consumeAssistantStream(reader, stream.handle);

            stream.close();
            if (stream.producedText()) persistConversation();
            return { ok: true };
        } catch (err: unknown) {
            stream.close();
            if (err instanceof DOMException && err.name === 'AbortError') return { ok: true };
            setStreamError(err instanceof Error ? err.message : 'Something went wrong.');
            return { ok: false };
        } finally {
            endStream();
        }
    }, [mode, newReply, onTaskMutated, persistConversation]);

    const steerAgent = useCallback(async (content: string) => {
        const now = Date.now();
        const id = `u-${now}`;
        setMessages((prev) => [...prev, { id, role: 'user', content, timestamp: now, steer: 'sending' }]);
        const body = chatRequestBody([...conversationFor(messages), { role: 'user', content }]);
        const controller = new AbortController();
        try {
            const resp = await postChat('agent', body, tenantHeaders(), controller.signal);
            if (resp.status === 202) {
                setMessages((prev) => prev.map((m) => (m.id === id && m.steer === 'sending' ? { ...m, steer: 'queued' } : m)));
                return;
            }
            if (resp.ok && resp.headers.get('content-type')?.includes('text/event-stream')) {
                const reply = newReply(content);
                setMessages((prev) => [...prev.map((m) => (m.id === id ? { ...m, steer: undefined } : m)), reply]);
                await runChatRequest(body, reply, { text: content, userMessageId: id }, { response: resp, controller });
                return;
            }
            throw new Error(await errorMessageFrom(resp));
        } catch (err: unknown) {
            setMessages((prev) => prev.filter((m) => m.id !== id));
            setInput(prependToInput(content));
            setStreamError(err instanceof Error ? err.message : 'The message could not be sent.');
        }
    }, [chatRequestBody, messages, newReply, runChatRequest, setInput]);

    const { answerApproval, answerTakeover } = useAssistantApprovals({
        messages,
        isStreaming,
        setMessages,
        setStreamError,
        setInput,
        newReply,
        chatRequestBody,
        runChatRequest,
    });

    const sendMessage = useCallback(async (textOverride?: string) => {
        const text = (textOverride ?? input).trim();
        if (!text && attachments.length === 0) return;
        const steering = isStreaming;
        if (steering && mode !== 'agent') return;
        if (!textOverride) setInput('');
        setStreamError(null);
        setSlashQuery(null);

        if (await runTextCommand(text, steering)) return;

        const fullContent = withAttachments(text, attachments);
        setAttachments([]);

        if (steering) {
            await steerAgent(fullContent);
            return;
        }

        const now = Date.now();
        const userMsg: ChatMessage = { id: `u-${now}`, role: 'user', content: fullContent, timestamp: now };
        const reply = newReply(text, inlineAttachmentContexts(attachments));
        const thread = [...settleOpenCards(messages), userMsg];
        setMessages((prev) => [...settleOpenCards(prev), userMsg, reply]);
        await runChatRequest(chatRequestBody(conversationFor(thread)), reply, { text: fullContent, userMessageId: userMsg.id });
    }, [input, attachments, isStreaming, mode, messages, steerAgent, runTextCommand, newReply, runChatRequest, chatRequestBody, setAttachments, setInput, setSlashQuery]);

    const handleEvaluateResponse = useCallback(async (message: ChatMessage) => {
        if (message.evaluationLoading || !message.content.trim()) return;
        const messageIndex = messages.findIndex((candidate) => candidate.id === message.id);
        const fallbackQuestion = messageIndex > 0
            ? [...messages.slice(0, messageIndex)].reverse().find((candidate) => candidate.role === 'user')?.content
            : undefined;
        setMessages(patchMessage(message.id, { evaluationLoading: true, evaluationError: undefined }));
        try {
            const evaluation = await requestResponseScore({
                question: message.evaluationQuestion ?? fallbackQuestion ?? 'Evaluate this response.',
                answer: message.content,
                contexts: message.evaluationContexts ?? [],
                model: message.evaluationModel ?? selectedModel,
                taskId: taskContext?.taskId,
            }, tenantHeaders());
            setMessages(patchMessage(message.id, { evaluation, evaluationLoading: false, evaluationError: undefined }));
        } catch (error) {
            setMessages(patchMessage(message.id, {
                evaluation: undefined,
                evaluationLoading: false,
                evaluationError: error instanceof Error ? error.message : 'Evaluation failed.',
            }));
        }
    }, [messages, selectedModel, taskContext?.taskId]);

    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
        if (mentionQuery !== null) return;
        if (slashQuery !== null) return;
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            sendMessage();
        }
    };

    const handleApply = useCallback(async (rawJson: string) => {
        setIsApplyingDraft(true);
        try {
            await onApplyDraft?.(rawJson);
            onClose();
        } catch (err: unknown) {
            setStreamError(err instanceof Error ? err.message : 'Failed to apply workflow draft.');
        } finally {
            setIsApplyingDraft(false);
        }
    }, [onApplyDraft, onClose]);

    applyProposalRef.current = (proposal: SkillProposal) => {
        void sendMessage(
            `Apply the following change to skill \`${proposal.skillName}\`:\n\n` +
            `${proposal.change}\n\n` +
            `Rationale: ${proposal.rationale}`,
        );
    };

    const pendingQueryRef = useRef<string | undefined>(undefined);
    useEffect(() => {
        if (!pendingQuery || pendingQuery === pendingQueryRef.current) return;
        if (!isOpen || !sessionReady || isStreaming) return;
        pendingQueryRef.current = pendingQuery;
        onPendingQuerySent?.();
        sendMessage(pendingQuery);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pendingQuery, isOpen, sessionReady, isStreaming]);

    const canSend = Boolean(input.trim() || attachments.length > 0) && (!isStreaming || mode === 'agent');

    const handleClearConversation = () => {
        setMessages([]);
        setStreamError(null);
        setHeaderTitle(taskContext?.title);
        clearStoredConversation(taskContext?.taskId ?? null, mode, tenantHeaders());
    };

    const handleAbort = () => abortRef.current?.abort();

    return {
        messages,
        chatMessages,
        activityMessages,
        input,
        setInput,
        isStreaming,
        streamError,
        headerTitle,
        providers,
        selectedProvider,
        selectedModel,
        maxToolTurns,
        setMaxToolTurns,
        attachments,
        setAttachments,
        isDragOver,
        isApplyingDraft,
        slashQuery,
        setSlashQuery,
        responseMode,
        setResponseMode,
        orgUsers,
        mentionQuery,
        setMentionQuery,
        tokenCount,
        draftJson,
        canSend,
        user,
        fileInputRef,
        bottomRef,
        activityBottomRef,
        inputRef,
        handleInputChange,
        handleSlashSelect,
        handleMentionSelect,
        handleModelSelect,
        handleFileInput,
        handleDragOver,
        handleDragLeave,
        handleDrop,
        handleApplyProposal,
        handleEvaluateResponse,
        handleKeyDown,
        handleApply,
        sendMessage,
        answerApproval,
        answerTakeover,
        handleClearConversation,
        handleAbort,
    };
}
