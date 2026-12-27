import { useCallback, useEffect, useRef } from 'react';
import type { ApprovalRequest, ChatMessage, TaskContext } from './assistant-types';
import { API_ORIGIN, conversationFor } from './assistant-constants';

export function useAssistantSession({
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
}: {
    isOpen: boolean;
    mode: 'workflow' | 'agent';
    taskContext?: TaskContext;
    conversationKey?: number;
    tenantHeaders: () => Record<string, string>;
    messages: ChatMessage[];
    setMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
    setAttachments: React.Dispatch<React.SetStateAction<any[]>>;
    setHeaderTitle: React.Dispatch<React.SetStateAction<string | undefined>>;
    setStreamError: React.Dispatch<React.SetStateAction<string | null>>;
    sessionReady: boolean;
    setSessionReady: React.Dispatch<React.SetStateAction<boolean>>;
}) {
    // Reset when taskContext.taskId changes
    const taskIdRef = useRef<string | undefined>(taskContext?.taskId);
    useEffect(() => {
        if (taskIdRef.current !== taskContext?.taskId) {
            taskIdRef.current = taskContext?.taskId;
            setSessionReady(false);
            setMessages([]);
            setAttachments([]);
            setHeaderTitle(taskContext?.title);
        }
    }, [taskContext?.taskId, taskContext?.title, setAttachments, setHeaderTitle, setMessages, setSessionReady]);

    // Reset when conversationKey changes
    const convKeyRef = useRef<number | undefined>(conversationKey);
    useEffect(() => {
        if (convKeyRef.current === undefined) { convKeyRef.current = conversationKey; return; }
        if (conversationKey !== convKeyRef.current) {
            convKeyRef.current = conversationKey;
            setMessages([]);
            setSessionReady(false);
            setStreamError(null);
            if (mode === 'workflow') {
                fetch(`${API_ORIGIN}/api/workflow-design/conversation`, {
                    method: 'PUT',
                    headers: { ...tenantHeaders(), 'Content-Type': 'application/json' },
                    body: JSON.stringify({ taskId: taskContext?.taskId ?? null, messages: [] }),
                }).catch(() => {});
            }
        }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [conversationKey]);

    // Load persisted conversation
    useEffect(() => {
        if (!isOpen || sessionReady) return;
        const params = new URLSearchParams({ mode });
        if (taskContext?.taskId) params.set('taskId', taskContext.taskId);
        const controller = new AbortController();
        let cancelled = false;
        fetch(`${API_ORIGIN}/api/workflow-design/conversation?${params.toString()}`, {
            headers: tenantHeaders(),
            signal: controller.signal,
        })
            .then((r) => (r.ok ? r.json() : { messages: [] }))
            .then((data: { messages?: Array<{ role: string; content: string }>; pendingApproval?: (ApprovalRequest & { requestedAt?: string }) | null }) => {
                if (cancelled) return;
                const now = Date.now();
                const persisted = Array.isArray(data.messages) ? data.messages : [];
                const restored: ChatMessage[] = persisted.map((m, i) => ({
                    id: `persisted-${i}`,
                    role: m.role as 'user' | 'assistant',
                    content: m.content,
                    timestamp: now - (persisted.length - i) * 60_000,
                }));
                const waiting = data.pendingApproval;
                if (waiting?.toolCallId) {
                    restored.push({
                        id: `approval-${waiting.toolCallId}`,
                        role: 'assistant',
                        content: '',
                        timestamp: Date.parse(waiting.requestedAt ?? '') || now,
                        approval: {
                            toolCallId: waiting.toolCallId,
                            capabilityName: waiting.capabilityName,
                            input: waiting.input ?? {},
                            message: waiting.message ?? '',
                            state: 'waiting',
                        },
                    });
                }
                if (restored.length > 0) setMessages(restored);
            })
            .catch((error: unknown) => {
                if (!cancelled && !(error instanceof DOMException && error.name === 'AbortError')) {
                    setMessages([]);
                }
            })
            .finally(() => {
                if (!cancelled) setSessionReady(true);
            });
        return () => {
            cancelled = true;
            controller.abort();
        };
    }, [isOpen, mode, sessionReady, taskContext?.taskId, tenantHeaders, setMessages, setSessionReady]);

    // Opening message when empty
    const taskTitle = taskContext?.title;
    const taskSteps = taskContext?.steps;
    useEffect(() => {
        if (!isOpen || !sessionReady || messages.length > 0) return;
        let content: string;
        if (mode === 'agent') {
            content = taskTitle
                ? `LENS Agent · **"${taskTitle}"**\n\nI can inspect context, select capabilities, execute governed actions, and close the loop with evidence for this task.`
                : `**LENS Agent**\n\nI can inspect delegated work, agent sessions, skills, shared files, and governed task actions from this command centre.\n\n**Try asking**\n· "What tasks are currently delegated to AI agents?"\n· "Show failed or stale sessions and recommend action"\n· "Inspect the last run output"\n· "Retry the failed session"`;
        } else {
            const existingSteps = taskSteps ?? [];
            if (taskTitle && existingSteps.length > 0) {
                const stepList = existingSteps
                    .map((s, i) => `  ${i + 1}. ${s.title} (${s.actorType} · ${s.stepMode}${s.locked ? ' · completed' : ''})`)
                    .join('\n');
                content = `Workflow Assistant · **"${taskTitle}"**\n\nI can see ${existingSteps.length} step${existingSteps.length > 1 ? 's' : ''} already defined:\n\n${stepList}\n\nTell me what you'd like to refine, add, or rethink — or describe the full workflow and I'll rebuild from there.`;
            } else if (taskTitle) {
                content = `Workflow Assistant · **"${taskTitle}"**\n\nDescribe the workflow — who does what, in what order, with what approvals. I'll design the steps.`;
            } else {
                content = `Workflow Assistant\n\nDescribe the workflow you want to design — roles, steps, data flows, decision points.`;
            }
        }
        setMessages([{ id: 'opening', role: 'assistant', content, timestamp: Date.now() }]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen, sessionReady, taskTitle, messages.length, mode]);

    const persistConversation = useCallback(() => {
        setMessages((prev) => {
            fetch(`${API_ORIGIN}/api/workflow-design/conversation`, {
                method: 'PUT',
                headers: { ...tenantHeaders(), 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    taskId: taskContext?.taskId ?? null,
                    mode,
                    messages: conversationFor(prev.filter((m) => !m.streaming)),
                }),
            }).catch(() => {});
            return prev;
        });
    }, [mode, taskContext?.taskId, tenantHeaders, setMessages]);

    return {
        persistConversation,
    };
}
