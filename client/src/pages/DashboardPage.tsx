import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import {
    Activity,
    Shield,
    Repeat,
    Layers,
    Trash2,
    CalendarPlus,
    BarChart3,
    Edit2,
    Play,
    Clock3,
    CheckCircle2,
    PauseCircle,
    Workflow,
    Upload,
    XCircle,
    AlertTriangle,
    Users,
    Wrench,
    BookOpen,
    FolderOpen,
    Bot,
    Bell,
    ArrowUpRight,
    ClipboardCheck,
    RadioTower,
} from 'lucide-react';
import DataTable from '../components/ui/DataTable';
import SchedulerModal from '../components/SchedulerModal';
import TaskRequestModal from '../components/TaskRequestModal';
import { motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../store/authStore';
import { cn } from '../lib/utils';
import {
    AreaChart,
    Area,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ResponsiveContainer,
} from 'recharts';
import { EChart } from '../components/ui/EChart';
import { ChartFallback } from '../components/charts/ChartFallback';
import { useChartTheme, ecTooltip, ecAxisLabel, withAlpha } from '../hooks/useChartTheme';
import api from '../lib/api';
import Layout from '../components/layout/Layout';
import { useTaskSocket } from '../hooks/useTaskSocket';
import { socketService } from '../lib/socket';

type LensTask = {
    id: string;
    title: string;
    status: string;
    type?: string | null;
    priority?: string | null;
    dueDate?: string | null;
    scheduledDate?: string | null;
    createdAt?: string | null;
    staleAt?: string | null;
    scheduleId?: string | null;
    queueState?: string | null;
};

type LensSchedule = {
    id: string;
    title?: string | null;
    createdAt?: string | null;
    _count?: { tasks?: number };
};

type LensTeam = {
    id: string;
    name?: string | null;
    members?: unknown[];
    _count?: { members?: number };
};

type AgentSessionRow = {
    id: string;
    status: string;
    taskId?: string | null;
    task?: { title?: string | null };
};

type WorkforceLivenessRow = {
    id: string;
    liveness: 'ACTIVE' | 'IDLE' | 'OFFLINE' | string;
};

type ToolsetRow = {
    name: string;
    label?: string;
    enabled: boolean;
};

type SkillRow = {
    name: string;
};

type WorkspaceRoot = {
    id: string;
    label?: string;
};

type NotificationRow = {
    id: string;
    isRead?: boolean;
    severity?: string | null;
    type?: string | null;
};

type AdminProviderRow = {
    providerKey?: string;
    isEnabled?: boolean;
    enabled?: boolean;
};

type InsightsSummary = {
    clientPortfolio?: {
        totalTasks?: number;
        totalAssigned?: number;
        assignedPercent?: number;
        occurrenceCount?: number;
    } | null;
    assigneePerformance?: unknown[];
};

type HubRollup = {
    tasks: LensTask[];
    schedules: LensSchedule[];
    teams: LensTeam[];
    sessions: AgentSessionRow[];
    workforce: WorkforceLivenessRow[];
    workforceExceptions: unknown[];
    insights: InsightsSummary | null;
    metrics: unknown[];
    lixProfile: Record<string, unknown> | null;
    lixPersonas: unknown[];
    lixDirectory: unknown[];
    skills: SkillRow[];
    toolsets: ToolsetRow[];
    workspaceRoots: WorkspaceRoot[];
    providers: AdminProviderRow[];
    notifications: NotificationRow[];
    unavailable: string[];
};

type SupervisionMetrics = {
    runningSessions: number;
    failedSessions: number;
    stalledWorkflows: number;
    queueDepth: number;
    activeAgents: number;
    updatedAt: string | null;
};

const emptySupervisionMetrics: SupervisionMetrics = {
    runningSessions: 0,
    failedSessions: 0,
    stalledWorkflows: 0,
    queueDepth: 0,
    activeAgents: 0,
    updatedAt: null,
};

const emptyRollup: HubRollup = {
    tasks: [],
    schedules: [],
    teams: [],
    sessions: [],
    workforce: [],
    workforceExceptions: [],
    insights: null,
    metrics: [],
    lixProfile: null,
    lixPersonas: [],
    lixDirectory: [],
    skills: [],
    toolsets: [],
    workspaceRoots: [],
    providers: [],
    notifications: [],
    unavailable: [],
};

const arrayData = <T,>(value: unknown): T[] => Array.isArray(value) ? value as T[] : [];

const fallbackMetrics = () => [
    { date: '2026-01-17', target: 40, achievement: 35 },
    { date: '2026-01-18', target: 55, achievement: 58 },
    { date: '2026-01-19', target: 45, achievement: 42 },
    { date: '2026-01-20', target: 70, achievement: 65 },
    { date: '2026-01-21', target: 60, achievement: 62 },
    { date: '2026-01-22', target: 85, achievement: 78 },
    { date: '2026-01-23', target: 90, achievement: 95 },
];

const isToday = (date?: string | null) => {
    if (!date) return false;
    return new Date(date).toDateString() === new Date().toDateString();
};

const isOpenTask = (task: LensTask) => !['COMPLETED', 'CANCELLED'].includes(task.status);

const DashboardPage: React.FC = () => {
    const { user } = useAuthStore();
    const role = String(user?.role || '').toUpperCase();
    const navigate = useNavigate();
    const [isSchedulerOpen, setIsSchedulerOpen] = useState(false);
    const [isRequestOpen, setIsRequestOpen] = useState(false);
    const [lastPropagationCount, setLastPropagationCount] = useState<number | null>(null);
    const [successMessage, setSuccessMessage] = useState<string | null>(null);
    const [metricsData, setMetricsData] = useState<any[]>([]);
    const [clientRequests, setClientRequests] = useState<any[]>([]);
    const [adhocTasks, setAdhocTasks] = useState<any[]>([]);
    const [editingSchedule, setEditingSchedule] = useState<any | null>(null);
    const [tasks, setTasks] = useState<any[]>([]);

    const scheduleFileRef = useRef<HTMLInputElement>(null);
    const [isImportingSchedule, setIsImportingSchedule] = useState(false);
    const [scheduleImportSummary, setScheduleImportSummary] = useState<{
        created: number; failed: number; totalTasksProvisioned: number;
        results: { row: number; title: string; status: string; taskCount?: number; error?: string }[];
    } | null>(null);
    const [scheduleImportError, setScheduleImportError] = useState<string | null>(null);
    const [hubRollup, setHubRollup] = useState<HubRollup>(emptyRollup);
    const [isHubRollupLoading, setIsHubRollupLoading] = useState(false);
    const [supervisionMetrics, setSupervisionMetrics] = useState<SupervisionMetrics>(emptySupervisionMetrics);
    const chartColors = useChartTheme();

    const handleScheduleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        setIsImportingSchedule(true);
        setScheduleImportSummary(null);
        setScheduleImportError(null);
        const form = new FormData();
        form.append('file', file);
        try {
            const res = await api.post('/scheduler/import', form, {
                headers: { 'Content-Type': 'multipart/form-data' },
            });
            setScheduleImportSummary(res.data.data);
            fetchDashboardRollup();
        } catch (err: any) {
            setScheduleImportError(err.response?.data?.message || 'Schedule import failed');
        } finally {
            setIsImportingSchedule(false);
        }
    };

    const applyDashboardRollup = useCallback((data: Record<string, unknown> | undefined) => {
        const nextTasks = arrayData<LensTask>(data?.tasks);
        const nextSchedules = arrayData<LensSchedule>(data?.schedules);
        const nextMetrics = arrayData(data?.metrics);

        setTasks(nextTasks);
        setClientRequests(nextSchedules);
        setAdhocTasks(nextTasks.filter((task) => !task.scheduleId));
        setMetricsData(nextMetrics.length > 0 ? nextMetrics : fallbackMetrics());
        setHubRollup({
            tasks: nextTasks,
            schedules: nextSchedules,
            teams: arrayData<LensTeam>(data?.teams),
            sessions: arrayData<AgentSessionRow>(data?.sessions),
            workforce: arrayData<WorkforceLivenessRow>(data?.workforce),
            workforceExceptions: arrayData(data?.workforceExceptions),
            insights: data?.insights && typeof data.insights === 'object' ? data.insights as InsightsSummary : null,
            metrics: nextMetrics,
            lixProfile: data?.lixProfile && typeof data.lixProfile === 'object' ? data.lixProfile as Record<string, unknown> : null,
            lixPersonas: arrayData(data?.lixPersonas),
            lixDirectory: arrayData(data?.lixDirectory),
            skills: arrayData<SkillRow>(data?.skills),
            toolsets: arrayData<ToolsetRow>(data?.toolsets),
            workspaceRoots: arrayData<WorkspaceRoot>(data?.workspaceRoots),
            providers: arrayData<AdminProviderRow>(data?.providers),
            notifications: arrayData<NotificationRow>(data?.notifications),
            unavailable: arrayData<string>(data?.unavailable),
        });
    }, []);

    const fetchDashboardRollup = useCallback(async () => {
        setIsHubRollupLoading(true);
        try {
            const response = await api.get('/platform/dashboard-rollup');
            const data = response.data?.data as Record<string, unknown> | undefined;
            applyDashboardRollup(data);
        } catch {
            setHubRollup({
                ...emptyRollup,
                unavailable: ['platformDashboardRollup'],
            });
            setMetricsData(fallbackMetrics());
        } finally {
            setIsHubRollupLoading(false);
        }
    }, [applyDashboardRollup]);

    const fetchSupervisionMetrics = useCallback(async () => {
        try {
            const res = await api.get('/platform/dashboard');
            const d = res.data?.data;
            if (d) setSupervisionMetrics({
                runningSessions: d.runningSessions ?? 0,
                failedSessions: d.failedSessions ?? 0,
                stalledWorkflows: d.stalledWorkflows ?? 0,
                queueDepth: d.queueDepth ?? 0,
                activeAgents: d.activeAgents ?? 0,
                updatedAt: d.updatedAt ?? null,
            });
        } catch {
            // best-effort — dashboard aggregate is not critical path
        }
    }, []);

    const handleRollback = async (scheduleId: string) => {
        if (!window.confirm('⚠️ CRITICAL: Are you sure you want to rollback this deployment?\n\nIf work has started (Partial Rollback), only future tasks will be deleted.\nIf no work started (Full Rollback), everything will be deleted.\n\nProceed?')) {
            return;
        }
        try {
            const res = await api.delete(`/scheduler/${scheduleId}`);
            // Display valid server message about Partial vs Full rollback
            setSuccessMessage(res.data.data.message || 'Deployment rescinded successfully.');
            fetchDashboardRollup();
        } catch (err: any) {
            console.error('Failed to rollback schedule', err);
            alert('Failed to rollback: ' + (err.response?.data?.message || err.message));
        }
    };

    useEffect(() => {
        if (!role) return;
        fetchDashboardRollup();
        fetchSupervisionMetrics();
    }, [role, fetchDashboardRollup, fetchSupervisionMetrics]);

    // Real-time refresh: one aggregate refresh per backend task mutation.
    useTaskSocket(useCallback(() => {
        if (!role) return;
        fetchDashboardRollup();
    }, [role, fetchDashboardRollup]));

    // Supervision aggregate: patch local counters from socket push events.
    // Mirrors the same delta logic as OrganizationMetricsService.apply() on the server.
    useEffect(() => {
        const handler = (event: { eventType: string; payload?: { queueDepth?: number } }) => {
            setSupervisionMetrics((prev) => {
                const p = { ...prev, updatedAt: new Date().toISOString() };
                switch (event.eventType) {
                    case 'SessionStarted':
                        return { ...p, runningSessions: p.runningSessions + 1, activeAgents: p.activeAgents + 1 };
                    case 'SessionCompleted':
                        return { ...p, runningSessions: Math.max(0, p.runningSessions - 1), activeAgents: Math.max(0, p.activeAgents - 1) };
                    case 'SessionFailed':
                    case 'SessionStale':
                        return { ...p, runningSessions: Math.max(0, p.runningSessions - 1), activeAgents: Math.max(0, p.activeAgents - 1), failedSessions: p.failedSessions + 1 };
                    case 'RecoveryRequested':
                        return { ...p, stalledWorkflows: p.stalledWorkflows + 1 };
                    case 'RecoveryCompleted':
                        return { ...p, stalledWorkflows: Math.max(0, p.stalledWorkflows - 1) };
                    case 'QueueBacklogDetected': {
                        const qd = event.payload?.queueDepth;
                        return typeof qd === 'number' ? { ...p, queueDepth: qd } : p;
                    }
                    case 'QueueRecovered':
                        return { ...p, queueDepth: 0 };
                    default:
                        return prev;
                }
            });
        };
        socketService.on('SUPERVISION_EVENT', handler);
        return () => socketService.off('SUPERVISION_EVENT', handler);
    }, []);

    const doerQueue = useMemo(() => {
        if (role !== 'DOER') return null;
        const rank: Record<string, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
        const sorted = [...tasks].sort((left, right) => {
            const leftRank = rank[left.priority] ?? 99;
            const rightRank = rank[right.priority] ?? 99;
            if (leftRank !== rightRank) return leftRank - rightRank;
            return new Date(left.dueDate || left.scheduledDate || left.createdAt).getTime()
                - new Date(right.dueDate || right.scheduledDate || right.createdAt).getTime();
        });

        return {
            queued: sorted.filter((task) => task.queueState === 'ASSIGNEE_QUEUE' || task.status === 'PENDING'),
            active: sorted.filter((task) =>
                (task.queueState === 'PICKED_UP' || task.queueState === 'REWORK' || task.status === 'IN_PROGRESS')
                && task.status === 'IN_PROGRESS'
            ),
            review: sorted.filter((task) => task.queueState === 'IN_REVIEW' || task.status === 'PENDING_REVIEW' || task.status === 'REVIEW'),
            hold: sorted.filter((task) => task.queueState === 'ON_HOLD' || task.status === 'ON_HOLD'),
            completed: sorted.filter((task) => task.queueState === 'COMPLETED' || task.status === 'COMPLETED'),
        };
    }, [tasks, role]);

    const queueColumns = useMemo(() => {
        if (!doerQueue) return [];
        return [
            {
                key: 'queued',
                title: 'Assignee Queue',
                tone: 'border-white/[0.06] bg-white/[0.02]',
                icon: Clock3,
                description: 'Tasks assigned and waiting to be picked up.',
                tasks: doerQueue.queued,
            },
            {
                key: 'active',
                title: 'Picked Up',
                tone: 'border-primary/20 bg-primary/10',
                icon: Play,
                description: 'Tasks in active execution by the assigned Doer.',
                tasks: doerQueue.active,
            },
            {
                key: 'review',
                title: 'In Review',
                tone: 'border-amber-500/20 bg-amber-500/10',
                icon: CheckCircle2,
                description: 'Tasks delivered by the Doer and waiting for validation.',
                tasks: doerQueue.review,
            },
            {
                key: 'hold',
                title: 'On Hold',
                tone: 'border-rose-500/20 bg-rose-500/10',
                icon: PauseCircle,
                description: 'Tasks paused by client or reviewer intervention.',
                tasks: doerQueue.hold,
            },
            {
                key: 'completed',
                title: 'Completed',
                tone: 'border-emerald-500/20 bg-emerald-500/10',
                icon: CheckCircle2,
                description: 'Tasks completed under the assigned Doer.',
                tasks: doerQueue.completed,
            },
        ];
    }, [doerQueue]);

    const doerQueueKpis = useMemo(() => {
        if (role !== 'DOER') return null;

        const now = Date.now();
        const average = (values: number[]) => values.length
            ? values.reduce((sum, value) => sum + value, 0) / values.length
            : 0;

        const formatDuration = (minutes: number) => {
            if (!Number.isFinite(minutes) || minutes <= 0) return '0m';
            if (minutes < 60) return `${Math.round(minutes)}m`;
            if (minutes < 24 * 60) return `${(minutes / 60).toFixed(1)}h`;
            return `${(minutes / (24 * 60)).toFixed(1)}d`;
        };

        const queuedTasks = tasks.filter((task) => task.status === 'PENDING');
        const inFlightTasks = tasks.filter((task) => !['COMPLETED', 'CANCELLED'].includes(task.status));

        const queueAgeMinutes = queuedTasks.map((task) => {
            const createdAt = new Date(task.createdAt).getTime();
            return Math.max(0, (now - createdAt) / 60000);
        });

        const pickupLatencyMinutes = tasks.map((task) => {
            if (task.pickedUpAt) {
                const pickedUpAt = new Date(task.pickedUpAt).getTime();
                const createdAt = new Date(task.createdAt).getTime();
                return Math.max(0, (pickedUpAt - createdAt) / 60000);
            }

            const runStarts = (Array.isArray(task.runs) ? task.runs : [])
                .map((run: any) => run?.startedAt ? new Date(run.startedAt).getTime() : null)
                .filter((value: number | null): value is number => typeof value === 'number' && Number.isFinite(value));
            if (runStarts.length === 0) return null;
            const firstRunStart = Math.min(...runStarts);
            const createdAt = new Date(task.createdAt).getTime();
            return Math.max(0, (firstRunStart - createdAt) / 60000);
        }).filter((value: number | null): value is number => value !== null);

        const sequenceLatencyMinutes = tasks.map((task) => {
            if (!task.sequence?.createdAt) return null;
            const sequenceAt = new Date(task.sequence.createdAt).getTime();
            const createdAt = new Date(task.createdAt).getTime();
            return Math.max(0, (sequenceAt - createdAt) / 60000);
        }).filter((value: number | null): value is number => value !== null);

        const atRiskCount = inFlightTasks.filter((task) => {
            if (!task.dueDate) return false;
            return new Date(task.dueDate).getTime() < now;
        }).length;

        return [
            {
                label: 'Queued Missions',
                value: String(queuedTasks.length),
                trend: `${inFlightTasks.length} active`,
            },
            {
                label: 'Avg Queue Age',
                value: formatDuration(average(queueAgeMinutes)),
                trend: `${queueAgeMinutes.length} queued`,
            },
            {
                label: 'Avg Pickup Latency',
                value: formatDuration(average(pickupLatencyMinutes)),
                trend: `${pickupLatencyMinutes.length} picked`,
            },
            {
                label: 'Avg Sequence Latency',
                value: formatDuration(average(sequenceLatencyMinutes)),
                trend: `${atRiskCount} SLA at risk`,
            },
        ];
    }, [tasks, role]);

    const hubSummary = useMemo(() => {
        const openTasks = hubRollup.tasks.filter(isOpenTask);
        const pendingReview = hubRollup.tasks.filter((task) => task.status === 'PENDING_REVIEW' || task.status === 'REVIEW');
        const onHold = hubRollup.tasks.filter((task) => task.status === 'ON_HOLD');
        const stale = hubRollup.tasks.filter((task) => Boolean(task.staleAt));
        const dueToday = openTasks.filter((task) => isToday(task.dueDate || task.scheduledDate));
        const now = Date.now();
        const slaAtRisk = openTasks.filter((task) => {
            if (!task.dueDate) return false;
            const due = new Date(task.dueDate).getTime();
            return due > now && due <= now + 24 * 60 * 60 * 1000; // due within the next 24 h
        });
        const activeSessions = hubRollup.sessions.filter((session) => ['QUEUED', 'RUNNING', 'WAITING_FOR_TOOL'].includes(session.status));
        const blockedSessions = hubRollup.sessions.filter((session) => ['BLOCKED', 'FAILED'].includes(session.status));
        const activeWorkers = hubRollup.workforce.filter((worker) => worker.liveness === 'ACTIVE').length;
        const offlineWorkers = hubRollup.workforce.filter((worker) => worker.liveness === 'OFFLINE').length;
        const enabledToolsets = hubRollup.toolsets.filter((toolset) => toolset.enabled).length;
        const enabledProviders = hubRollup.providers.filter((provider) => provider.isEnabled || provider.enabled).length;
        const unreadSignals = hubRollup.notifications.filter((notification) => !notification.isRead).length;
        const scheduleTasks = hubRollup.schedules.reduce((sum, schedule) => sum + Number(schedule._count?.tasks ?? 0), 0);
        const publishedToLixedin = Boolean(
            hubRollup.lixProfile?.publishedToExchange
            || hubRollup.lixProfile?.publishedToLixedin
            || hubRollup.lixProfile?.exchangeHandle,
        );

        const attentionItems = [
            {
                label: 'Stale Tasks',
                value: stale.length,
                tone: 'text-rose-400',
                path: '/',
                detail: 'Tasks that need admin intervention.',
            },
            {
                label: 'SLA At Risk',
                value: slaAtRisk.length,
                tone: 'text-amber-400',
                path: '/',
                detail: 'Open work past due time.',
            },
            {
                label: 'Pending Review',
                value: pendingReview.length,
                tone: 'text-primary',
                path: '/review-queue',
                detail: 'Audit Queue waiting for action.',
            },
            {
                label: 'Agent Sessions',
                value: blockedSessions.length,
                tone: 'text-rose-400',
                path: '/command-center',
                detail: 'Blocked or failed agentic runs.',
            },
            {
                label: 'Workforce Exceptions',
                value: hubRollup.workforceExceptions.length,
                tone: 'text-amber-400',
                path: '/workforce',
                detail: 'Worker-level exception signals.',
            },
            {
                label: 'Unread Signals',
                value: unreadSignals,
                tone: 'text-secondary',
                path: '/dashboard',
                detail: 'Latest notification signals.',
            },
        ];

        return {
            openTasks,
            pendingReview,
            onHold,
            stale,
            dueToday,
            slaAtRisk,
            activeSessions,
            blockedSessions,
            activeWorkers,
            offlineWorkers,
            enabledToolsets,
            enabledProviders,
            scheduleTasks,
            publishedToLixedin,
            attentionItems,
            totalAttention: attentionItems.reduce((sum, item) => sum + item.value, 0),
        };
    }, [hubRollup]);

    const hubRollupCards = useMemo(() => [
        {
            label: 'Today',
            value: String(hubSummary.dueToday.length),
            detail: `${hubSummary.openTasks.length} open tasks in the Hub`,
            path: '/',
            icon: Clock3,
            tone: 'text-primary',
        },
        {
            label: 'Clusters',
            value: String(hubRollup.teams.length),
            detail: `${hubRollup.teams.reduce((sum, team) => sum + Number(team._count?.members ?? team.members?.length ?? 0), 0)} members mapped`,
            path: '/teams',
            icon: Users,
            tone: 'text-secondary',
        },
        {
            label: 'Audit Queue',
            value: String(hubSummary.pendingReview.length),
            detail: `${hubSummary.onHold.length} tasks on hold`,
            path: '/review-queue',
            icon: ClipboardCheck,
            tone: 'text-primary',
        },
        {
            label: 'Command Center',
            value: String(hubSummary.activeSessions.length),
            detail: `${hubSummary.blockedSessions.length} blocked or failed`,
            path: '/command-center',
            icon: Bot,
            tone: 'text-accent',
        },
        {
            label: 'Workforce',
            value: String(hubSummary.activeWorkers),
            detail: `${hubSummary.offlineWorkers} offline, ${hubRollup.workforceExceptions.length} exceptions`,
            path: '/workforce',
            icon: Activity,
            tone: 'text-success',
        },
        {
            label: 'Insights',
            value: String(hubSummary.openTasks.length),
            detail: `${hubSummary.dueToday.length} due today · ${hubSummary.slaAtRisk.length} SLA at risk`,
            path: '/insights',
            icon: BarChart3,
            tone: 'text-primary',
        },
        {
            label: 'Lixedin',
            value: hubSummary.publishedToLixedin ? 'Published' : 'Draft',
            detail: `${hubRollup.lixPersonas.length} personas, ${hubRollup.lixDirectory.length} directory profiles`,
            path: '/exchange',
            icon: RadioTower,
            tone: hubSummary.publishedToLixedin ? 'text-success' : 'text-warning',
        },
        {
            label: 'Skills',
            value: String(hubRollup.skills.length),
            detail: 'Available skill library',
            path: '/skills',
            icon: BookOpen,
            tone: 'text-secondary',
        },
        {
            label: 'Tools',
            value: `${hubSummary.enabledToolsets}/${hubRollup.toolsets.length}`,
            detail: 'Enabled toolsets',
            path: '/tools-hub',
            icon: Wrench,
            tone: 'text-primary',
        },
        {
            label: 'Workspace',
            value: String(hubRollup.workspaceRoots.length),
            detail: 'Shared surfaces available',
            path: '/workspace',
            icon: FolderOpen,
            tone: 'text-success',
        },
        {
            label: 'Admin Setup',
            value: String(hubSummary.enabledProviders),
            detail: 'Enabled LLM providers',
            path: '/admin',
            icon: Shield,
            tone: 'text-accent',
        },
        {
            label: 'Schedules',
            value: String(hubRollup.schedules.length),
            detail: `${hubSummary.scheduleTasks} provisioned tasks`,
            path: '/dashboard',
            icon: Repeat,
            tone: 'text-primary',
        },
    ], [hubRollup, hubSummary]);

    // Role-Specific Dashboard Content
    const dashboardStats = useMemo(() => {
        const currentRole = role || 'DOER';
        switch (currentRole) {
            case 'SOVEREIGN_ADMIN':
                return [
                    { label: 'Active Orgs', value: '1.2k', icon: Activity, trend: '+12%', color: 'text-primary' },
                    { label: 'Cloud Load', value: '34%', icon: Layers, trend: '-2%', color: 'text-secondary' },
                    { label: 'System Uptime', value: '99.9', icon: Shield, trend: 'Stable', color: 'text-success' },
                    { label: 'Total Revenue', value: '$240k', icon: BarChart3, trend: '+5%', color: 'text-accent' },
                ];
            case 'REVIEWER': {
                const pendingReviews = tasks.filter(t => t.status === 'PENDING_REVIEW' || t.status === 'REVIEW').length;
                const completedReviews = tasks.filter(t => t.status === 'COMPLETED').length;
                const onHoldReviews = tasks.filter(t => t.status === 'ON_HOLD').length;
                const cancelledReviews = tasks.filter(t => t.status === 'CANCELLED').length;
                const openReviews = tasks.filter(t => !['COMPLETED', 'CANCELLED'].includes(t.status)).length;
                return [
                    { label: 'Pending Reviews', value: String(pendingReviews), icon: Activity, trend: `${openReviews} in scope`, color: 'text-primary' },
                    { label: 'Completed', value: String(completedReviews), icon: Layers, trend: 'Reviewed', color: 'text-secondary' },
                    { label: 'On Hold', value: String(onHoldReviews), icon: Shield, trend: 'Paused', color: 'text-success' },
                    { label: 'Cancelled', value: String(cancelledReviews), icon: Shield, trend: 'Closed', color: 'text-danger' },
                    { label: 'Total Missions', value: String(tasks.length), icon: BarChart3, trend: 'In scope', color: 'text-accent' },
                ];
            }
            case 'DOER':
                return [
                    { label: 'Active Missions', value: '12', icon: Activity, trend: '2 Due', color: 'text-primary' },
                    { label: 'Effort Level', value: 'High', icon: Layers, trend: '+10%', color: 'text-secondary' },
                    { label: 'Consistency', value: '94%', icon: Shield, trend: '+2%', color: 'text-success' },
                    { label: 'Time Spent', value: '24h', icon: BarChart3, trend: 'Normal', color: 'text-accent' },
                ];
            case 'CLIENT': {
                const totalCommands = (clientRequests?.length || 0) + (adhocTasks?.length || 0);
                const allItems = [...(clientRequests || []), ...(adhocTasks || [])];
                const totalInstances = allItems.reduce((acc, item) => acc + (item?._count?.tasks || 1), 0);
                const completedAdhoc = (adhocTasks || []).filter((t: any) => t.status === 'COMPLETED').length;
                const portfolioHealth = adhocTasks.length > 0
                    ? `${Math.round((completedAdhoc / adhocTasks.length) * 100)}%`
                    : '—';
                const auditQueue = (adhocTasks || []).filter((t: any) =>
                    t.status === 'PENDING_REVIEW' || t.status === 'REVIEW'
                ).length;
                return [
                    { label: 'Active Commands', value: String(totalCommands), icon: Activity, trend: 'Deploying', color: 'text-secondary' },
                    { label: 'Total Instances', value: String(totalInstances), icon: Layers, trend: 'Propagating', color: 'text-primary' },
                    { label: 'Portfolio Health', value: portfolioHealth, icon: Shield, trend: 'Adhoc completion', color: 'text-success' },
                    { label: 'Audit Queue', value: String(auditQueue), icon: BarChart3, trend: 'Awaiting review', color: 'text-accent' },
                ];
            }
            default: return [];
        }
    }, [role, clientRequests, adhocTasks, tasks]);

    const defaultDashboardTitle = role === 'SOVEREIGN_ADMIN'
        ? { lead: 'Sovereign', accent: 'View.', subtitle: 'Global infrastructure and multi-tenant task orchestration.' }
        : { lead: 'Intelligence', accent: 'Report.', subtitle: `Operational metrics for the ${user?.role} command group.` };

    const missionRequestRows = useMemo(
        () => [
            ...(clientRequests?.map((request) => ({ ...request, isSchedule: true })) || []),
            ...(adhocTasks?.map((task) => ({ ...task, isSchedule: false })) || []),
        ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
        [clientRequests, adhocTasks],
    );

    if (role === 'DOER' && doerQueue) {
        return (
            <Layout>
                <div className="flex-1 min-h-0 overflow-y-auto p-4 pt-4 sm:p-6 lg:p-12 space-y-10">
                    <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-8">
                        <div className="space-y-4">
                            <h1 className="text-5xl font-extrabold font-outfit tracking-tighter uppercase">
                                Assignee <span className="text-luxury-gradient">Queue.</span>
                            </h1>
                            <p className="text-slate-400 text-lg font-medium">
                                Pick up tasks, define the execution steps, and delegate to agents as needed.
                            </p>
                        </div>
                        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                            <button
                                onClick={() => {
                                    setEditingSchedule(null);
                                    setIsRequestOpen(true);
                                }}
                                className="btn-luxury h-14 px-8 flex items-center gap-3 group shadow-[0_20px_40px_-10px_rgba(0,225,255,0.2)]"
                            >
                                <CalendarPlus className="w-4 h-4 group-hover:rotate-12 transition-transform" />
                                <span className="font-bold uppercase tracking-widest text-[10px]">Create Self Task</span>
                            </button>
                            <div className="rounded-3xl border border-white/[0.06] bg-white/[0.02] px-6 py-4">
                                <div className="text-[10px] font-black uppercase tracking-[0.24em] text-slate-500">Mission Standard</div>
                                <div className="mt-2 text-sm font-bold text-slate-100">
                                    Task SLA stays at task level:
                                    <span className="ml-2 text-primary">time, quantity, and due outcome</span>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div className="grid gap-6 xl:grid-cols-4">
                        {doerQueueKpis?.map((metric) => (
                            <div key={metric.label} className="rounded-[2rem] border border-white/[0.06] bg-white/[0.02] p-5">
                                <div className="text-[10px] font-black uppercase tracking-[0.24em] text-slate-500">{metric.label}</div>
                                <div className="mt-3 text-3xl font-black text-slate-100">{metric.value}</div>
                                <div className="mt-2 text-[11px] font-bold uppercase tracking-[0.16em] text-slate-500">{metric.trend}</div>
                            </div>
                        ))}
                    </div>

                    <div className="grid gap-6 xl:grid-cols-5">
                        {queueColumns.map((column) => (
                            <div key={column.key} className={cn('rounded-[2rem] border p-5', column.tone)}>
                                <div className="flex items-start justify-between gap-3">
                                    <div>
                                        <div className="text-[10px] font-black uppercase tracking-[0.24em] text-slate-500">{column.title}</div>
                                        <div className="mt-2 text-xs text-slate-400 leading-relaxed">{column.description}</div>
                                    </div>
                                    <column.icon className="w-5 h-5 text-primary" />
                                </div>

                                <div className="mt-5 max-h-[52vh] space-y-3 overflow-y-auto pr-1 custom-scrollbar">
                                    {column.tasks.length ? column.tasks.map((task) => (
                                        <button
                                            key={task.id}
                                            onClick={() => navigate(`/tasks/${task.id}`)}
                                            className="w-full rounded-2xl border border-white/[0.06] bg-[#060917] p-4 text-left transition-colors hover:border-primary/30 hover:bg-white/[0.03]"
                                        >
                                            <div className="flex items-center justify-between gap-3">
                                                <div className="text-sm font-bold text-slate-100">{task.title}</div>
                                                <div className="text-[9px] font-black uppercase tracking-[0.18em] text-slate-500">{task.priority}</div>
                                            </div>
                                            <div className="mt-2 flex items-center justify-between gap-3 text-[11px] text-slate-400">
                                                <span>{task.type}</span>
                                                <span>{task.dueDate ? new Date(task.dueDate).toLocaleString() : 'No due date'}</span>
                                            </div>
                                            <div className="mt-3 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.18em] text-primary">
                                                <Workflow className="w-3.5 h-3.5" />
                                                <span>{task.sequence?.steps?.length ? `${task.sequence.steps.length} steps defined` : 'Flow not defined yet'}</span>
                                            </div>
                                        </button>
                                    )) : (
                                        <div className="rounded-2xl border border-white/[0.06] bg-[#060917] px-4 py-6 text-center text-xs text-slate-500">
                                            No tasks in this lane.
                                        </div>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>

                <TaskRequestModal
                    isOpen={isRequestOpen}
                    initialSchedule={null}
                    creatorRole={user?.role}
                    creatorUserId={user?.id}
                    onClose={() => {
                        setIsRequestOpen(false);
                    }}
                    onSuccess={() => {
                        setSuccessMessage('Self task created successfully.');
                        fetchDashboardRollup();
                    }}
                />
            </Layout>
        );
    }

    if (role === 'ADMIN' || role === 'SOVEREIGN_ADMIN') {
        const isSovereign = role === 'SOVEREIGN_ADMIN';
        return (
            <Layout>
                <div className="flex-1 min-h-0 overflow-y-auto p-4 pt-4 sm:p-6 lg:p-12 space-y-10 scrollbar-none">
                    <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-8">
                        <div className="space-y-4">
                            <motion.h1
                                initial={{ opacity: 0, x: -20 }}
                                animate={{ opacity: 1, x: 0 }}
                                className="text-5xl sm:text-6xl font-extrabold font-outfit tracking-tighter uppercase"
                            >
                                {isSovereign ? 'Sovereign' : 'Hub'} <span className="text-luxury-gradient">{isSovereign ? 'Infrastructure.' : 'Operations.'}</span>
                            </motion.h1>
                            <p className="max-w-3xl text-slate-400 text-lg font-medium">
                                {isSovereign
                                    ? 'Platform-wide telemetry, multi-tenant signals, schedule control, and agentic supervision.'
                                    : 'Tenant-wide rollup for task flow, schedule control, workforce signals, and agentic intervention.'}
                            </p>
                        </div>
                        <div className="flex items-center gap-3">
                            <button
                                onClick={() => fetchDashboardRollup()}
                                className="h-12 rounded-xl border border-white/[0.1] bg-white/[0.03] px-5 text-[10px] font-black uppercase tracking-[0.2em] text-slate-300 transition-all hover:border-primary/30 hover:bg-primary/10 hover:text-primary"
                            >
                                Refresh
                            </button>
                        </div>
                    </div>

                    <motion.section
                        initial={{ opacity: 0, y: 12 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="relative overflow-hidden rounded-[2rem] border border-primary/25 bg-primary/[0.06] p-6 sm:p-8 shadow-[0_30px_80px_-45px_rgba(0,225,255,0.55)]"
                    >
                        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-8">
                            <div className="flex items-start gap-5">
                                <div className={cn(
                                    'flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border',
                                    hubSummary.totalAttention > 0
                                        ? 'border-amber-500/30 bg-amber-500/10 text-amber-400'
                                        : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400',
                                )}>
                                    {hubSummary.totalAttention > 0 ? <AlertTriangle className="h-7 w-7" /> : <CheckCircle2 className="h-7 w-7" />}
                                </div>
                                <div>
                                    <div className="text-[10px] font-black uppercase tracking-[0.28em] text-slate-500">Attention</div>
                                    <div className="mt-2 text-4xl sm:text-5xl font-black font-outfit tracking-tighter text-slate-100">
                                        {isHubRollupLoading ? 'Syncing' : hubSummary.totalAttention}
                                    </div>
                                    <p className="mt-2 max-w-2xl text-sm font-medium leading-relaxed text-slate-400">
                                        {hubSummary.totalAttention > 0
                                            ? 'Exceptions are waiting across tasks, Audit Queue, agentic sessions, workforce, or notifications.'
                                            : 'No tenant-wide intervention signals are currently open.'}
                                    </p>
                                </div>
                            </div>

                            <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
                                {hubSummary.attentionItems.map((item) => (
                                    <button
                                        key={item.label}
                                        onClick={() => navigate(item.path)}
                                        className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-4 text-left transition-all hover:border-primary/30 hover:bg-white/[0.06]"
                                    >
                                        <div className={cn('text-2xl font-black font-outfit tracking-tight', item.tone)}>{item.value}</div>
                                        <div className="mt-2 text-[9px] font-black uppercase tracking-[0.18em] text-slate-400">{item.label}</div>
                                    </button>
                                ))}
                            </div>
                        </div>
                    </motion.section>

                    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                        {hubRollupCards.map((card) => (
                            <button
                                key={card.label}
                                onClick={() => navigate(card.path)}
                                className="group glass-card min-h-[138px] border-white/[0.05] bg-white/[0.018] p-5 text-left transition-all duration-300 hover:-translate-y-1 hover:border-primary/25 hover:bg-white/[0.035]"
                            >
                                <div className="flex items-start justify-between gap-4">
                                    <div className={cn('flex h-11 w-11 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.03]', card.tone)}>
                                        <card.icon className="h-5 w-5" />
                                    </div>
                                    <ArrowUpRight className="h-4 w-4 text-slate-600 transition-all group-hover:text-primary" />
                                </div>
                                <div className="mt-5">
                                    <div className="text-[10px] font-black uppercase tracking-[0.22em] text-slate-500">{card.label}</div>
                                    <div className="mt-2 text-2xl font-black font-outfit tracking-tight text-slate-100">{card.value}</div>
                                    <div className="mt-1 text-xs font-medium text-slate-500">{card.detail}</div>
                                </div>
                            </button>
                        ))}
                    </div>

                    {hubRollup.unavailable.length > 0 && (
                        <div className="rounded-xl border border-amber-500/20 bg-amber-500/10 px-4 py-3 text-xs font-bold text-amber-300">
                            Partial rollup: {hubRollup.unavailable.join(', ')} could not be loaded.
                        </div>
                    )}

                    {/* Supervision aggregate — live counters from event bus */}
                    <div className="glass-card bg-[#030612]/40 p-6 sm:p-8 border-white/[0.04]">
                        <div className="flex items-center justify-between gap-4 mb-6">
                            <div>
                                <h3 className="text-2xl font-bold font-outfit tracking-tight">Agent <span className="text-primary">Supervision.</span></h3>
                                <p className="text-[10px] text-slate-500 font-bold uppercase tracking-[0.2em] mt-1">Live aggregate · updated via event bus</p>
                            </div>
                            <div className="flex items-center gap-2">
                                <span className="relative flex h-2 w-2">
                                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-75" />
                                    <span className="relative inline-flex rounded-full h-2 w-2 bg-primary" />
                                </span>
                                <span className="text-[9px] font-black uppercase tracking-widest text-primary">Live</span>
                            </div>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-4">
                            {[
                                { label: 'Running Sessions', value: supervisionMetrics.runningSessions, tone: 'text-primary' },
                                { label: 'Active Agents', value: supervisionMetrics.activeAgents, tone: 'text-success' },
                                { label: 'Failed Sessions', value: supervisionMetrics.failedSessions, tone: supervisionMetrics.failedSessions > 0 ? 'text-rose-400' : 'text-slate-400' },
                                { label: 'Stalled Workflows', value: supervisionMetrics.stalledWorkflows, tone: supervisionMetrics.stalledWorkflows > 0 ? 'text-amber-400' : 'text-slate-400' },
                                { label: 'Queue Depth', value: supervisionMetrics.queueDepth, tone: supervisionMetrics.queueDepth > 10 ? 'text-amber-400' : 'text-slate-400' },
                            ].map((counter) => (
                                <div key={counter.label} className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4">
                                    <div className="text-[9px] font-black uppercase tracking-[0.22em] text-slate-500">{counter.label}</div>
                                    <div className={cn('mt-3 text-3xl font-black font-outfit tracking-tight', counter.tone)}>{counter.value}</div>
                                </div>
                            ))}
                        </div>
                    </div>

                    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
                        <div className="glass-card xl:col-span-7 bg-[#030612]/40 p-6 sm:p-8 border-white/[0.04]">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5 mb-8">
                                <div>
                                    <h3 className="text-2xl font-bold font-outfit tracking-tight">Task <span className="text-primary">Flow.</span></h3>
                                    <p className="text-[10px] text-slate-500 font-bold uppercase tracking-[0.2em] mt-1">Target vs achievement</p>
                                </div>
                                <div className="flex items-center gap-5">
                                    <div className="flex items-center gap-2">
                                        <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: 'var(--chart-axis)' }} />
                                        <span className="text-[9px] font-black uppercase tracking-widest" style={{ color: 'var(--chart-axis)' }}>Target</span>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <div className="w-2.5 h-2.5 rounded-full bg-primary" />
                                        <span className="text-[9px] font-black uppercase tracking-widest" style={{ color: 'var(--chart-axis)' }}>Achievement</span>
                                    </div>
                                </div>
                            </div>

                            <div className="h-[320px] w-full">
                                <ChartFallback fallback={
                                    <ResponsiveContainer width="100%" height="100%">
                                        <AreaChart data={metricsData}>
                                            <defs>
                                                <linearGradient id="adminColorAchievement" x1="0" y1="0" x2="0" y2="1">
                                                    <stop offset="5%" stopColor="var(--chart-primary)" stopOpacity={0.28} />
                                                    <stop offset="95%" stopColor="var(--chart-primary)" stopOpacity={0} />
                                                </linearGradient>
                                            </defs>
                                            <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                                            <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{ fill: 'var(--chart-axis)', fontSize: 10, fontWeight: 800 }} dy={10} />
                                            <YAxis axisLine={false} tickLine={false} tick={{ fill: 'var(--chart-axis)', fontSize: 10, fontWeight: 800 }} />
                                            <Tooltip contentStyle={{ backgroundColor: 'var(--tooltip-bg)', border: '1px solid var(--tooltip-border)', borderRadius: '12px', fontSize: '10px', color: 'var(--tooltip-text)' }} itemStyle={{ fontWeight: 'bold', color: 'var(--tooltip-text)' }} labelStyle={{ color: 'var(--tooltip-muted)' }} />
                                            <Area type="monotone" dataKey="target" stroke="var(--chart-axis)" strokeWidth={3} fill="transparent" strokeDasharray="5 5" />
                                            <Area type="monotone" dataKey="achievement" stroke="var(--chart-primary)" strokeWidth={4} fillOpacity={1} fill="url(#adminColorAchievement)" animationDuration={1400} />
                                        </AreaChart>
                                    </ResponsiveContainer>
                                }>
                                    <EChart
                                        style={{ height: '100%', width: '100%' }}
                                        autoResize
                                        notMerge
                                        opts={{ renderer: 'canvas' }}
                                        option={{
                                            animation: true,
                                            animationDuration: 1400,
                                            grid: { top: 16, right: 16, bottom: 32, left: 40, containLabel: true },
                                            tooltip: { ...ecTooltip(chartColors), trigger: 'axis', axisPointer: { type: 'cross', crossStyle: { color: chartColors.grid } } },
                                            xAxis: { type: 'category', data: metricsData.map((d: any) => d.date), axisLine: { show: false }, axisTick: { show: false }, axisLabel: ecAxisLabel(chartColors) },
                                            yAxis: { type: 'value', splitLine: { lineStyle: { color: chartColors.grid, type: 'dashed' } }, axisLabel: ecAxisLabel(chartColors), axisLine: { show: false }, axisTick: { show: false } },
                                            series: [
                                                {
                                                    name: 'Target',
                                                    type: 'line',
                                                    data: metricsData.map((d: any) => d.target),
                                                    smooth: true,
                                                    showSymbol: false,
                                                    lineStyle: { color: chartColors.axis, width: 2, type: 'dashed' },
                                                    areaStyle: { opacity: 0 },
                                                },
                                                {
                                                    name: 'Achievement',
                                                    type: 'line',
                                                    data: metricsData.map((d: any) => d.achievement),
                                                    smooth: true,
                                                    showSymbol: false,
                                                    lineStyle: { color: chartColors.primary, width: 3 },
                                                    areaStyle: { color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: withAlpha(chartColors.primary, 0.28) }, { offset: 1, color: withAlpha(chartColors.primary, 0) }] } },
                                                    emphasis: { focus: 'series' },
                                                },
                                            ],
                                        }}
                                    />
                                </ChartFallback>
                            </div>
                        </div>

                        <div className="glass-card xl:col-span-5 bg-[#030612]/40 p-6 sm:p-8 border-white/[0.04]">
                            <div className="mb-8 flex items-center justify-between">
                                <div>
                                    <h3 className="text-2xl font-bold font-outfit tracking-tight">Intervention <span className="text-primary">Queue.</span></h3>
                                    <p className="text-[10px] text-slate-500 font-bold uppercase tracking-[0.2em] mt-1">Only items that need action</p>
                                </div>
                                <Bell className="h-5 w-5 text-primary" />
                            </div>

                            <div className="space-y-3">
                                {hubSummary.attentionItems.filter((item) => item.value > 0).length ? (
                                    hubSummary.attentionItems.filter((item) => item.value > 0).map((item) => (
                                        <button
                                            key={item.label}
                                            onClick={() => navigate(item.path)}
                                            className="flex w-full items-center justify-between gap-4 rounded-xl border border-white/[0.08] bg-white/[0.03] p-4 text-left transition-all hover:border-primary/25 hover:bg-white/[0.055]"
                                        >
                                            <div>
                                                <div className="text-sm font-black text-slate-100">{item.label}</div>
                                                <div className="mt-1 text-xs text-slate-500">{item.detail}</div>
                                            </div>
                                            <div className={cn('text-2xl font-black font-outfit', item.tone)}>{item.value}</div>
                                        </button>
                                    ))
                                ) : (
                                    <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-6 text-center">
                                        <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-400" />
                                        <div className="mt-3 text-sm font-black text-slate-100">No open interventions</div>
                                        <div className="mt-1 text-xs text-slate-500">The Hub is clear across tracked surfaces.</div>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>

                    <div className="glass-card bg-[#030612]/40 p-6 sm:p-8 border-white/[0.04]">
                        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
                            <div className="flex items-start gap-4">
                                <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-primary/20 bg-primary/10 text-primary">
                                    <Repeat className="h-5 w-5" />
                                </div>
                                <div>
                                    <h3 className="text-2xl font-bold font-outfit tracking-tight">Hub Schedule <span className="text-primary">Control.</span></h3>
                                    <p className="mt-1 text-sm text-slate-500">
                                        {hubRollup.schedules.length} schedules, {hubSummary.scheduleTasks} provisioned tasks, and SLA propagation from one control surface.
                                    </p>
                                </div>
                            </div>

                            <input
                                ref={scheduleFileRef}
                                type="file"
                                accept=".xlsx,.xls"
                                className="hidden"
                                onChange={handleScheduleImportFile}
                            />

                            <div className="flex flex-col sm:flex-row gap-3">
                                <button
                                    onClick={() => scheduleFileRef.current?.click()}
                                    disabled={isImportingSchedule}
                                    className="h-12 rounded-xl border border-white/[0.12] bg-white/[0.03] px-5 text-slate-300 font-black text-xs uppercase tracking-widest flex items-center justify-center gap-2 hover:bg-white/[0.07] hover:text-white transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
                                >
                                    <Upload className="w-4 h-4" />
                                    {isImportingSchedule ? 'Importing...' : 'Import Schedules'}
                                </button>
                                <button
                                    onClick={() => setIsSchedulerOpen(true)}
                                    className="btn-luxury h-12 rounded-xl px-6 flex items-center justify-center gap-3"
                                >
                                    <CalendarPlus className="w-4 h-4" />
                                    <span className="font-bold uppercase tracking-widest text-xs">Propagate SLA Tasks</span>
                                </button>
                            </div>
                        </div>

                        {(lastPropagationCount !== null || successMessage || scheduleImportError || scheduleImportSummary) && (
                            <div className="mt-6 grid gap-3">
                                {(lastPropagationCount !== null || successMessage) && (
                                    <motion.div initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-4 text-xs font-bold text-emerald-400">
                                        {successMessage || `Propagated ${lastPropagationCount} tasks.`}
                                    </motion.div>
                                )}
                                {scheduleImportError && (
                                    <div className="flex items-center gap-2 rounded-xl border border-rose-500/20 bg-rose-500/10 p-4 text-xs font-bold text-rose-400">
                                        <XCircle className="h-4 w-4 shrink-0" />
                                        {scheduleImportError}
                                    </div>
                                )}
                                {scheduleImportSummary && (
                                    <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-4">
                                        <div className="flex flex-wrap items-center gap-4">
                                            <span className="text-[9px] font-black uppercase tracking-widest text-slate-500">Import Result</span>
                                            <span className="text-xs font-bold text-emerald-400">{scheduleImportSummary.created} schedules created</span>
                                            {scheduleImportSummary.failed > 0 && (
                                                <span className="text-xs font-bold text-rose-400">{scheduleImportSummary.failed} failed</span>
                                            )}
                                            <span className="text-[9px] text-slate-500">{scheduleImportSummary.totalTasksProvisioned} tasks provisioned</span>
                                        </div>
                                    </motion.div>
                                )}
                            </div>
                        )}
                    </div>

                    <SchedulerModal
                        isOpen={isSchedulerOpen}
                        onClose={() => setIsSchedulerOpen(false)}
                        onSuccess={(count) => {
                            setLastPropagationCount(count);
                            setSuccessMessage(`Propagated ${count} tasks to the roadmap.`);
                            fetchDashboardRollup();
                        }}
                    />
                </div>
            </Layout>
        );
    }

    return (
        <Layout>
            <div className="flex-1 min-h-0 overflow-y-auto p-4 pt-4 sm:p-6 lg:p-12 space-y-12 scrollbar-none">
                <div className="flex flex-col md:flex-row md:items-end justify-between gap-8">
                    <div className="space-y-4">
                        <motion.h1
                            initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }}
                            className="text-6xl font-extrabold font-outfit tracking-tighter"
                        >
                            {defaultDashboardTitle.lead} <span className="text-luxury-gradient">{defaultDashboardTitle.accent}</span>
                        </motion.h1>
                        <p className="text-slate-400 text-lg font-medium">{defaultDashboardTitle.subtitle}</p>
                    </div>

                    {role === 'CLIENT' && (
                        <button
                            onClick={() => {
                                setEditingSchedule(null);
                                setIsRequestOpen(true);
                            }}
                            className="btn-luxury h-16 px-10 flex items-center gap-3 group shadow-[0_20px_40px_-10px_rgba(0,225,255,0.2)]"
                        >
                            <CalendarPlus className="w-5 h-5 group-hover:rotate-12 transition-transform" />
                            <span className="font-bold uppercase tracking-widest text-xs">Raise New Request</span>
                        </button>
                    )}

                    {role === 'REVIEWER' && (
                        <button
                            onClick={() => navigate('/review-queue')}
                            className="btn-luxury h-16 px-10 flex items-center gap-3 group shadow-[0_20px_40px_-10px_rgba(0,225,255,0.2)]"
                        >
                            <ClipboardCheck className="w-5 h-5 group-hover:rotate-12 transition-transform" />
                            <span className="font-bold uppercase tracking-widest text-xs">Open Audit Queue</span>
                        </button>
                    )}
                </div>

                {/* DYNAMIC STATS */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                    {dashboardStats.map((stat) => (
                        <motion.div
                            whileHover={{ y: -8, scale: 1.02 }}
                            key={stat.label}
                            className="glass-card p-8 bg-white/[0.015] border-white/[0.04] group transition-all duration-500"
                        >
                            <div className="flex items-start justify-between mb-8">
                                <div className="w-14 h-14 rounded-2xl bg-white/[0.03] border border-white/[0.05] flex items-center justify-center group-hover:bg-white/[0.06] transition-colors">
                                    <stat.icon className={cn("w-6 h-6", stat.color)} />
                                </div>
                                <div className="text-[10px] font-black text-slate-500 uppercase tracking-[0.2em]">{stat.trend}</div>
                            </div>
                            <div className="space-y-1">
                                <div className="text-slate-500 text-xs font-bold uppercase tracking-widest">{stat.label}</div>
                                <div className="text-4xl font-extrabold font-outfit tracking-tight">{stat.value}</div>
                            </div>
                        </motion.div>
                    ))}
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-10">
                    {/* CHART SECTION */}
                    <div className={cn("glass-card bg-[#030612]/40 p-10 border-white/[0.04]", (role === 'CLIENT' || role === 'REVIEWER') ? "lg:col-span-1" : "lg:col-span-3")}>
                        <div className="flex items-center justify-between mb-10">
                            <div>
                                <h3 className="text-2xl font-bold font-outfit tracking-tight">Outcome <span className="text-primary">Analytics.</span></h3>
                                <p className="text-xs text-slate-500 font-bold uppercase tracking-widest mt-1">Target vs Achievement</p>
                            </div>
                            <div className="flex items-center gap-6">
                                <div className="flex items-center gap-2">
                                    <div className="w-3 h-3 rounded-full" style={{ backgroundColor: 'var(--chart-axis)' }} />
                                    <span className="text-[10px] font-black uppercase tracking-widest" style={{ color: 'var(--chart-axis)' }}>Target</span>
                                </div>
                                <div className="flex items-center gap-2">
                                    <div className="w-3 h-3 rounded-full bg-primary" />
                                    <span className="text-[10px] font-black uppercase tracking-widest" style={{ color: 'var(--chart-axis)' }}>Achievement</span>
                                </div>
                            </div>
                        </div>

                        <div className="h-[300px] w-full">
                            <ChartFallback fallback={
                                <ResponsiveContainer width="100%" height="100%">
                                    <AreaChart data={metricsData}>
                                        <defs>
                                            <linearGradient id="colorAchievement" x1="0" y1="0" x2="0" y2="1">
                                                <stop offset="5%" stopColor="var(--chart-primary)" stopOpacity={0.3} />
                                                <stop offset="95%" stopColor="var(--chart-primary)" stopOpacity={0} />
                                            </linearGradient>
                                        </defs>
                                        <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                                        <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{ fill: 'var(--chart-axis)', fontSize: 10, fontWeight: 800 }} dy={10} />
                                        <YAxis axisLine={false} tickLine={false} tick={{ fill: 'var(--chart-axis)', fontSize: 10, fontWeight: 800 }} />
                                        <Tooltip contentStyle={{ backgroundColor: 'var(--tooltip-bg)', border: '1px solid var(--tooltip-border)', borderRadius: '12px', fontSize: '10px', color: 'var(--tooltip-text)' }} itemStyle={{ fontWeight: 'bold', color: 'var(--tooltip-text)' }} labelStyle={{ color: 'var(--tooltip-muted)' }} />
                                        <Area type="monotone" dataKey="target" stroke="var(--chart-axis)" strokeWidth={3} fill="transparent" strokeDasharray="5 5" />
                                        <Area type="monotone" dataKey="achievement" stroke="var(--chart-primary)" strokeWidth={4} fillOpacity={1} fill="url(#colorAchievement)" animationDuration={2000} />
                                    </AreaChart>
                                </ResponsiveContainer>
                            }>
                                <EChart
                                    style={{ height: '100%', width: '100%' }}
                                    autoResize
                                    notMerge
                                    opts={{ renderer: 'canvas' }}
                                    option={{
                                        animation: true,
                                        animationDuration: 2000,
                                        grid: { top: 16, right: 16, bottom: 32, left: 40, containLabel: true },
                                        tooltip: { ...ecTooltip(chartColors), trigger: 'axis', axisPointer: { type: 'cross', crossStyle: { color: chartColors.grid } } },
                                        xAxis: { type: 'category', data: metricsData.map((d: any) => d.date), axisLine: { show: false }, axisTick: { show: false }, axisLabel: ecAxisLabel(chartColors) },
                                        yAxis: { type: 'value', splitLine: { lineStyle: { color: chartColors.grid, type: 'dashed' } }, axisLabel: ecAxisLabel(chartColors), axisLine: { show: false }, axisTick: { show: false } },
                                        series: [
                                            {
                                                name: 'Target',
                                                type: 'line',
                                                data: metricsData.map((d: any) => d.target),
                                                smooth: true,
                                                showSymbol: false,
                                                lineStyle: { color: chartColors.axis, width: 2, type: 'dashed' },
                                                areaStyle: { opacity: 0 },
                                            },
                                            {
                                                name: 'Achievement',
                                                type: 'line',
                                                data: metricsData.map((d: any) => d.achievement),
                                                smooth: true,
                                                showSymbol: false,
                                                lineStyle: { color: chartColors.primary, width: 3 },
                                                areaStyle: { color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: withAlpha(chartColors.primary, 0.30) }, { offset: 1, color: withAlpha(chartColors.primary, 0) }] } },
                                                emphasis: { focus: 'series' },
                                            },
                                        ],
                                    }}
                                />
                            </ChartFallback>
                        </div>
                    </div>

                    {/* CLIENT REQUESTS SECTION */}
                    {role === 'CLIENT' && (
                        <div className="lg:col-span-2 glass-card bg-[#030612] border-white/[0.05] p-8 flex flex-col">
                            <div className="flex items-center justify-between mb-8">
                                <div>
                                    <h3 className="text-2xl font-bold font-outfit tracking-tight">Mission <span className="text-secondary">Requests.</span></h3>
                                    <p className="text-[10px] text-slate-500 font-bold uppercase tracking-[0.2em] mt-1">Directives raised for execution</p>
                                </div>
                                <div className="w-10 h-10 rounded-xl bg-secondary/10 border border-secondary/20 flex items-center justify-center">
                                    <Repeat className="w-5 h-5 text-secondary" />
                                </div>
                            </div>

                            <DataTable
                                data={missionRequestRows}
                                columns={[
                                    {
                                        header: 'Objective',
                                        accessorKey: 'title',
                                        sortable: true,
                                        cell: (item: any) => (
                                            <div>
                                                <h4 className="font-bold text-slate-200 group-hover:text-secondary transition-colors whitespace-nowrap">{item.title}</h4>
                                                <div className="flex items-center gap-2 mt-1">
                                                    <span className={cn(
                                                        "px-2 py-0.5 rounded text-[7px] font-black uppercase tracking-widest",
                                                        item.isSchedule
                                                            ? "bg-secondary/10 text-secondary border border-secondary/20"
                                                            : "bg-primary/10 text-primary border border-primary/20"
                                                    )}>
                                                        {item.isSchedule ? 'Protocol' : 'Objective'}
                                                    </span>
                                                    {item.frequency && (
                                                        <span className="text-[10px] text-slate-500 font-bold uppercase tracking-widest">{item.frequency}</span>
                                                    )}
                                                </div>
                                            </div>
                                        )
                                    },
                                    {
                                        header: 'Metadata',
                                        accessorKey: 'type',
                                        sortable: true,
                                        cell: (item: any) => (
                                            <div className="flex items-center gap-4 text-[9px] font-black uppercase tracking-widest text-slate-500">
                                                <div className="flex items-center gap-1.5 whitespace-nowrap">
                                                    <Activity className="w-3 h-3 text-secondary" />
                                                    {item.type}
                                                </div>
                                                <div className="flex items-center gap-1.5 whitespace-nowrap">
                                                    <Shield className="w-3 h-3 text-secondary" />
                                                    P{item.priority}
                                                </div>
                                            </div>
                                        )
                                    },
                                    {
                                        header: 'Status',
                                        accessorKey: 'status',
                                        sortable: true,
                                        cell: (item: any) => (
                                            <div className="px-3 py-1 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-[8px] font-black uppercase tracking-widest text-center">
                                                {item.isSchedule ? `${item._count?.tasks || 0} Instances` : item.status}
                                            </div>
                                        )
                                    },
                                    {
                                        header: 'Actions',
                                        accessorKey: 'id',
                                        cell: (item: any) => (
                                            <div className="flex items-center justify-end gap-2">
                                                <button
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        setEditingSchedule(item);
                                                        setIsRequestOpen(true);
                                                    }}
                                                    className="p-2 rounded-xl text-slate-500 hover:text-secondary hover:bg-secondary/10 transition-all opacity-0 group-hover:opacity-100"
                                                    title="Edit Mission"
                                                >
                                                    <Edit2 className="w-4 h-4" />
                                                </button>
                                                {item.isSchedule && (
                                                    <button
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            handleRollback(item.id);
                                                        }}
                                                        className="p-2 rounded-xl text-slate-500 hover:text-rose-500 hover:bg-rose-500/10 transition-all opacity-0 group-hover:opacity-100"
                                                        title="Rollback Schedule"
                                                    >
                                                        <Trash2 className="w-4 h-4" />
                                                    </button>
                                                )}
                                            </div>
                                        )
                                    }
                                ]}
                                pageSize={5}
                                emptyMessage="No active mission records found."
                            />
                        </div>
                    )}

                    {/* REVIEWER QUEUE SECTION */}
                    {role === 'REVIEWER' && (
                        <div className="lg:col-span-2 glass-card bg-[#030612] border-white/[0.05] p-8 flex flex-col">
                            <div className="flex items-center justify-between mb-8">
                                <div>
                                    <h3 className="text-2xl font-bold font-outfit tracking-tight">Review <span className="text-primary">Queue.</span></h3>
                                    <p className="text-[10px] text-slate-500 font-bold uppercase tracking-[0.2em] mt-1">Missions awaiting quality checkpoint</p>
                                </div>
                                <button
                                    onClick={() => navigate('/review-queue')}
                                    className="px-4 py-2 rounded-xl bg-primary/10 border border-primary/30 text-primary text-xs font-black uppercase tracking-widest hover:bg-primary/20 transition-all flex items-center gap-2"
                                >
                                    <span>Batch Review</span>
                                    <ArrowUpRight className="w-3.5 h-3.5" />
                                </button>
                            </div>

                            <DataTable
                                data={tasks.filter((t: any) => t.status === 'PENDING_REVIEW' || t.status === 'REVIEW')}
                                columns={[
                                    {
                                        header: 'Mission',
                                        accessorKey: 'title',
                                        sortable: true,
                                        cell: (item: any) => (
                                            <div>
                                                <h4 className="font-bold text-slate-200 group-hover:text-primary transition-colors whitespace-nowrap">{item.title}</h4>
                                                <div className="flex items-center gap-2 mt-1">
                                                    <span className="px-2 py-0.5 rounded text-[7px] font-black uppercase tracking-widest bg-primary/10 text-primary border border-primary/20">
                                                        {item.type || 'Mission'}
                                                    </span>
                                                    {item.assignee && (
                                                        <span className="text-[10px] text-slate-400 font-medium">
                                                            by {item.assignee.firstName} {item.assignee.lastName}
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                        )
                                    },
                                    {
                                        header: 'Priority',
                                        accessorKey: 'priority',
                                        sortable: true,
                                        cell: (item: any) => (
                                            <span className="px-2 py-0.5 rounded text-[8px] font-black uppercase tracking-widest border border-white/10 bg-white/[0.03] text-slate-300">
                                                P{item.priority || 'MED'}
                                            </span>
                                        )
                                    },
                                    {
                                        header: 'Status',
                                        accessorKey: 'status',
                                        cell: () => (
                                            <div className="px-3 py-1 rounded-full bg-amber-500/10 text-amber-400 border border-amber-500/20 text-[8px] font-black uppercase tracking-widest text-center">
                                                Pending Review
                                            </div>
                                        )
                                    },
                                    {
                                        header: 'Action',
                                        accessorKey: 'id',
                                        cell: (item: any) => (
                                            <button
                                                onClick={() => navigate(`/tasks/${item.id}`)}
                                                className="px-3 py-1.5 rounded-xl bg-primary/10 border border-primary/30 text-primary text-[10px] font-black uppercase tracking-wider hover:bg-primary/20 transition-all flex items-center gap-1"
                                            >
                                                <span>Review</span>
                                                <ArrowUpRight className="w-3 h-3" />
                                            </button>
                                        )
                                    }
                                ]}
                                pageSize={5}
                                emptyMessage="No missions currently awaiting review."
                            />
                        </div>
                    )}

                    {/* RECURRENCE HUB (Admin only — ADMIN has early return so this is unreachable; kept for safety) */}
                    {role === 'ADMIN' && (
                        <div className="glass-card bg-[#030612]/40 p-8 border-white/[0.04] flex flex-col justify-between h-full">
                            <div>
                                <div className="flex items-center justify-between mb-10">
                                    <h3 className="text-2xl font-bold font-outfit tracking-tight">Recurrence Hub</h3>
                                    <Repeat className="w-5 h-5 text-primary" />
                                </div>
                                <div className="space-y-4">
                                    <div className="p-5 rounded-2xl bg-primary/5 border border-primary/20">
                                        <div className="text-sm font-bold text-primary mb-1 uppercase tracking-widest text-[10px]">Hub Schedule Control</div>
                                        <div className="text-xs text-slate-400">Bulk task provision and SLA propagation system is online.</div>
                                    </div>

                                    {(lastPropagationCount !== null || successMessage) && (
                                        <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-xs font-bold">
                                            ✅ SUCCESS: {successMessage || `Propagated ${lastPropagationCount} tasks.`}
                                        </motion.div>
                                    )}

                                    {/* Schedule import results */}
                                    {scheduleImportError && (
                                        <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs font-bold flex items-center gap-2">
                                            <XCircle className="w-4 h-4 shrink-0" />
                                            {scheduleImportError}
                                        </div>
                                    )}
                                    {scheduleImportSummary && (
                                        <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="p-4 rounded-xl bg-white/[0.03] border border-white/[0.08] space-y-3">
                                            <div className="flex items-center gap-4 flex-wrap">
                                                <span className="text-[9px] font-black uppercase tracking-widest text-slate-500">Import Result</span>
                                                <span className="text-xs font-bold text-emerald-400">{scheduleImportSummary.created} schedules created</span>
                                                {scheduleImportSummary.failed > 0 && (
                                                    <span className="text-xs font-bold text-rose-400">{scheduleImportSummary.failed} failed</span>
                                                )}
                                                <span className="text-[9px] text-slate-500">{scheduleImportSummary.totalTasksProvisioned} tasks provisioned</span>
                                            </div>
                                            {scheduleImportSummary.results.filter(r => r.status === 'failed').map(r => (
                                                <div key={r.row} className="flex items-start gap-2 text-[10px] font-mono text-rose-400">
                                                    <span className="opacity-50 shrink-0">Row {r.row}</span>
                                                    <span className="text-slate-400 shrink-0 truncate max-w-[120px]">{r.title}</span>
                                                    <span className="opacity-70">{r.error}</span>
                                                </div>
                                            ))}
                                        </motion.div>
                                    )}
                                </div>
                            </div>

                            {/* Hidden file input */}
                            <input
                                ref={scheduleFileRef}
                                type="file"
                                accept=".xlsx,.xls"
                                className="hidden"
                                onChange={handleScheduleImportFile}
                            />

                            <div className="mt-8 flex flex-col gap-3">
                                <button
                                    onClick={() => scheduleFileRef.current?.click()}
                                    disabled={isImportingSchedule}
                                    className="h-12 w-full rounded-2xl border border-white/[0.12] bg-white/[0.03] text-slate-300 font-black text-xs uppercase tracking-widest flex items-center justify-center gap-2 hover:bg-white/[0.07] hover:text-white transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
                                >
                                    <Upload className="w-4 h-4" />
                                    {isImportingSchedule ? 'Importing…' : 'Import Schedules'}
                                </button>

                                <button
                                    onClick={() => setIsSchedulerOpen(true)}
                                    className="btn-luxury h-16 w-full flex items-center justify-center gap-3 group"
                                >
                                    <CalendarPlus className="w-5 h-5 group-hover:rotate-12 transition-transform" />
                                    <span className="font-bold uppercase tracking-widest text-xs">Propagate SLA Tasks</span>
                                </button>
                            </div>
                        </div>
                    )}
                </div>

                <SchedulerModal
                    isOpen={isSchedulerOpen}
                    onClose={() => setIsSchedulerOpen(false)}
                    onSuccess={(count) => {
                        setLastPropagationCount(count);
                        setSuccessMessage(`Propagated ${count} tasks to the roadmap.`);
                        fetchDashboardRollup();
                    }}
                />

                <TaskRequestModal
                    isOpen={isRequestOpen}
                    initialSchedule={editingSchedule}
                    creatorRole={user?.role}
                    creatorUserId={user?.id}
                    onClose={() => {
                        setIsRequestOpen(false);
                        setEditingSchedule(null);
                    }}
                    onSuccess={() => {
                        setSuccessMessage(editingSchedule ? 'Mission amendments propagated successfully.' : 'Mission request deployed successfully.');
                        fetchDashboardRollup();
                    }}
                />
            </div>
        </Layout>
    );
};

export default DashboardPage;
