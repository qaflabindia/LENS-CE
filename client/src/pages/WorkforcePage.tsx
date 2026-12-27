import React, { useState, useEffect, useCallback } from 'react';
import {
    Users, Activity, MapPin, AlertTriangle,
    RefreshCw, CheckCircle2, Clock, Circle, Home, Wifi,
    WifiOff, TrendingUp, Bell, ChevronDown, ChevronUp,
    Calendar, Briefcase, Sun,
} from 'lucide-react';
import { motion } from 'framer-motion';
import Layout from '../components/layout/Layout';
import api from '../lib/api';
import { useAuthStore } from '../store/authStore';
import { cn } from '../lib/utils';

// ── Types ─────────────────────────────────────────────────────────────────────

interface WorkerRow {
    id: string;
    firstName: string | null;
    lastName: string | null;
    email: string;
    role: string;
    worksiteType: string;
    lastSeenAt: string | null;
    liveness: 'ACTIVE' | 'IDLE' | 'OFFLINE';
    openTaskCount: number;
    activeTaskTitle: string | null;
}

interface PortfolioBreakdown {
    onsite: number;
    remote: number;
    hybrid: number;
    total: number;
}

interface ExceptionRow {
    taskId: string;
    taskTitle: string;
    errorType: string;
    assigneeId: string | null;
    assigneeName: string | null;
    occurredAt: string;
}

interface PerformanceRow {
    userId: string;
    firstName: string | null;
    lastName: string | null;
    email: string;
    completedCount: number;
    errorCount: number;
    type1Count: number;
    type2Count: number;
    feedbackCount: number;
    allocationPct: number;
    efficiency: number;
    onTimeRate: number | null;
    avgRating: number | null;
    disclosureIndex: number;
}

interface MyDayTask {
    taskId: string;
    title: string;
    status: string;
    priority: string;
    dueDate: string | null;
    scheduledDate: string | null;
    pickedUpAt: string | null;
    estimatedMinutes: number;
}

interface SignalRow {
    type: string;
    sent: number;
    read: number;
    unread: number;
    readRate: number;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

const LIVENESS_CONFIG = {
    ACTIVE:  { color: 'text-success', bg: 'bg-success/10', icon: <Activity className="w-3 h-3" />, label: 'Active' },
    IDLE:    { color: 'text-warning', bg: 'bg-warning/10', icon: <Clock     className="w-3 h-3" />, label: 'Idle'   },
    OFFLINE: { color: 'text-muted',   bg: 'bg-text-muted/10', icon: <WifiOff   className="w-3 h-3" />, label: 'Offline'},
};

const WORKSITE_CONFIG = {
    ONSITE: { icon: <Home  className="w-3 h-3" />, label: 'On-site' },
    REMOTE: { icon: <Wifi  className="w-3 h-3" />, label: 'Remote'  },
    HYBRID: { icon: <MapPin className="w-3 h-3" />, label: 'Hybrid' },
};

const PRIORITY_COLOR: Record<string, string> = {
    CRITICAL: 'text-danger',
    HIGH:     'text-accent',
    MEDIUM:   'text-warning',
    LOW:      'text-muted',
};

function userName(row: { firstName: string | null; lastName: string | null; email: string }) {
    return [row.firstName, row.lastName].filter(Boolean).join(' ') || row.email;
}

function relativeTime(iso: string | null): string {
    if (!iso) return '—';
    const ms = Date.now() - new Date(iso).getTime();
    const m = Math.floor(ms / 60_000);
    if (m < 2)   return 'just now';
    if (m < 60)  return `${m}m ago`;
    const h = Math.floor(m / 60);
    if (h < 24)  return `${h}h ago`;
    return `${Math.floor(h / 24)}d ago`;
}

function formatDate(iso: string | null): string {
    if (!iso) return '—';
    return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

// ── Sub-panels ────────────────────────────────────────────────────────────────

function LivenessPanel() {
    const [rows, setRows]       = useState<WorkerRow[]>([]);
    const [loading, setLoading] = useState(true);
    const [filter, setFilter]   = useState<'ALL' | 'ACTIVE' | 'IDLE' | 'OFFLINE'>('ACTIVE');

    const load = useCallback(async () => {
        setLoading(true);
        try {
            const res = await api.get('/workforce/liveness');
            setRows(res.data?.data ?? []);
        } finally { setLoading(false); }
    }, []);

    useEffect(() => { load(); }, [load]);

    const visible = filter === 'ALL' ? rows : rows.filter(r => r.liveness === filter);
    const counts  = { ACTIVE: 0, IDLE: 0, OFFLINE: 0 };
    rows.forEach(r => counts[r.liveness]++);

    return (
        <div className="space-y-4">
            {/* summary chips */}
            <div className="flex gap-3 flex-wrap">
                {(['ALL', 'ACTIVE', 'IDLE', 'OFFLINE'] as const).map(s => (
                    <button
                        key={s}
                        onClick={() => setFilter(s)}
                        className={cn(
                            'px-3 py-1 rounded-xl text-xs font-bold border transition-colors',
                            filter === s
                                ? 'premium-active-control'
                                : 'border border-text-muted/20 text-text-secondary hover:border-primary/35 hover:text-primary',
                        )}
                    >
                        {s === 'ALL' ? `All (${rows.length})` : `${LIVENESS_CONFIG[s].label} (${counts[s]})`}
                    </button>
                ))}
                <button
                    onClick={load}
                    disabled={loading}
                    className="ml-auto flex items-center gap-1 text-xs font-bold text-text-secondary hover:text-primary transition-colors"
                >
                    <RefreshCw className={cn('w-3 h-3', loading && 'animate-spin')} /> Refresh
                </button>
            </div>

            {/* table */}
            <div className="overflow-x-auto overflow-y-auto max-h-[480px] rounded-xl theme-panel">
                <table className="w-full text-sm">
                    <thead className="theme-table-head text-xs uppercase tracking-wide sticky top-0 z-10">
                        <tr>
                            <th className="px-4 py-3 text-left">Worker</th>
                            <th className="px-4 py-3 text-left">Status</th>
                            <th className="px-4 py-3 text-left">Worksite</th>
                            <th className="px-4 py-3 text-left">Last seen</th>
                            <th className="px-4 py-3 text-left">Active task</th>
                            <th className="px-4 py-3 text-right">Open tasks</th>
                        </tr>
                    </thead>
                    <tbody>
                        {loading && (
                            <tr><td colSpan={6} className="px-4 py-8 text-center text-muted">Loading…</td></tr>
                        )}
                        {!loading && visible.length === 0 && (
                            <tr><td colSpan={6} className="px-4 py-8 text-center text-muted">No workers found.</td></tr>
                        )}
                        {visible.map(w => {
                            const lc = LIVENESS_CONFIG[w.liveness];
                            const wc = WORKSITE_CONFIG[w.worksiteType as keyof typeof WORKSITE_CONFIG]
                                     ?? WORKSITE_CONFIG.ONSITE;
                            return (
                                <tr key={w.id} className="theme-row">
                                    <td className="px-4 py-3">
                                        <div className="font-medium text-text-primary">{userName(w)}</div>
                                        <div className="text-xs text-muted">{w.role}</div>
                                    </td>
                                    <td className="px-4 py-3">
                                        <span className={cn('inline-flex items-center gap-1 px-2 py-0.5 rounded-xl text-xs font-semibold', lc.bg, lc.color)}>
                                            {lc.icon} {lc.label}
                                        </span>
                                    </td>
                                    <td className="px-4 py-3">
                                        <span className="inline-flex items-center gap-1 text-xs text-text-secondary">
                                            {wc.icon} {wc.label}
                                        </span>
                                    </td>
                                    <td className="px-4 py-3 text-xs text-text-secondary">
                                        {relativeTime(w.lastSeenAt)}
                                    </td>
                                    <td className="px-4 py-3 max-w-[180px]">
                                        {w.activeTaskTitle
                                            ? <span className="text-xs text-text-primary truncate block">{w.activeTaskTitle}</span>
                                            : <span className="text-xs text-muted">—</span>
                                        }
                                    </td>
                                    <td className="px-4 py-3 text-right">
                                        <span className={cn('text-sm font-semibold', w.openTaskCount > 0 ? 'text-text-primary' : 'text-muted')}>
                                            {w.openTaskCount}
                                        </span>
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

function PerformancePanel() {
    const [rows, setRows]       = useState<PerformanceRow[]>([]);
    const [loading, setLoading] = useState(true);
    const [sortKey, setSortKey] = useState<'efficiency' | 'completedCount' | 'errorCount' | 'onTimeRate' | 'avgRating' | 'disclosureIndex'>('efficiency');
    const [asc, setAsc]         = useState(false);

    useEffect(() => {
        api.get('/workforce/performance')
            .then(r => setRows(r.data?.data ?? []))
            .finally(() => setLoading(false));
    }, []);

    const sorted = [...rows].sort((a, b) => {
        const av = a[sortKey] ?? -1;
        const bv = b[sortKey] ?? -1;
        const diff = (av as number) - (bv as number);
        return asc ? diff : -diff;
    });

    const toggle = (key: typeof sortKey) => {
        if (sortKey === key) setAsc(v => !v);
        else { setSortKey(key); setAsc(false); }
    };
    const SortIcon = ({ k }: { k: typeof sortKey }) =>
        sortKey === k ? (asc ? <ChevronUp className="w-3 h-3 inline" /> : <ChevronDown className="w-3 h-3 inline" />) : null;

    return (
        <div className="space-y-4">
            <p className="text-xs text-muted">Rolling 30-day window · Efficiency = completed ÷ (completed + errors) · Disclosure Index = Type 1 ÷ total errors</p>
            <div className="overflow-x-auto overflow-y-auto max-h-[480px] rounded-xl theme-panel">
                <table className="w-full text-sm">
                    <thead className="theme-table-head text-xs uppercase tracking-wide sticky top-0 z-10">
                        <tr>
                            <th className="px-4 py-3 text-left">Worker</th>
                            <th className="px-4 py-3 text-right cursor-pointer select-none" onClick={() => toggle('completedCount')}>
                                Done <SortIcon k="completedCount" />
                            </th>
                            <th className="px-4 py-3 text-right cursor-pointer select-none" onClick={() => toggle('onTimeRate')}>
                                On-Time <SortIcon k="onTimeRate" />
                            </th>
                            <th className="px-4 py-3 text-right cursor-pointer select-none" onClick={() => toggle('avgRating')}>
                                CSAT ★ <SortIcon k="avgRating" />
                            </th>
                            <th className="px-4 py-3 text-right cursor-pointer select-none" onClick={() => toggle('errorCount')}>
                                Errors <SortIcon k="errorCount" />
                            </th>
                            <th className="px-4 py-3 text-right text-muted" title="Type 1 (self) / Type 2 (client)">
                                T1 / T2
                            </th>
                            <th className="px-4 py-3 text-right cursor-pointer select-none" onClick={() => toggle('disclosureIndex')}>
                                Disclosure <SortIcon k="disclosureIndex" />
                            </th>
                            <th className="px-4 py-3 text-right cursor-pointer select-none" onClick={() => toggle('efficiency')}>
                                Efficiency <SortIcon k="efficiency" />
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {loading && (
                            <tr><td colSpan={8} className="px-4 py-8 text-center text-muted">Loading…</td></tr>
                        )}
                        {sorted.map(r => (
                            <tr key={r.userId} className="theme-row">
                                <td className="px-4 py-3">
                                    <div className="font-medium text-text-primary">{userName(r)}</div>
                                    <div className="text-xs text-muted">{r.email}</div>
                                </td>
                                <td className="px-4 py-3 text-right text-success font-semibold">{r.completedCount}</td>
                                <td className="px-4 py-3 text-right">
                                    {r.onTimeRate != null
                                        ? <span className={cn('font-semibold', r.onTimeRate >= 90 ? 'text-success' : r.onTimeRate >= 70 ? 'text-warning' : 'text-danger')}>{r.onTimeRate}%</span>
                                        : <span className="text-muted">—</span>
                                    }
                                </td>
                                <td className="px-4 py-3 text-right">
                                    {r.avgRating != null
                                        ? <span className="text-warning font-semibold">{r.avgRating} ★</span>
                                        : <span className="text-muted">—</span>
                                    }
                                </td>
                                <td className="px-4 py-3 text-right">
                                    <span className={r.errorCount > 0 ? 'text-danger font-semibold' : 'text-muted'}>
                                        {r.errorCount}
                                    </span>
                                </td>
                                <td className="px-4 py-3 text-right text-text-secondary text-xs">
                                    <span className="text-success">{r.type1Count}</span>
                                    <span className="text-muted mx-1">/</span>
                                    <span className={r.type2Count > 0 ? 'text-danger' : 'text-muted'}>{r.type2Count}</span>
                                </td>
                                <td className="px-4 py-3 text-right">
                                    <span className={cn(
                                        'font-semibold',
                                        r.disclosureIndex >= 80 ? 'text-warning'
                                        : r.disclosureIndex >= 50 ? 'text-warning'
                                        : 'text-danger',
                                    )}>
                                        {r.disclosureIndex}%
                                    </span>
                                </td>
                                <td className="px-4 py-3 text-right">
                                    <span className={cn(
                                        'font-semibold',
                                        r.efficiency >= 90 ? 'text-success'
                                        : r.efficiency >= 70 ? 'text-warning'
                                        : 'text-danger',
                                    )}>
                                        {r.efficiency}%
                                    </span>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

function PortfolioPanel() {
    const [portfolio, setPortfolio] = useState<PortfolioBreakdown | null>(null);
    const [signals,   setSignals]   = useState<SignalRow[]>([]);
    const [loading,   setLoading]   = useState(true);

    useEffect(() => {
        Promise.all([
            api.get('/workforce/portfolio'),
            api.get('/workforce/notification-signals'),
        ]).then(([p, s]) => {
            setPortfolio(p.data?.data ?? null);
            setSignals(s.data?.data ?? []);
        }).finally(() => setLoading(false));
    }, []);

    if (loading) return <div className="text-center py-16 text-muted">Loading…</div>;

    const segments = portfolio ? [
        { key: 'onsite', label: 'On-site', count: portfolio.onsite, color: 'bg-warning', text: 'text-warning' },
        { key: 'remote', label: 'Remote',  count: portfolio.remote, color: 'bg-info',    text: 'text-info'    },
        { key: 'hybrid', label: 'Hybrid',  count: portfolio.hybrid, color: 'bg-secondary', text: 'text-secondary' },
    ] : [];

    return (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Worksite distribution */}
            <div className="theme-panel rounded-xl p-5 space-y-4">
                <h3 className="text-sm font-semibold text-text-primary flex items-center gap-2">
                    <MapPin className="w-4 h-4 text-warning" /> Hybrid Workforce Portfolio
                </h3>
                {portfolio && (
                    <>
                        {/* bar */}
                        <div className="flex h-4 rounded-xl overflow-hidden gap-0.5">
                            {segments.map(s => (
                                portfolio.total > 0 && (
                                    <div
                                        key={s.key}
                                        className={cn(s.color, 'transition-all')}
                                        style={{ width: `${(s.count / portfolio.total) * 100}%` }}
                                    />
                                )
                            ))}
                        </div>
                        {/* legend */}
                        <div className="grid grid-cols-3 gap-3">
                            {segments.map(s => (
                                <div key={s.key} className="text-center">
                                    <div className={cn('text-2xl font-bold', s.text)}>{s.count}</div>
                                    <div className="text-xs text-muted">{s.label}</div>
                                    <div className="text-xs text-muted">
                                        {portfolio.total > 0 ? Math.round((s.count / portfolio.total) * 100) : 0}%
                                    </div>
                                </div>
                            ))}
                        </div>
                        <div className="text-xs text-muted text-center">{portfolio.total} active workers total</div>
                    </>
                )}
            </div>

            {/* Notification signal matrix */}
            <div className="theme-panel rounded-xl p-5 space-y-3">
                <h3 className="text-sm font-semibold text-text-primary flex items-center gap-2">
                    <Bell className="w-4 h-4 text-warning" /> Notification Signal Matrix
                    <span className="ml-auto text-xs text-muted font-normal">last 30 days</span>
                </h3>
                {signals.length === 0 && (
                    <p className="text-xs text-muted py-4 text-center">No signal data yet.</p>
                )}
                <div className="space-y-2">
                    {signals.map(s => (
                        <div key={s.type} className="flex items-center gap-3">
                            <span className="text-xs text-text-secondary w-40 truncate">{s.type.replace(/_/g, ' ')}</span>
                            <div className="flex-1 h-2 theme-track rounded-xl overflow-hidden">
                                <div
                                    className="h-full bg-warning rounded-xl transition-all"
                                    style={{ width: `${s.readRate}%` }}
                                />
                            </div>
                            <span className="text-xs text-text-secondary w-12 text-right">{s.readRate}% read</span>
                            <span className="text-xs text-muted w-14 text-right">{s.sent} sent</span>
                        </div>
                    ))}
                </div>
            </div>
        </div>
    );
}

function ExceptionsPanel() {
    const [rows,    setRows]    = useState<ExceptionRow[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        api.get('/workforce/exceptions?limit=50')
            .then(r => setRows(r.data?.data ?? []))
            .finally(() => setLoading(false));
    }, []);

    return (
        <div className="space-y-4">
            <p className="text-xs text-muted">Missions flagged with an error type — supervisory review candidates.</p>
            <div className="overflow-x-auto overflow-y-auto max-h-[480px] rounded-xl theme-panel">
                <table className="w-full text-sm">
                    <thead className="theme-table-head text-xs uppercase tracking-wide sticky top-0 z-10">
                        <tr>
                            <th className="px-4 py-3 text-left">Mission</th>
                            <th className="px-4 py-3 text-left">Error type</th>
                            <th className="px-4 py-3 text-left">Assignee</th>
                            <th className="px-4 py-3 text-left">Occurred</th>
                        </tr>
                    </thead>
                    <tbody>
                        {loading && (
                            <tr><td colSpan={4} className="px-4 py-8 text-center text-muted">Loading…</td></tr>
                        )}
                        {!loading && rows.length === 0 && (
                            <tr><td colSpan={4} className="px-4 py-8 text-center text-muted">No exceptions recorded.</td></tr>
                        )}
                        {rows.map(r => (
                            <tr key={r.taskId} className="theme-row">
                                <td className="px-4 py-3 max-w-[220px]">
                                    <span className="text-text-primary text-xs line-clamp-2">{r.taskTitle}</span>
                                </td>
                                <td className="px-4 py-3">
                                    <span className={cn(
                                        'inline-flex items-center gap-1 px-2 py-0.5 rounded-xl text-xs font-semibold',
                                        r.errorType === 'CLIENT_REPORTED'
                                            ? 'bg-danger/10 text-danger'
                                            : 'bg-warning/10 text-warning',
                                    )}>
                                        <AlertTriangle className="w-3 h-3" />
                                        {r.errorType.replace(/_/g, ' ')}
                                    </span>
                                </td>
                                <td className="px-4 py-3 text-xs text-text-secondary">
                                    {r.assigneeName ?? '—'}
                                </td>
                                <td className="px-4 py-3 text-xs text-text-secondary">
                                    {relativeTime(r.occurredAt)}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

function MyDayPanel({ userId }: { userId: string }) {
    const [tasks,   setTasks]   = useState<MyDayTask[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        api.get('/workforce/my-day')
            .then(r => setTasks(r.data?.data ?? []))
            .finally(() => setLoading(false));
    }, [userId]);

    const totalMinutes = tasks.reduce((s, t) => s + t.estimatedMinutes, 0);

    return (
        <div className="space-y-4">
            <div className="flex items-center gap-3">
                <div className="bg-warning/10 border border-warning/20 rounded-xl px-3 py-1.5 text-xs font-bold text-warning">
                    <Clock className="w-3 h-3 inline mr-1" />
                    Est. {Math.floor(totalMinutes / 60)}h {totalMinutes % 60}m today
                </div>
                <span className="text-xs text-muted">{tasks.length} task{tasks.length !== 1 ? 's' : ''} scheduled</span>
            </div>

            {loading && <div className="text-center py-12 text-muted">Loading…</div>}
            {!loading && tasks.length === 0 && (
                <div className="text-center py-16 text-muted">
                    <CheckCircle2 className="w-8 h-8 mx-auto mb-2 text-success/50" />
                    Nothing scheduled for today.
                </div>
            )}
            <div className="space-y-2">
                {tasks.map(t => (
                    <motion.div
                        key={t.taskId}
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="theme-panel rounded-xl px-4 py-3 flex items-start gap-3"
                    >
                        <div className={cn('mt-0.5', PRIORITY_COLOR[t.priority] ?? 'text-muted')}>
                            <Circle className="w-3 h-3 fill-current" />
                        </div>
                        <div className="flex-1 min-w-0">
                            <div className="text-sm font-medium text-text-primary truncate">{t.title}</div>
                            <div className="flex items-center gap-3 mt-1 text-xs text-muted">
                                <span>{t.status.replace(/_/g, ' ')}</span>
                                {t.dueDate && <span><Calendar className="w-3 h-3 inline mr-0.5" />Due {formatDate(t.dueDate)}</span>}
                                {t.pickedUpAt && <span><Activity className="w-3 h-3 inline mr-0.5" />Picked up {relativeTime(t.pickedUpAt)}</span>}
                            </div>
                        </div>
                        <span className="text-xs text-muted shrink-0">{t.estimatedMinutes}m</span>
                    </motion.div>
                ))}
            </div>
        </div>
    );
}

// ── Main Page ─────────────────────────────────────────────────────────────────

type Tab = 'liveness' | 'performance' | 'portfolio' | 'exceptions' | 'my-day';

const TABS: { id: Tab; label: string; icon: React.ReactNode; adminOnly: boolean }[] = [
    { id: 'liveness',    label: 'Liveness',    icon: <Activity  className="w-4 h-4" />, adminOnly: false },
    { id: 'performance', label: 'Performance', icon: <TrendingUp className="w-4 h-4" />, adminOnly: true  },
    { id: 'portfolio',   label: 'Portfolio',   icon: <Briefcase className="w-4 h-4" />, adminOnly: true  },
    { id: 'exceptions',  label: 'Exceptions',  icon: <AlertTriangle className="w-4 h-4" />, adminOnly: true  },
    { id: 'my-day',      label: 'My Day',      icon: <Sun       className="w-4 h-4" />, adminOnly: false },
];

export default function WorkforcePage() {
    const { user } = useAuthStore();
    const isAdmin  = user?.role === 'ADMIN';
    const [tab, setTab] = useState<Tab>(isAdmin ? 'liveness' : 'my-day');

    const visibleTabs = TABS.filter(t => !t.adminOnly || isAdmin);

    return (
        <Layout>
            <div className="p-6 max-w-6xl mx-auto space-y-6">
                {/* Header */}
                <div className="flex items-center justify-between">
                    <div>
                        <h1 className="text-xl font-bold text-text-primary flex items-center gap-2">
                            <Users className="w-5 h-5 text-warning" /> Workforce
                        </h1>
                        <p className="text-sm text-text-secondary mt-0.5">
                            Liveness, performance, and exception tracking across all workers.
                        </p>
                    </div>
                </div>

                {/* Tab bar */}
                <div className="flex gap-1 theme-panel rounded-xl p-1 w-fit">
                    {visibleTabs.map(t => (
                        <button
                            key={t.id}
                            onClick={() => setTab(t.id)}
                            className={cn(
                                'flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold transition-all',
                                tab === t.id
                                    ? 'premium-active-control'
                                    : 'text-text-secondary hover:text-primary hover:bg-surface-muted/60',
                            )}
                        >
                            {t.icon} {t.label}
                        </button>
                    ))}
                </div>

                {/* Panel */}
                <motion.div
                    key={tab}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.15 }}
                >
                    {tab === 'liveness'    && <LivenessPanel />}
                    {tab === 'performance' && <PerformancePanel />}
                    {tab === 'portfolio'   && <PortfolioPanel />}
                    {tab === 'exceptions'  && <ExceptionsPanel />}
                    {tab === 'my-day'      && <MyDayPanel userId={user?.id ?? ''} />}
                </motion.div>
            </div>
        </Layout>
    );
}
