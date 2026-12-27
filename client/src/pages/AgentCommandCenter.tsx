import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCcw, ShieldAlert, ShieldCheck, RotateCcw, Radio, MessageSquare, Pause, Play, Square, Lock } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import Layout from '../components/layout/Layout';
import api from '../lib/api';
import DataTable, { type Column } from '../components/ui/DataTable';
import AgentRunConsole from '../components/AgentRunConsole';
import { shouldClearCommandCenterSelection } from './agentCommandCenter.utils';
import { WorkflowAssistantPopout } from '../components/WorkflowAssistantPopout';
import { cn } from '../lib/utils';
import { useAuthStore } from '../store/authStore';
import { useTaskSocket } from '../hooks/useTaskSocket';

const diagnosticHeaders = (trigger: string) => ({
    headers: { 'X-LENS-Client-Trigger': `command-center:${trigger}` },
});

interface AgentSessionRow {
    id: string;
    taskId: string;
    taskRunId?: string | null;
    stepExecutionId?: string | null;
    sessionKey: string;
    agentRole: string;
    status: string;
    blockedCategory?: string | null;
    startedAt: string;
    endedAt: string | null;
    task: {
        id: string;
        title: string;
        status: string;
        priority?: string;
        type?: string;
    };
    schedulerContext?: {
        queueState?: string | null;
        priority?: string | null;
        scheduledDate?: string | null;
        dueDate?: string | null;
        standardTimeMinutes?: number | null;
        pickedUpAt?: string | null;
        scheduleId?: string | null;
        scheduleName?: string | null;
        scheduleType?: string | null;
        scheduleFrequency?: string | null;
    } | null;
    isActive?: boolean;
    activeMetadata?: any;
}

interface AgentRunEvent {
    id: string;
    taskId: string;
    orgId: string;
    agentSessionId: string;
    agentRole: string;
    sessionKey: string;
    eventType: string;
    payload: any;
    timestamp: string;
}

interface TaskDelegation {
    id: string;
    targetAgentRole: 'DOER' | 'REVIEWER';
    stepExecutionId?: string | null;
    candidateKind: 'AI_AGENT' | 'CUSTOM_COMPATIBLE' | 'EXTERNAL';
    candidateLabel?: string | null;
    status: string;
    effectiveStatus?: string;
    isTerminal?: boolean;
    agentProviderConfigId?: string | null;
    linkedAgentSession?: AgentSessionRow | null;
    stepExecutionState?: any;
    taskRunState?: any;
    outputSummary?: string | null;
    metadata?: {
        agentWorkspace?: string;
        providerWorkspace?: string;
        dispatch?: {
            agentId?: string | number;
            runId?: string | number;
            status?: string;
            agentSessionId?: string;
            sessionKey?: string;
            runtimeSessionId?: string;
            promptDispatch?: {
                runId?: string | null;
                status?: string | null;
                dispatchedAt?: string;
            };
        };
    } | null;
}

interface DelegationExecutionState {
    delegationId: string;
    candidateKind: string;
    status?: string;
    effectiveStatus?: string;
    isTerminal?: boolean;
    dispatch: {
        agentId?: string | number;
        runId?: string | number;
        status?: string;
        agentSessionId?: string;
        sessionKey?: string;
        runtimeSessionId?: string;
        promptDispatch?: {
            runId?: string | null;
            status?: string | null;
            dispatchedAt?: string;
        };
    } | null;
    agentSession?: AgentSessionRow | null;
    stepExecution?: any;
    taskRun?: any;
    outputSummary?: string | null;
    latestEvent?: any;
    runs: Array<{
        id?: string | number;
        status?: string;
        [key: string]: any;
    }>;
}

interface ParkedLane extends TaskDelegation {
    state: string;
    binding: string;
    runRef: string | number;
}

interface DelegatedTaskRow {
    id: string;
    title: string;
    status: string;
    priority: string;
    type: string;
    queueState?: string | null;
    scheduledDate?: string | null;
    laneCount: number;
    aiAgentCount: number;
    activeLaneCount: number;
}

const formatTimestamp = (value?: string | number | null) => {
    if (!value) return 'Unknown';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
};

const ACTIVE_LANE_STATES = new Set(['PENDING', 'READY', 'ACTIVE', 'RUNNING', 'QUEUED', 'WAITING_FOR_TOOL', 'BLOCKED']);

const laneSessionId = (delegation?: TaskDelegation | null, execution?: DelegationExecutionState | null) => {
    return execution?.agentSession?.id
        || delegation?.linkedAgentSession?.id
        || execution?.dispatch?.agentSessionId
        || delegation?.metadata?.dispatch?.agentSessionId
        || null;
};

const isActiveLaneState = (state?: string | null) => Boolean(state && ACTIVE_LANE_STATES.has(String(state).toUpperCase()));

const AgentCommandCenter: React.FC = () => {
    const user = useAuthStore((state) => state.user);
    const [searchParams, setSearchParams] = useSearchParams();
    const [sessions, setSessions] = useState<AgentSessionRow[]>([]);
    const [delegatedTasks, setDelegatedTasks] = useState<DelegatedTaskRow[]>([]);
    const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
    const [selectedSession, setSelectedSession] = useState<any | null>(null);
    const [agentEvents, setAgentEvents] = useState<AgentRunEvent[]>([]);
    const [delegations, setDelegations] = useState<TaskDelegation[]>([]);
    const [delegationExecution, setDelegationExecution] = useState<Record<string, DelegationExecutionState>>({});
    const [isLoading, setIsLoading] = useState(true);
    const [isDelegatedTaskLoading, setIsDelegatedTaskLoading] = useState(true);
    const [streamEnabled, setStreamEnabled] = useState(true);
    const [statusFilter, setStatusFilter] = useState<'ALL' | 'RUNNING' | 'FAILED' | 'COMPLETED'>('ALL');
    const [parkedRoleFilter, setParkedRoleFilter] = useState<'ALL' | 'DOER' | 'REVIEWER'>('ALL');
    const [parkedCandidateFilter, setParkedCandidateFilter] = useState<'ALL' | 'AI_AGENT'>('ALL');
    const [parkedStateFilter, setParkedStateFilter] = useState<'ALL' | 'RUNNING' | 'FAILED' | 'PENDING'>('ALL');
    const [summaryBusyDelegationId, setSummaryBusyDelegationId] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    const [agentChatOpen, setAgentChatOpen] = useState(false);
    const [directTask, setDirectTask] = useState<DelegatedTaskRow | null>(null);
    const chatAutoOpenedRef = useRef(false);
    const hasHadSelectionRef = useRef(false);
    const scheduledIndexRefreshRef = useRef<number | null>(null);
    const pendingIndexRefreshTriggerRef = useRef('index-refresh');
    const scheduledSessionDetailRefreshRef = useRef<number | null>(null);
    const pendingSessionDetailRefreshRef = useRef<{ sessionId: string; trigger: string } | null>(null);

    // The active (non-terminal) delegation for the selected task
    const activeDelegation = delegations.find((d) => !d.isTerminal) ?? null;
    const stepOwnerUserId = (activeDelegation as any)?.stepExecutionState?.selectedUserId ?? null;
    const canOperateLifecycle = user?.role === 'ADMIN' || (user?.id != null && user.id === stepOwnerUserId);
    const requestedTaskId = searchParams.get('taskId');
    const requestedDelegationId = searchParams.get('delegationId');
    const requestedSequenceStepId = searchParams.get('sequenceStepId');
    const requestedStepExecutionId = searchParams.get('stepExecutionId');
    const requestedLane = searchParams.get('lane');
    const requestedCandidate = searchParams.get('candidate');
    const fetchCommandCenterIndex = useCallback(async (silent = false, trigger = 'command-center-index') => {
        if (!silent) setIsLoading(true);
        if (!silent) setIsDelegatedTaskLoading(true);
        try {
            const response = await api.get('/agents/command-center', diagnosticHeaders(trigger));
            const data = response.data.data || {};
            setSessions(Array.isArray(data.sessions) ? data.sessions : []);
            setDelegatedTasks(Array.isArray(data.delegatedTasks) ? data.delegatedTasks : []);
            setError(null);
        } catch (err: any) {
            setSessions([]);
            setDelegatedTasks([]);
            setError(err.response?.data?.message || 'Failed to fetch command center index');
        } finally {
            if (!silent) setIsLoading(false);
            if (!silent) setIsDelegatedTaskLoading(false);
        }
    }, []);

    const refreshCommandCenterIndex = useCallback(async (silent = true, trigger = 'index-refresh') => {
        await fetchCommandCenterIndex(silent, trigger);
    }, [fetchCommandCenterIndex]);

    const scheduleCommandCenterRefresh = useCallback((trigger = 'index-refresh', delayMs = 1200) => {
        pendingIndexRefreshTriggerRef.current = trigger;
        if (scheduledIndexRefreshRef.current !== null) {
            window.clearTimeout(scheduledIndexRefreshRef.current);
        }
        scheduledIndexRefreshRef.current = window.setTimeout(() => {
            scheduledIndexRefreshRef.current = null;
            refreshCommandCenterIndex(true, pendingIndexRefreshTriggerRef.current);
        }, delayMs);
    }, [refreshCommandCenterIndex]);

    const fetchSessionDetail = useCallback(async (sessionId: string, trigger = 'session-detail') => {
        try {
            const response = await api.get(`/agents/sessions/${sessionId}`, diagnosticHeaders(trigger));
            const session = response.data.data;
            setSelectedSession(session);
            setAgentEvents(session.events || []);
            setError(null);
        } catch (err: any) {
            setSelectedSession(null);
            setAgentEvents([]);
            setError(err.response?.data?.message || 'Failed to fetch agent session detail');
        }
    }, []);

    const scheduleSessionDetailRefresh = useCallback((sessionId: string, trigger = 'session-detail', delayMs = 1000) => {
        pendingSessionDetailRefreshRef.current = { sessionId, trigger };
        if (scheduledSessionDetailRefreshRef.current !== null) {
            window.clearTimeout(scheduledSessionDetailRefreshRef.current);
        }
        scheduledSessionDetailRefreshRef.current = window.setTimeout(() => {
            const pending = pendingSessionDetailRefreshRef.current;
            scheduledSessionDetailRefreshRef.current = null;
            pendingSessionDetailRefreshRef.current = null;
            if (pending) {
                fetchSessionDetail(pending.sessionId, pending.trigger);
            }
        }, delayMs);
    }, [fetchSessionDetail]);

    const loadDelegationExecution = useCallback(async (taskId: string, delegationId: string, trigger = 'delegation-state') => {
        try {
            const response = await api.get(`/tasks/${taskId}/agent-delegations/${delegationId}/state`, diagnosticHeaders(trigger));
            setDelegationExecution((current) => ({
                ...current,
                [delegationId]: response.data.data,
            }));
        } catch {
            console.error('Failed to fetch command-center delegation execution state');
        }
    }, []);

    const fetchDelegations = useCallback(async (taskId: string, trigger = 'selected-task-delegations') => {
        try {
            const response = await api.get(`/tasks/${taskId}/agent-delegations`, diagnosticHeaders(trigger));
            const items = (response.data.data || []).filter((item: TaskDelegation) => item.status !== 'REVOKED');
            setDelegations(items);
            const aiAgentDelegations = items.filter((item: TaskDelegation) => item.candidateKind === 'AI_AGENT');
            await Promise.all(aiAgentDelegations.map((item: TaskDelegation) => loadDelegationExecution(taskId, item.id, `${trigger}:state`)));
        } catch (err: any) {
            setDelegations([]);
            setDelegationExecution({});
            setError(err.response?.data?.message || 'Failed to fetch task delegations');
        }
    }, [loadDelegationExecution]);

    const selectedSessionId = useMemo(() => {
        if (requestedDelegationId) {
            const delegation = delegations.find((item) => item.id === requestedDelegationId) || null;
            const execution = delegationExecution[requestedDelegationId] || null;
            const linkedSessionId = laneSessionId(delegation, execution);
            // Return linked session if found; if delegation is selected but session
            // hasn't been resolved yet, return null rather than picking the wrong one.
            return linkedSessionId;
        }

        if (requestedStepExecutionId) {
            const stepSession = sessions.find((session) => (
                session.taskId === selectedTaskId
                && session.stepExecutionId === requestedStepExecutionId
            ));
            if (stepSession) {
                return stepSession.id;
            }
        }

        // No specific delegation — pick the most-recently-started session for this task.
        const taskSessions = sessions
            .filter((session) => session.taskId === selectedTaskId)
            .sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime());
        return taskSessions[0]?.id || null;
    }, [sessions, selectedTaskId, requestedDelegationId, requestedStepExecutionId, delegations, delegationExecution]);

    useEffect(() => {
        refreshCommandCenterIndex(false, 'bootstrap');
    }, [refreshCommandCenterIndex]);

    useEffect(() => () => {
        if (scheduledIndexRefreshRef.current !== null) {
            window.clearTimeout(scheduledIndexRefreshRef.current);
        }
        if (scheduledSessionDetailRefreshRef.current !== null) {
            window.clearTimeout(scheduledSessionDetailRefreshRef.current);
        }
    }, []);

    useEffect(() => {
        if (selectedTaskId) {
            if (selectedSessionId) {
                fetchSessionDetail(selectedSessionId, 'selection:session-detail');
            } else {
                setSelectedSession(null);
                setAgentEvents([]);
            }
            fetchDelegations(selectedTaskId, 'selection:task-delegations');
        }
    }, [selectedTaskId, selectedSessionId, fetchSessionDetail, fetchDelegations]);

    useEffect(() => {
        // Honor an explicit deep-link taskId (?taskId=xxx)
        if (requestedTaskId && selectedTaskId !== requestedTaskId) {
            const existsInSessions = sessions.some((session) => session.task.id === requestedTaskId);
            const existsInDelegated = delegatedTasks.some((task) => task.id === requestedTaskId);
            if (existsInSessions || existsInDelegated) {
                setSelectedTaskId(requestedTaskId);
            } else if (!isLoading) {
                // Sessions have loaded and the task isn't there; don't block on the slow
                // N+1 delegation queries — fetch the task directly now.
                api.get(`/tasks/${requestedTaskId}`)
                    .then((res) => {
                        const t = res.data.data;
                        setDirectTask({
                            id: t.id,
                            title: t.title,
                            status: t.status,
                            priority: t.priority || 'MEDIUM',
                            type: t.type || 'ADHOC',
                            queueState: t.queueState || null,
                            scheduledDate: t.scheduledDate || null,
                            laneCount: 0,
                            aiAgentCount: 0,
                            activeLaneCount: 0,
                        });
                        setSelectedTaskId(t.id);
                    })
                    .catch(() => { /* task not accessible — leave unselected */ });
            }
            return;
        }

        // If the currently selected task disappears from data (completed / purged), clear selection
        const stillInSessions = selectedTaskId
            ? sessions.some((session) => session.task.id === selectedTaskId)
            : false;
        const stillInDelegated = selectedTaskId
            ? delegatedTasks.some((task) => task.id === selectedTaskId)
            : false;
        const stillDirect = Boolean(selectedTaskId && directTask?.id === selectedTaskId);
        if (shouldClearCommandCenterSelection({
            selectedTaskId,
            requestedTaskId,
            existsInSessions: stillInSessions,
            existsInDelegatedTasks: stillInDelegated,
            existsAsDirectTask: stillDirect,
        })) {
            setSelectedTaskId(null);
        }
    }, [requestedTaskId, selectedTaskId, sessions, delegatedTasks, isLoading, isDelegatedTaskLoading, directTask?.id]);

    // Auto-open chat when arriving via deep-link (e.g. supervised "Open in Agent Chat" button)
    useEffect(() => {
        if (requestedTaskId && selectedTaskId === requestedTaskId && !chatAutoOpenedRef.current) {
            chatAutoOpenedRef.current = true;
            setAgentChatOpen(true);
        }
    }, [requestedTaskId, selectedTaskId]);

    useEffect(() => {
        // Keep URL in sync — write taskId when selected, remove only after a prior selection is cleared.
        // Never delete taskId on initial mount (selectedTaskId=null) — that would wipe the deep-link
        // before the data finishes loading and the fetch-by-id branch gets a chance to run.
        if (selectedTaskId) {
            hasHadSelectionRef.current = true;
        }
        setSearchParams((current) => {
            const next = new URLSearchParams(current);
            if (selectedTaskId) {
                next.set('taskId', selectedTaskId);
            } else if (hasHadSelectionRef.current) {
                next.delete('taskId');
            }
            return next;
        }, { replace: true });
    }, [selectedTaskId, setSearchParams]);

    const focusedDelegation = useMemo(() => {
        if (!requestedDelegationId) {
            return null;
        }
        return delegations.find((delegation) => delegation.id === requestedDelegationId) || null;
    }, [delegations, requestedDelegationId]);

    useEffect(() => {
        if (!selectedSessionId || streamEnabled) {
            return;
        }

        const interval = window.setInterval(() => {
            fetchSessionDetail(selectedSessionId, 'selected-session-poll');
        }, 15000);

        return () => window.clearInterval(interval);
    }, [selectedSessionId, streamEnabled, fetchSessionDetail]);

    const handleAgentRunEvent = useCallback((payload: any) => {
        if (payload.sessionKey && selectedSession?.sessionKey && payload.sessionKey !== selectedSession.sessionKey) {
            scheduleCommandCenterRefresh('agent-run:other-session');
            return;
        }

        const typeMap: Record<string, string> = {
            status: 'STATUS_CHANGE',
            text_delta: 'TEXT_DELTA',
            thinking_delta: 'THINKING',
            tool_requested: 'TOOL_REQUESTED',
            tool_completed: 'TOOL_COMPLETED',
            governance_allowed: 'GOVERNANCE_ALLOWED',
            tool_blocked: 'TOOL_BLOCKED',
            human_checkpoint_required: 'HUMAN_CHECKPOINT_REQUIRED',
            operator_message: 'NOTE',
            progress: 'PROGRESS',
            done: 'DONE',
            error: 'ERROR',
        };

        const eventType = typeMap[payload.type] || 'PROGRESS';

        const newEvent: AgentRunEvent = {
            id: `socket-${Date.now()}-${Math.random()}`,
            taskId: payload.taskId || selectedSession?.taskId || '',
            orgId: payload.orgId || selectedSession?.orgId || '',
            agentSessionId: selectedSession?.id || '',
            agentRole: payload.agentRole || selectedSession?.agentRole || '',
            sessionKey: payload.sessionKey || selectedSession?.sessionKey || '',
            eventType,
            payload: {
                ...payload,
                type: undefined,
                taskId: undefined,
                sessionKey: undefined,
                agentRole: undefined,
                at: undefined,
            },
            timestamp: payload.at || new Date().toISOString(),
        };

        setAgentEvents((prev) => [...prev, newEvent]);

        if (payload.type === 'status' && payload.status) {
            setSelectedSession((prev: any) => prev ? { ...prev, status: payload.status } : null);
        }

        if (['status', 'done', 'error', 'human_checkpoint_required'].includes(payload.type)) {
            scheduleCommandCenterRefresh(`agent-run:${payload.type}`);
            if (selectedSessionId) {
                scheduleSessionDetailRefresh(selectedSessionId, `agent-run:${payload.type}:session-detail`);
            }
        }
    }, [selectedSession, selectedSessionId, scheduleCommandCenterRefresh, scheduleSessionDetailRefresh]);

    // Real-time refresh: socket bursts are coalesced before touching HTTP.
    useTaskSocket(
        useCallback((eventName?: string) => {
            const trigger = `socket:${eventName || 'unknown'}`;
            scheduleCommandCenterRefresh(trigger);
            if (selectedSessionId) {
                scheduleSessionDetailRefresh(selectedSessionId, `${trigger}:session-detail`);
            }
        // selectedSessionId captured at subscription time; hook's ref pattern keeps it current.
        }, [selectedSessionId, scheduleCommandCenterRefresh, scheduleSessionDetailRefresh]),
        { taskId: selectedTaskId ?? undefined, enabled: streamEnabled },
        handleAgentRunEvent,
    );

    const handleTerminate = async () => {
        if (!selectedSession?.id) return;
        await api.post(`/agents/sessions/${selectedSession.id}/cancel`, {
            reason: 'Operator terminated session from Agent Command Center',
        });
        await refreshCommandCenterIndex(true, 'operator-terminate');
        await fetchSessionDetail(selectedSession.id, 'operator-terminate:session-detail');
    };

    const handleRetry = async () => {
        if (!selectedSession?.id) return;
        await api.post(`/agents/sessions/${selectedSession.id}/retry`);
        await refreshCommandCenterIndex(true, 'operator-retry');
        await fetchSessionDetail(selectedSession.id, 'operator-retry:session-detail');
    };

    const controlDelegation = async (action: 'pause' | 'resume' | 'stop') => {
        if (!selectedTaskId || !activeDelegation?.id) return;
        try {
            await api.post(`/tasks/${selectedTaskId}/agent-delegations/${activeDelegation.id}/control`, { action });
            await refreshCommandCenterIndex(true, `operator-control:${action}`);
            if (selectedTaskId) await fetchDelegations(selectedTaskId, `operator-control:${action}:task-delegations`);
        } catch (err: any) {
            setError(err.response?.data?.message || `Failed to ${action} agent`);
        }
    };

    const columns: Column<AgentSessionRow>[] = useMemo(() => [
        {
            header: 'Task',
            accessorKey: 'task.title',
            cell: (session) => (
                <div className="space-y-1">
                    <div className="font-bold text-slate-200">{session.task.title}</div>
                    <div className="text-[10px] uppercase tracking-[0.2em] text-slate-500 font-black">
                        {session.task.status}
                    </div>
                </div>
            ),
        },
        {
            header: 'Agent',
            accessorKey: 'agentRole',
            sortable: true,
            cell: (session) => <span className="text-xs font-black uppercase tracking-widest text-primary">{session.agentRole}</span>,
        },
        {
            header: 'State',
            accessorKey: 'status',
            sortable: true,
            cell: (session) => {
                const isCheckpoint = session.status === 'BLOCKED' && session.blockedCategory === 'HUMAN_CHECKPOINT';
                return (
                    <div className="flex flex-col gap-1">
                        <span className={cn(
                            'px-3 py-1 rounded-full text-[9px] font-black uppercase tracking-widest border w-fit',
                            session.status === 'RUNNING'
                                ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                                : session.status === 'FAILED' || session.status === 'STALE'
                                    ? 'bg-rose-500/10 text-rose-400 border-rose-500/20'
                                    : isCheckpoint
                                        ? 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                                        : 'bg-primary/10 text-primary border-primary/20'
                        )}>
                            {session.status}
                        </span>
                        {isCheckpoint && (
                            <span className="text-[8px] font-black uppercase tracking-widest text-amber-400">
                                Awaiting Approval
                            </span>
                        )}
                    </div>
                );
            },
        },
        {
            header: 'Started',
            accessorKey: 'startedAt',
            cell: (session) => (
                <span className="text-xs text-slate-400">
                    {formatTimestamp(session.startedAt)}
                </span>
            )
        },
        {
            header: 'Liveness',
            accessorKey: 'isActive',
            cell: (session) => (
                <span className={cn(
                    'text-[10px] font-black uppercase tracking-widest',
                    session.isActive ? 'text-emerald-400' : 'text-slate-500'
                )}>
                    {session.isActive ? 'Active' : 'Archived'}
                </span>
            )
        }
    ], []);


    const delegatedTaskColumns: Column<DelegatedTaskRow>[] = useMemo(() => [
        {
            header: 'Task',
            accessorKey: 'title',
            cell: (task) => (
                <div className="space-y-1">
                    <div className="font-bold text-slate-200">{task.title}</div>
                    <div className="text-[10px] uppercase tracking-[0.2em] text-slate-500 font-black">
                        {task.type} · {task.priority}
                    </div>
                </div>
            ),
        },
        {
            header: 'Queue State',
            accessorKey: 'queueState',
            cell: (task) => (
                <span className="text-xs font-black uppercase tracking-widest text-primary">
                    {task.queueState || task.status}
                </span>
            ),
        },
        {
            header: 'Session Mix',
            accessorKey: 'laneCount',
            sortable: true,
            cell: (task) => (
                <div className="space-y-1 text-xs">
                    <div className="font-bold text-slate-100">{task.laneCount} total sessions</div>
                    <div className="text-slate-400">AI Agent {task.aiAgentCount}</div>
                </div>
            ),
        },
        {
            header: 'Active',
            accessorKey: 'activeLaneCount',
            sortable: true,
            cell: (task) => (
                <span className="text-xs text-slate-300 font-bold">
                    {task.activeLaneCount}
                </span>
            ),
        },
    ], []);

    const filteredSessions = useMemo(() => {
        if (statusFilter === 'ALL') {
            return sessions;
        }
        return sessions.filter((session) => session.status === statusFilter);
    }, [sessions, statusFilter]);

    const sessionSummary = useMemo(() => ({
        running: sessions.filter((session) => session.status === 'RUNNING').length,
        failed: sessions.filter((session) => session.status === 'FAILED' || session.status === 'STALE').length,
        completed: sessions.filter((session) => session.status === 'COMPLETED').length,
        delegatedTasks: delegatedTasks.length,
        pendingCheckpoints: sessions.filter(
            (session) => session.status === 'BLOCKED' && session.blockedCategory === 'HUMAN_CHECKPOINT',
        ).length,
    }), [sessions, delegatedTasks.length]);

    const selectedTaskSummary = useMemo(() => {
        if (!selectedTaskId) {
            return null;
        }

        const delegatedTask = delegatedTasks.find((task) => task.id === selectedTaskId);
        if (delegatedTask) {
            return delegatedTask;
        }

        const sessionTask = sessions.find((session) => session.task.id === selectedTaskId)?.task;
        if (sessionTask) {
            return {
                id: sessionTask.id,
                title: sessionTask.title,
                status: sessionTask.status,
                priority: sessionTask.priority || 'MEDIUM',
                type: sessionTask.type || 'ADHOC',
                queueState: null,
                laneCount: 0,
                aiAgentCount: 0,
                activeLaneCount: 0,
            } as DelegatedTaskRow;
        }

        if (directTask?.id === selectedTaskId) {
            return directTask;
        }

        return null;
    }, [selectedTaskId, delegatedTasks, sessions, directTask]);

    const taskContextForPopout = useMemo(() => {
        if (selectedTaskSummary) {
            return { taskId: selectedTaskSummary.id, title: selectedTaskSummary.title };
        }
        if (selectedSession?.task) {
            return {
                taskId: selectedSession.task.id,
                title: selectedSession.task.title,
                description: selectedSession.task.description,
            };
        }
        return undefined;
    }, [selectedTaskSummary, selectedSession?.task]);

    const parkedLanes: ParkedLane[] = useMemo(() => {
        return delegations.map((delegation) => {
            const executionState = delegationExecution[delegation.id];
            const state = executionState?.effectiveStatus
                || delegation.effectiveStatus
                || executionState?.runs?.[0]?.status
                || executionState?.dispatch?.status
                || executionState?.dispatch?.promptDispatch?.status
                || delegation.metadata?.dispatch?.status
                || delegation.metadata?.dispatch?.promptDispatch?.status
                || delegation.status;
            return {
                ...delegation,
                state,
                binding: delegation.metadata?.agentWorkspace || delegation.metadata?.providerWorkspace || delegation.agentProviderConfigId || 'Hub-bound lane',
                runRef: executionState?.dispatch?.runtimeSessionId
                    || delegation.metadata?.dispatch?.runtimeSessionId
                    || executionState?.dispatch?.runId
                    || delegation.metadata?.dispatch?.runId
                    || executionState?.agentSession?.sessionKey
                    || delegation.linkedAgentSession?.sessionKey
                    || executionState?.dispatch?.agentId
                    || delegation.metadata?.dispatch?.agentId
                    || 'Pending launch',
            };
        });
    }, [delegations, delegationExecution]);

    const filteredParkedLanes = useMemo(() => {
        return parkedLanes.filter((lane) => {
            if (parkedRoleFilter !== 'ALL' && lane.targetAgentRole !== parkedRoleFilter) {
                return false;
            }
            if (parkedCandidateFilter !== 'ALL' && lane.candidateKind !== parkedCandidateFilter) {
                return false;
            }
            if (parkedStateFilter !== 'ALL') {
                const laneState = String(lane.state || '').toUpperCase();
                if (parkedStateFilter === 'RUNNING' && laneState !== 'RUNNING' && laneState !== 'ACTIVE' && laneState !== 'WAITING_FOR_TOOL') return false;
                if (parkedStateFilter === 'FAILED' && laneState !== 'FAILED' && laneState !== 'STALE') return false;
                if (parkedStateFilter === 'PENDING' && laneState !== 'PENDING' && laneState !== 'ACTIVE' && laneState !== 'READY') return false;
            }
            return true;
        });
    }, [parkedLanes, parkedRoleFilter, parkedCandidateFilter, parkedStateFilter]);

    const focusParkedLane = (delegationId: string) => {
        const nextParams = new URLSearchParams(searchParams);
        nextParams.set('delegationId', delegationId);
        setSearchParams(nextParams, { replace: true });
    };

    const collectLaneOutputSummary = async (lane: ParkedLane) => {
        if (!selectedTaskId) return;
        setSummaryBusyDelegationId(lane.id);
        setNotice(null);
        setError(null);
        try {
            const response = await api.get(`/tasks/${selectedTaskId}/agent-delegations/${lane.id}/state`);
            const execution = response.data.data;
            setDelegationExecution((current) => ({
                ...current,
                [lane.id]: execution,
            }));

            if (execution?.agentSession?.id) {
                await fetchSessionDetail(execution.agentSession.id, 'lane-output-summary:session-detail');
            }

            const outputSummary = execution?.outputSummary || execution?.runs?.[0]?.outputSummary;
            setNotice(
                outputSummary
                    ? `Latest agent output refreshed: ${String(outputSummary).slice(0, 180)}${String(outputSummary).length > 180 ? '...' : ''}`
                    : `Lane refreshed. Current state: ${execution?.effectiveStatus || lane.state}.`,
            );
        } catch (err: any) {
            setError(err.response?.data?.message || 'Failed to refresh lane output');
        } finally {
            setSummaryBusyDelegationId(null);
        }
    };

    if (!user?.hasAgenticAccess) {
        return (
            <Layout>
                <div className="flex-1 flex items-center justify-center p-12">
                    <div className="max-w-md text-center space-y-6">
                        <div className="w-16 h-16 mx-auto rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center">
                            <Lock className="w-7 h-7 text-primary/60" />
                        </div>
                        <div className="space-y-2">
                            <h2 className="text-2xl font-black font-outfit tracking-tight text-white uppercase">Command Centre Locked</h2>
                            <p className="text-slate-400 text-sm leading-relaxed">
                                The Agentic Command Centre is a paid feature. Subscribe to a PRO plan to unlock agent monitoring, supervised execution, and autonomous task delegation.
                            </p>
                        </div>
                        <a
                            href="/admin?tab=subscription"
                            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl btn-luxury text-[10px] font-black uppercase tracking-[0.18em]"
                        >
                            Subscribe to Unlock
                        </a>
                    </div>
                </div>
            </Layout>
        );
    }

    return (
        <Layout>
            <div className="flex-1 min-h-0 overflow-y-auto p-4 pt-4 sm:p-6 lg:p-12 space-y-10">
                <div className="flex flex-col md:flex-row md:items-end justify-between gap-8">
                    <div className="space-y-4">
                        <h2 className="text-5xl font-black font-outfit tracking-tight text-white leading-tight">
                            Agentic Command <span className="text-primary">Center</span>
                        </h2>
                        <p className="text-slate-400 text-lg font-medium">
                            Monitor, inspect, and intervene on active agent sessions.
                        </p>
                    </div>

                    <div className="flex items-center gap-4">
                        <button onClick={() => refreshCommandCenterIndex(false, 'manual-refresh')} className="h-14 px-6 rounded-2xl bg-white/[0.03] border border-white/[0.08] text-slate-300 font-black text-xs uppercase tracking-widest flex items-center gap-3">
                            <RefreshCcw className="w-4 h-4" /> Refresh
                        </button>
                        <button
                            onClick={() => setStreamEnabled((current) => !current)}
                            className={cn(
                                'h-14 px-6 rounded-2xl border font-black text-xs uppercase tracking-widest flex items-center gap-3',
                                streamEnabled
                                    ? 'bg-primary/10 border-primary/20 text-primary'
                                    : 'bg-white/[0.03] border-white/[0.08] text-slate-300'
                            )}
                        >
                            <Radio className="w-4 h-4" /> Stream {streamEnabled ? 'On' : 'Off'}
                        </button>
                        {canOperateLifecycle && (
                            <>
                                <button onClick={handleRetry} disabled={!selectedTaskId} className="h-14 px-6 rounded-2xl bg-primary text-black font-black text-xs uppercase tracking-widest flex items-center gap-3 disabled:opacity-50">
                                    <RotateCcw className="w-4 h-4" /> Retry
                                </button>
                                {activeDelegation && !activeDelegation.isTerminal && (
                                    <>
                                        {activeDelegation.status !== 'ON_HOLD' ? (
                                            <button
                                                onClick={() => controlDelegation('pause')}
                                                className="h-14 px-6 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-400 font-black text-xs uppercase tracking-widest flex items-center gap-3"
                                            >
                                                <Pause className="w-4 h-4" /> Pause
                                            </button>
                                        ) : (
                                            <button
                                                onClick={() => controlDelegation('resume')}
                                                className="h-14 px-6 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 font-black text-xs uppercase tracking-widest flex items-center gap-3"
                                            >
                                                <Play className="w-4 h-4" /> Resume
                                            </button>
                                        )}
                                        <button
                                            onClick={() => controlDelegation('stop')}
                                            className="h-14 px-6 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-400 font-black text-xs uppercase tracking-widest flex items-center gap-3"
                                        >
                                            <Square className="w-4 h-4" /> Stop
                                        </button>
                                    </>
                                )}
                                <button onClick={handleTerminate} disabled={!selectedTaskId} className="h-14 px-6 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-400 font-black text-xs uppercase tracking-widest flex items-center gap-3 disabled:opacity-50">
                                    <ShieldAlert className="w-4 h-4" /> Terminate
                                </button>
                            </>
                        )}
                    </div>
                </div>

                {error && (
                    <div className="p-4 bg-rose-500/10 border border-rose-500/20 rounded-2xl text-rose-400 text-sm font-bold uppercase tracking-widest">
                        {error}
                    </div>
                )}
                {notice && (
                    <div className="p-4 bg-emerald-500/10 border border-emerald-500/20 rounded-2xl text-emerald-300 text-sm font-bold uppercase tracking-widest">
                        {notice}
                    </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
                    <div className="glass-card p-5 bg-white/[0.02] border-white/[0.06]">
                        <div className="text-[10px] font-black uppercase tracking-[0.28em] text-slate-500">Active Sessions</div>
                        <div className="mt-3 text-3xl font-black text-slate-100">{sessionSummary.running}</div>
                    </div>
                    <div className="glass-card p-5 bg-white/[0.02] border-white/[0.06]">
                        <div className="text-[10px] font-black uppercase tracking-[0.28em] text-slate-500">Failed / Stale</div>
                        <div className="mt-3 text-3xl font-black text-rose-300">{sessionSummary.failed}</div>
                    </div>
                    <div className="glass-card p-5 bg-white/[0.02] border-white/[0.06]">
                        <div className="text-[10px] font-black uppercase tracking-[0.28em] text-slate-500">Completed</div>
                        <div className="mt-3 text-3xl font-black text-emerald-300">{sessionSummary.completed}</div>
                    </div>
                    <div className="glass-card p-5 bg-white/[0.02] border-white/[0.06]">
                        <div className="text-[10px] font-black uppercase tracking-[0.28em] text-slate-500">Delegated Tasks</div>
                        <div className="mt-3 text-3xl font-black text-sky-300">{sessionSummary.delegatedTasks}</div>
                    </div>
                    <div className={cn(
                        'glass-card p-5 border',
                        sessionSummary.pendingCheckpoints > 0
                            ? 'bg-amber-500/10 border-amber-500/30'
                            : 'bg-white/[0.02] border-white/[0.06]'
                    )}>
                        <div className="flex items-center gap-2">
                            <ShieldCheck className={cn('w-3.5 h-3.5', sessionSummary.pendingCheckpoints > 0 ? 'text-amber-400' : 'text-slate-500')} />
                            <div className={cn('text-[10px] font-black uppercase tracking-[0.28em]', sessionSummary.pendingCheckpoints > 0 ? 'text-amber-400' : 'text-slate-500')}>
                                Pending Approvals
                            </div>
                        </div>
                        <div className={cn('mt-3 text-3xl font-black', sessionSummary.pendingCheckpoints > 0 ? 'text-amber-300' : 'text-slate-500')}>
                            {sessionSummary.pendingCheckpoints}
                        </div>
                        {sessionSummary.pendingCheckpoints > 0 && (
                            <div className="mt-1 text-[9px] font-black uppercase tracking-widest text-amber-400/70">
                                Agent sessions awaiting checkpoint approval
                            </div>
                        )}
                    </div>
                </div>

                <div className="glass-card p-4 bg-[#040916]/70 border-white/[0.08] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                    <div>
                        <div className="text-[10px] font-black uppercase tracking-[0.28em] text-slate-500">Operator Focus</div>
                        <div className="mt-2 text-lg font-bold text-slate-100">
                            {selectedSession?.task?.title || selectedTaskSummary?.title || 'No task selected'}
                        </div>
                        <div className="mt-1 text-xs text-slate-400">
                            {selectedSession?.task?.status
                                ? `${selectedSession.task.status} · ${selectedSession.task.priority} priority`
                                : selectedTaskSummary
                                    ? `${selectedTaskSummary.status} · ${selectedTaskSummary.priority} priority`
                                    : 'Select a delegated agent session to enter supervision.'}
                        </div>
                        {(requestedSequenceStepId || requestedStepExecutionId || requestedDelegationId || requestedLane || requestedCandidate) && (
                            <div className="mt-3 flex flex-wrap gap-2">
                                {requestedLane && (
                                    <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-2 text-[10px] font-black uppercase tracking-[0.22em] text-slate-200">
                                        Session {requestedLane}
                                    </div>
                                )}
                                {requestedCandidate && (
                                    <div className="rounded-xl border border-primary/20 bg-primary/10 px-3 py-2 text-[10px] font-black uppercase tracking-[0.22em] text-primary">
                                        {requestedCandidate}
                                    </div>
                                )}
                                {requestedSequenceStepId && (
                                    <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-2 text-[10px] font-mono font-bold text-slate-300">
                                        step {requestedSequenceStepId.slice(0, 8)}
                                    </div>
                                )}
                                {requestedStepExecutionId && (
                                    <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-2 text-[10px] font-mono font-bold text-slate-300">
                                        run step {requestedStepExecutionId.slice(0, 8)}
                                    </div>
                                )}
                                {focusedDelegation && (
                                    <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-3 py-2 text-[10px] font-mono font-bold text-emerald-300">
                                        delegation {focusedDelegation.id.slice(0, 8)}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                        {(['ALL', 'RUNNING', 'FAILED', 'COMPLETED'] as const).map((value) => (
                            <button
                                key={value}
                                onClick={() => setStatusFilter(value)}
                                className={cn(
                                    'h-10 px-4 rounded-xl border text-[10px] font-black uppercase tracking-[0.22em]',
                                    statusFilter === value
                                        ? 'bg-primary/10 border-primary/20 text-primary'
                                        : 'bg-white/[0.03] border-white/[0.08] text-slate-300'
                                )}
                            >
                                {value}
                            </button>
                        ))}
                    </div>
                </div>

                <div className="glass-card p-6 bg-[#040916]/80 border-white/[0.08]">
                    <div className="flex items-center justify-between gap-4 mb-4">
                        <div>
                            <div className="text-[10px] font-black uppercase tracking-[0.3em] text-slate-500">Delegated Task Board</div>
                            <div className="mt-2 text-sm text-slate-400">Task-level lens for parked agent work delegated to autonomous execution.</div>
                        </div>
                        <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-2 text-xs font-black uppercase tracking-widest text-primary">
                            {delegatedTasks.length} Tasks
                        </div>
                    </div>
                    <DataTable
                        data={delegatedTasks}
                        columns={delegatedTaskColumns}
                        isLoading={isDelegatedTaskLoading}
                        searchPlaceholder="Search delegated tasks, queue state, session mix..."
                        emptyMessage="No delegated task sessions found yet."
                        onRowClick={(task) => setSelectedTaskId(task.id)}
                    />
                </div>

                <div className="glass-card p-6 bg-[#040916]/80 border-white/[0.08]">
                    <div className="flex items-center justify-between gap-4 mb-4">
                        <div>
                            <div className="text-[10px] font-black uppercase tracking-[0.3em] text-slate-500">Delegated Lanes</div>
                            <div className="mt-2 text-sm text-slate-400">Delegated human and agent lanes tied to the selected task run.</div>
                        </div>
                        <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-2 text-xs font-black uppercase tracking-widest text-primary">
                            {parkedLanes.filter((lane) => isActiveLaneState(lane.state)).length}/{parkedLanes.length} Active
                        </div>
                    </div>

                    <div className="mb-4 flex flex-wrap gap-2">
                        {(['ALL', 'DOER', 'REVIEWER'] as const).map((value) => (
                            <button
                                key={`role-${value}`}
                                onClick={() => setParkedRoleFilter(value)}
                                className={cn(
                                    'h-9 px-3 rounded-xl border text-[10px] font-black uppercase tracking-[0.2em]',
                                    parkedRoleFilter === value
                                        ? 'bg-primary/10 border-primary/20 text-primary'
                                        : 'bg-white/[0.03] border-white/[0.08] text-slate-300'
                                )}
                            >
                                {value}
                            </button>
                        ))}
                        {(['ALL', 'AI_AGENT'] as const).map((value) => (
                            <button
                                key={`candidate-${value}`}
                                onClick={() => setParkedCandidateFilter(value)}
                                className={cn(
                                    'h-9 px-3 rounded-xl border text-[10px] font-black uppercase tracking-[0.2em]',
                                    parkedCandidateFilter === value
                                        ? 'bg-primary/10 border-primary/20 text-primary'
                                        : 'bg-white/[0.03] border-white/[0.08] text-slate-300'
                                )}
                            >
                                {value}
                            </button>
                        ))}
                        {(['ALL', 'RUNNING', 'FAILED', 'PENDING'] as const).map((value) => (
                            <button
                                key={`state-${value}`}
                                onClick={() => setParkedStateFilter(value)}
                                className={cn(
                                    'h-9 px-3 rounded-xl border text-[10px] font-black uppercase tracking-[0.2em]',
                                    parkedStateFilter === value
                                        ? 'bg-primary/10 border-primary/20 text-primary'
                                        : 'bg-white/[0.03] border-white/[0.08] text-slate-300'
                                )}
                            >
                                {value}
                            </button>
                        ))}
                    </div>

                    {filteredParkedLanes.length === 0 ? (
                        <div className="rounded-2xl border border-dashed border-white/[0.1] bg-white/[0.02] px-6 py-10 text-center text-xs font-black uppercase tracking-[0.22em] text-slate-500">
                            No agent sessions yet for this task.
                        </div>
                    ) : (
                        <div className="grid max-h-[56vh] grid-cols-1 gap-4 overflow-y-auto pr-1 custom-scrollbar xl:grid-cols-2">
                            {filteredParkedLanes.map((lane) => (
                                <div
                                    key={lane.id}
                                    onClick={() => focusParkedLane(lane.id)}
                                    onKeyDown={(event) => {
                                        if (event.key === 'Enter' || event.key === ' ') {
                                            event.preventDefault();
                                            focusParkedLane(lane.id);
                                        }
                                    }}
                                    role="button"
                                    tabIndex={0}
                                    className={cn(
                                        'rounded-2xl border p-4 text-left transition-colors',
                                        requestedDelegationId === lane.id
                                            ? 'border-primary/30 bg-primary/10'
                                            : 'border-white/[0.08] bg-white/[0.02] hover:border-primary/20 hover:bg-primary/5'
                                    )}
                                >
                                    <div className="flex items-start justify-between gap-3">
                                        <div>
                                            <div className="text-sm font-bold text-slate-100">{lane.candidateLabel || lane.candidateKind}</div>
                                            <div className="mt-1 text-[10px] font-black uppercase tracking-[0.22em] text-slate-500">
                                                {lane.targetAgentRole} · {lane.candidateKind}
                                            </div>
                                        </div>
                                        <div className="rounded-full bg-white/[0.05] px-3 py-1 text-[10px] font-black uppercase tracking-[0.22em] text-slate-200">
                                            {lane.state}
                                        </div>
                                    </div>
                                    <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
                                        <div className="rounded-xl border border-white/[0.08] bg-black/20 px-3 py-2">
                                            <div className="text-[9px] font-black uppercase tracking-[0.2em] text-slate-500">Run Ref</div>
                                            <div className="mt-1 font-mono text-slate-200">{String(lane.runRef)}</div>
                                        </div>
                                        <div className="rounded-xl border border-white/[0.08] bg-black/20 px-3 py-2">
                                            <div className="text-[9px] font-black uppercase tracking-[0.2em] text-slate-500">Binding</div>
                                            <div className="mt-1 font-mono text-slate-200">{lane.binding}</div>
                                        </div>
                                    </div>
                                    <div className="mt-3 flex gap-2">
                                        <button
                                            onClick={(event) => {
                                                event.stopPropagation();
                                                focusParkedLane(lane.id);
                                            }}
                                            className="h-9 px-3 rounded-xl border border-white/[0.08] bg-white/[0.03] text-[10px] font-black uppercase tracking-[0.2em] text-slate-200 hover:border-primary/30 hover:text-primary"
                                        >
                                            Focus Session
                                        </button>
                                        <button
                                            onClick={(event) => {
                                                event.stopPropagation();
                                                collectLaneOutputSummary(lane);
                                            }}
                                            disabled={summaryBusyDelegationId === lane.id}
                                            className="h-9 px-3 rounded-xl border border-primary/20 bg-primary/10 text-[10px] font-black uppercase tracking-[0.2em] text-primary disabled:opacity-50"
                                        >
                                            {summaryBusyDelegationId === lane.id ? 'Refreshing' : 'Refresh Output'}
                                        </button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                    <div className="glass-card p-6 bg-[#040916]/80 border-white/[0.08]">
                    <div className="flex items-center justify-between gap-4 mb-4">
                        <div>
                            <div className="text-[10px] font-black uppercase tracking-[0.3em] text-slate-500">Agent Sessions</div>
                            <div className="mt-2 text-sm text-slate-400">Archived and live execution sessions anchored to the agent registry.</div>
                        </div>
                    </div>
                    <DataTable
                        data={filteredSessions}
                        columns={columns}
                        isLoading={isLoading}
                        searchPlaceholder="Search agent sessions..."
                        emptyMessage="No agent sessions found yet."
                        onRowClick={(session) => {
                            setSelectedTaskId(session.taskId);
                            fetchSessionDetail(session.id, 'session-row-select');
                        }}
                    />
                </div>

                <AgentRunConsole
                    session={selectedSession}
                    events={agentEvents}
                    isActive={selectedSession?.isActive}
                    onCancel={handleTerminate}
                    onRetry={handleRetry}
                />
            </div>

            {/* Floating chat button */}
            <button
                onClick={() => setAgentChatOpen(true)}
                className="fixed bottom-8 right-8 z-[150] flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-white shadow-[0_8px_32px_rgba(0,225,255,0.25)] hover:bg-primary/90 hover:shadow-[0_8px_40px_rgba(0,225,255,0.35)] transition-all active:scale-95"
                title="Open LENS Agent"
            >
                <MessageSquare className="h-6 w-6" />
            </button>

            <WorkflowAssistantPopout
                isOpen={agentChatOpen}
                mode="agent"
                taskContext={taskContextForPopout}
                onClose={() => setAgentChatOpen(false)}
                onTaskMutated={refreshCommandCenterIndex}
            />
        </Layout>
    );
};

export default AgentCommandCenter;
