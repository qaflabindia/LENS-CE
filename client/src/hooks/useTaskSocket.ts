import { useEffect, useRef } from 'react';
import { socketService } from '../lib/socket';
import { useAuthStore } from '../store/authStore';

/**
 * Backend events that trigger a full data refetch.
 *
 * TASK_CREATED and TASK_SUPPRESSED are intentionally excluded here —
 * the server broadcasts their full payload, so consumers that pass
 * onTaskCreated / onTaskSuppressed can update local state directly
 * without making an HTTP call (zero thundering-herd risk).
 * Consumers that don't pass those callbacks receive the events via
 * onRefresh as a safe fallback.
 *
 *  TASK_UPDATED               — status change (claim, submit, approve, reject…)
 *  TASK_SEQUENCE_CONFIGURED   — workflow steps saved / replaced by agent
 *  TASK_STEP_COMPLETED        — a workflow step finished
 *  TASK_AGENT_DELEGATED       — new delegation lane created
 *  TASK_AGENT_DELEGATION_DISPATCHED — delegation dispatched to an agent
 *  TASK_RUN_UPDATED           — task-run state machine transition
 *  AGENT_SESSION              — agent session started / completed / failed
 *
 * AGENT_RUN is handled separately by onAgentRun so per-turn activity can update
 * the live timeline without forcing an index refetch.
 */
const REFETCH_EVENTS = [
    'TASK_UPDATED',
    'TASK_SEQUENCE_CONFIGURED',
    'TASK_STEP_COMPLETED',
    'TASK_AGENT_DELEGATED',
    'TASK_AGENT_DELEGATION_DISPATCHED',
    'TASK_AGENT_DELEGATION_BLOCKED',
    'TASK_AGENT_DELEGATION_FAILED',
    'TASK_FEEDBACK_ADDED',
    'TASK_RUN_UPDATED',
    'AGENT_SESSION',
    'HUMAN_CHECKPOINT_REQUIRED',
] as const;

export interface UseTaskSocketOptions {
    /** Only forward AGENT_RUN events for this taskId. Other mutation events are always forwarded. */
    taskId?: string | null;
    /** Set to false to disable the socket subscription entirely. */
    enabled?: boolean;
    /**
     * Called with the full task payload when a new task is created org-wide.
     * When provided, TASK_CREATED is handled in-place and does NOT trigger onRefresh —
     * eliminating the HTTP refetch for every connected user.
     * When omitted, TASK_CREATED falls back to onRefresh.
     */
    onTaskCreated?: (task: any) => void;
    /**
     * Called with { taskId } when a task is suppressed org-wide.
     * When provided, TASK_SUPPRESSED is handled in-place and does NOT trigger onRefresh.
     * When omitted, TASK_SUPPRESSED falls back to onRefresh.
     */
    onTaskSuppressed?: (payload: { taskId: string }) => void;
}

/**
 * Subscribes to backend task-mutation and agent socket events.
 *
 * Calls onRefresh for events that require a full data reload.
 * Calls onTaskCreated / onTaskSuppressed for events whose full payload
 * is pushed by the server, allowing consumers to mutate local state
 * without an HTTP round-trip (critical for org-wide broadcasts).
 *
 * Safe to call from multiple components — SocketService deduplicates connections.
 */
export function useTaskSocket(
    onRefresh: (eventName?: string) => void,
    options: UseTaskSocketOptions = {},
    onAgentRun?: (payload: any) => void,
) {
    const { user, token, activeOrgId } = useAuthStore();
    const userId = user?.id;
    const orgId = activeOrgId || user?.orgId || null;
    const { taskId, enabled = true, onTaskCreated, onTaskSuppressed } = options;

    const onRefreshRef = useRef(onRefresh);
    const onAgentRunRef = useRef(onAgentRun);
    const onTaskCreatedRef = useRef(onTaskCreated);
    const onTaskSuppressedRef = useRef(onTaskSuppressed);

    useEffect(() => {
        onRefreshRef.current = onRefresh;
        onAgentRunRef.current = onAgentRun;
        onTaskCreatedRef.current = onTaskCreated;
        onTaskSuppressedRef.current = onTaskSuppressed;
    });

    useEffect(() => {
        if (!enabled || !userId || !orgId) return;

        socketService.connect(userId, orgId, token ?? null);

        const mutationHandlers = REFETCH_EVENTS.map((event) => ({
            event,
            handler: () => onRefreshRef.current(event),
        }));

        const handleTaskCreated = (task: any) => {
            if (onTaskCreatedRef.current) {
                // Push-handled: insert into local state, no HTTP call.
                onTaskCreatedRef.current(task);
            } else {
                // Fallback for callers that don't opt in to push handling.
                onRefreshRef.current('TASK_CREATED');
            }
        };

        const handleTaskSuppressed = (payload: { taskId: string }) => {
            if (onTaskSuppressedRef.current) {
                onTaskSuppressedRef.current(payload);
            } else {
                onRefreshRef.current('TASK_SUPPRESSED');
            }
        };

        const handleAgentRun = (payload: any) => {
            if (taskId && payload.taskId !== taskId) return;
            if (onAgentRunRef.current) {
                onAgentRunRef.current(payload);
            } else {
                onRefreshRef.current('AGENT_RUN');
            }
        };

        for (const { event, handler } of mutationHandlers) {
            socketService.on(event, handler);
        }
        socketService.on('TASK_CREATED', handleTaskCreated);
        socketService.on('TASK_SUPPRESSED', handleTaskSuppressed);
        socketService.on('AGENT_RUN', handleAgentRun);

        return () => {
            for (const { event, handler } of mutationHandlers) {
                socketService.off(event, handler);
            }
            socketService.off('TASK_CREATED', handleTaskCreated);
            socketService.off('TASK_SUPPRESSED', handleTaskSuppressed);
            socketService.off('AGENT_RUN', handleAgentRun);
        };
    }, [userId, orgId, token, taskId, enabled]);
}
