import React, { useState, useEffect, useCallback } from 'react';
import { motion } from 'framer-motion';
import {
    BarChart3,
    Download,
    TrendingUp,
    PieChart,
    Target,
    Activity,
    Clock,
    Star,
    ShieldCheck,
    CheckCircle2,
    AlertTriangle,
    Eye,
    Users,
    Filter,
    ChevronDown,
} from 'lucide-react';
import {
    BarChart,
    Bar,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ResponsiveContainer,
    Cell,
    PieChart as RePieChart,
    Pie,
    LineChart,
    Line,
    Legend,
} from 'recharts';
import ReactECharts from 'echarts-for-react';
import { ChartFallback } from '../components/charts/ChartFallback';
import { useChartTheme, ecTooltip, ecAxisLabel, withAlpha } from '../hooks/useChartTheme';
import api from '../lib/api';
import Layout from '../components/layout/Layout';
import Skeleton from '../components/ui/Skeleton';

type PeriodValue = 'today' | 7 | 30 | 90 | 'custom';

const PERIODS: Array<{ label: string; value: PeriodValue }> = [
    { label: 'Today', value: 'today' },
    { label: '7D', value: 7 },
    { label: '30D', value: 30 },
    { label: '90D', value: 90 },
    { label: 'Custom', value: 'custom' },
];

const TASK_TYPES = ['ALL', 'SLA', 'ADHOC', 'PROJECT', 'CALL', 'MEETING', 'TRAINING', 'DOWNTIME'];
const TASK_STATUSES = ['ALL', 'PENDING', 'IN_PROGRESS', 'PENDING_REVIEW', 'ON_HOLD', 'COMPLETED', 'CANCELLED'];
const AUTHORITY_MODES = ['ALL', 'DEFAULT', 'SUPERVISED', 'AUTONOMOUS'];
const STATUS_COLORS: Record<string, string> = {
    COMPLETED: 'var(--chart-success)',
    PENDING: 'var(--chart-info)',
    IN_PROGRESS: 'var(--chart-primary)',
    REVIEW: 'var(--chart-warning)',
    PENDING_REVIEW: 'var(--chart-accent)',
    ON_HOLD: 'var(--chart-warning)',
    CANCELLED: 'var(--chart-muted)',
};

const CSAT_COLORS: Record<number, string> = {
    1: 'var(--chart-danger)',
    2: 'var(--chart-accent)',
    3: 'var(--chart-warning)',
    4: 'var(--chart-success)',
    5: 'var(--chart-info)',
};

type TaskBucket = 'SLA' | 'ADHOC' | 'PROJECT' | 'CALL' | 'MEETING' | 'TRAINING' | 'DOWNTIME';

// Same dedicated categorical palette as STATUS_COLORS, and kept in the same order iOS
// uses for this exact chart — `--color-info` duplicates `--color-primary` in dark mode,
// so ADHOC and PROJECT previously rendered as the same color.
const BUCKET_COLORS: Record<TaskBucket, string> = {
    SLA:      'var(--chart-cat-gold)',
    ADHOC:    'var(--chart-cat-cyan)',
    PROJECT:  'var(--chart-cat-indigo)',
    CALL:     'var(--chart-cat-teal)',
    MEETING:  'var(--chart-cat-rose)',
    TRAINING: 'var(--chart-cat-purple)',
    DOWNTIME: 'var(--chart-cat-grey)',
};

type AssigneePerformanceRow = {
    userId: string;
    name: string;
    email: string;
    totalCompleted: number;
    totalHours: number;
    bucketHours: Record<TaskBucket, number>;
    volume: {
        total: number;
        human: number;
        autonomous: number;
    };
    sla: {
        greenHours: number;
        amberHours: number;
        redHours: number;
        onTimeTasks: number;
        breachedTasks: number;
        totalWithDue: number;
        slaTotal: number;
        slaHuman: number;
        slaAutonomous: number;
    };
    quality: {
        errorFreeTasks: number;
        type1Tasks: number;
        type2Tasks: number;
        greenQty: number;
        amberQty: number;
        redQty: number;
    };
    csat: {
        averageRating: number | null;
        ratedCount: number;
        totalCompleted: number;
        distribution: Array<{ rating: number | 'UNRATED'; count: number; percentOfTotal: number }>;
    };
};

type PartialAssigneePerformanceRow = Partial<Omit<AssigneePerformanceRow, 'bucketHours' | 'volume' | 'sla' | 'quality' | 'csat'>> & {
    bucketHours?: Partial<Record<TaskBucket, number>>;
    volume?: Partial<AssigneePerformanceRow['volume']>;
    sla?: Partial<AssigneePerformanceRow['sla']>;
    quality?: Partial<AssigneePerformanceRow['quality']>;
    csat?: Partial<AssigneePerformanceRow['csat']>;
};

type EfficiencyRow = {
    userId?: string;
    name: string;
    email?: string;
    standard: number;
    actual: number;
    aiSaved: number;
};

type ClientPortfolio = {
    periodDays: number;
    occurrenceCount: number;
    totalTasks: number;
    totalAssigned: number;
    assignedPercent: number;
    stageBreakdown: Array<{ key: string; label: string; count: number; percent: number }>;
    statusBreakdown: Array<{ key: string; label: string; count: number; percent: number }>;
    assigneeSummary: Array<{
        userId: string;
        name: string;
        email: string;
        taskCount: number;
        hours: number;
        percentOfTasks: number;
    }>;
};

type ProductivityHeatmapDay = {
    date: string;
    completed: number;
    hours: number;
    ratingAvg: number | null;
    ratedCount: number;
    type1Tasks: number;
    type2Tasks: number;
    errorFreeTasks: number;
    signal: 'green' | 'amber' | 'red' | 'empty';
    source: 'rating' | 'quality' | 'none';
    topTask?: string | null;
};

type InsightFilters = {
    type: string;
    status: string;
    authorityMode: string;
    projectId: string;
    teamId: string;
};

const BUCKET_LABELS: Array<{ key: TaskBucket; label: string }> = [
    { key: 'SLA', label: 'SLA' },
    { key: 'ADHOC', label: 'Adhoc' },
    { key: 'PROJECT', label: 'Project' },
    { key: 'CALL', label: 'Calls' },
    { key: 'MEETING', label: 'Meetings' },
    { key: 'TRAINING', label: 'L&D' },
    { key: 'DOWNTIME', label: 'Down Time' },
];

const finiteNumber = (value: unknown, fallback = 0) => {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : fallback;
};

const normalizeAssigneePerformanceRow = (row: PartialAssigneePerformanceRow | null | undefined, index: number): AssigneePerformanceRow => {
    const source = row ?? {};
    const bucketSource = source.bucketHours ?? {};
    const volumeSource = source.volume ?? {};
    const slaSource = source.sla ?? {};
    const qualitySource = source.quality ?? {};
    const csatSource = source.csat ?? {};
    const csatDistribution = Array.isArray(csatSource.distribution) ? csatSource.distribution : [];
    const totalCompleted = finiteNumber(source.totalCompleted);
    const fallbackAutonomous = finiteNumber(slaSource.slaAutonomous);
    const volumeTotal = finiteNumber(volumeSource.total, totalCompleted);
    const volumeAutonomous = finiteNumber(volumeSource.autonomous, fallbackAutonomous);

    return {
        userId: source.userId ?? `UNKNOWN_${index}`,
        name: source.name || source.email || 'Unassigned',
        email: source.email ?? '',
        totalCompleted,
        totalHours: finiteNumber(source.totalHours),
        bucketHours: {
            SLA: finiteNumber(bucketSource.SLA),
            ADHOC: finiteNumber(bucketSource.ADHOC),
            PROJECT: finiteNumber(bucketSource.PROJECT),
            CALL: finiteNumber(bucketSource.CALL),
            MEETING: finiteNumber(bucketSource.MEETING),
            TRAINING: finiteNumber(bucketSource.TRAINING),
            DOWNTIME: finiteNumber(bucketSource.DOWNTIME),
        },
        volume: {
            total: volumeTotal,
            human: finiteNumber(volumeSource.human, Math.max(volumeTotal - volumeAutonomous, 0)),
            autonomous: volumeAutonomous,
        },
        sla: {
            greenHours: finiteNumber(slaSource.greenHours),
            amberHours: finiteNumber(slaSource.amberHours),
            redHours: finiteNumber(slaSource.redHours),
            onTimeTasks: finiteNumber(slaSource.onTimeTasks),
            breachedTasks: finiteNumber(slaSource.breachedTasks),
            totalWithDue: finiteNumber(slaSource.totalWithDue),
            slaTotal: finiteNumber(slaSource.slaTotal),
            slaHuman: finiteNumber(slaSource.slaHuman),
            slaAutonomous: finiteNumber(slaSource.slaAutonomous),
        },
        quality: {
            errorFreeTasks: finiteNumber(qualitySource.errorFreeTasks),
            type1Tasks: finiteNumber(qualitySource.type1Tasks),
            type2Tasks: finiteNumber(qualitySource.type2Tasks),
            greenQty: finiteNumber(qualitySource.greenQty),
            amberQty: finiteNumber(qualitySource.amberQty),
            redQty: finiteNumber(qualitySource.redQty),
        },
        csat: {
            averageRating: csatSource.averageRating == null ? null : finiteNumber(csatSource.averageRating),
            ratedCount: finiteNumber(csatSource.ratedCount),
            totalCompleted: finiteNumber(csatSource.totalCompleted),
            distribution: csatDistribution,
        },
    };
};

const formatHours  = (value: number | null | undefined) => `${Number(value ?? 0).toFixed(1)}h`;
const formatPct    = (v: number | null | undefined, decimals = 1) => v != null ? `${Number(v).toFixed(decimals)}%` : '—';
const formatRating = (v: number | null | undefined) => v != null ? `${Number(v).toFixed(2)} ★` : '—';
const titleCase = (value: string) => value.toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());
const dateInputValue = (date: Date) => date.toISOString().slice(0, 10);
const formatDayMonth = (value: unknown) => {
    const raw = String(value ?? '');
    const [datePart] = raw.split('T');
    const [year, month, day] = datePart.split('-');
    return year && month && day ? `${day.padStart(2, '0')}/${month.padStart(2, '0')}` : raw;
};
const dailyTickInterval = (count: number) => count <= 6 ? 0 : Math.max(0, Math.ceil(count / 6) - 1);

function KpiCard({
    icon: Icon,
    label,
    value,
    sub,
    color = 'primary',
}: {
    icon: React.ElementType;
    label: string;
    value: string | number;
    sub?: string;
    color?: 'primary' | 'accent' | 'green' | 'yellow';
}) {
    const colors = {
        primary: 'text-primary bg-primary/10 border-primary/20',
        accent:  'text-success bg-success/10 border-success/25',
        green:   'text-warning bg-warning/10 border-warning/20',
        yellow:  'text-warning bg-warning/10 border-warning/20',
    };
    return (
        <div className={`glass-card p-5 flex items-center gap-4 border ${colors[color]}`}>
            <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${colors[color]}`}>
                <Icon className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
                <div className="text-[10px] font-black uppercase tracking-[0.25em] text-muted mb-1 truncate">{label}</div>
                <div className="text-2xl font-extrabold font-outfit tracking-tighter leading-none truncate">{value}</div>
                {sub && <div className="text-[10px] text-muted mt-1 truncate">{sub}</div>}
            </div>
        </div>
    );
}

const InsightsPage: React.FC = () => {
    const [periodDays, setPeriodDays] = useState<PeriodValue>(30);
    const defaultCustomTo = dateInputValue(new Date());
    const defaultCustomFrom = dateInputValue(new Date(Date.now() - 29 * 24 * 60 * 60 * 1000));
    const [customRange, setCustomRange] = useState({ from: defaultCustomFrom, to: defaultCustomTo });
    const [filters, setFilters] = useState<InsightFilters>({
        type: 'ALL',
        status: 'ALL',
        authorityMode: 'ALL',
        projectId: 'ALL',
        teamId: 'ALL',
    });
    const [projects, setProjects] = useState<Array<{ id: string; name: string }>>([]);
    const [clusters, setClusters] = useState<Array<{ id: string; name: string }>>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [isExporting, setIsExporting] = useState(false);
    const [data, setData] = useState<any>(null);
    const [filtersExpanded, setFiltersExpanded] = useState(false);
    const chartColors = useChartTheme();

    const ecBucketColors: Record<TaskBucket, string> = {
        SLA:      chartColors.catGold,
        ADHOC:    chartColors.catCyan,
        PROJECT:  chartColors.catIndigo,
        CALL:     chartColors.catTeal,
        MEETING:  chartColors.catRose,
        TRAINING: chartColors.catPurple,
        DOWNTIME: chartColors.catGrey,
    };
    const statusColor = (status: string) => STATUS_COLORS[status] ?? 'var(--chart-secondary)';
    const ecStatusColor = (status: string) => ({
        COMPLETED: chartColors.success,
        PENDING: chartColors.info,
        IN_PROGRESS: chartColors.primary,
        REVIEW: chartColors.warning,
        PENDING_REVIEW: chartColors.accent,
        ON_HOLD: chartColors.warning,
        CANCELLED: chartColors.muted,
    }[status] ?? chartColors.secondary);

    const queryString = useCallback((days: PeriodValue, nextFilters: InsightFilters) => {
        const params = new URLSearchParams({ period: String(days) });
        if (days === 'custom') {
            params.set('from', customRange.from);
            params.set('to', customRange.to);
        }
        Object.entries(nextFilters).forEach(([key, value]) => {
            if (value && value !== 'ALL') {
                params.set(key, value);
            }
        });
        return params.toString();
    }, [customRange]);

    const fetchInsights = useCallback(async (days: PeriodValue, nextFilters: InsightFilters) => {
        setIsLoading(true);
        try {
            const response = await api.get(`/reports/insights?${queryString(days, nextFilters)}`);
            setData(response.data.data);
        } catch (err) {
            console.error('Failed to fetch insights');
        } finally {
            setIsLoading(false);
        }
    }, [queryString]);

    useEffect(() => {
        fetchInsights(periodDays, filters);
    }, [periodDays, filters, customRange, fetchInsights]);

    useEffect(() => {
        const loadFilterOptions = async () => {
            try {
                const [projectResponse, clusterResponse] = await Promise.allSettled([
                    api.get('/projects'),
                    api.get('/teams/mine'),
                ]);
                if (projectResponse.status === 'fulfilled') {
                    const rows = projectResponse.value.data?.data;
                    setProjects(Array.isArray(rows) ? rows.map((project: any) => ({ id: project.id, name: project.name })) : []);
                }
                if (clusterResponse.status === 'fulfilled') {
                    const rows = clusterResponse.value.data?.data;
                    setClusters(Array.isArray(rows) ? rows.map((cluster: any) => ({ id: cluster.id, name: cluster.name })) : []);
                }
            } catch {
                setProjects([]);
                setClusters([]);
            }
        };
        loadFilterOptions();
    }, []);

    const handleExportXlsx = async () => {
        setIsExporting(true);
        try {
            const response = await api.get(`/reports/export-xlsx?${queryString(periodDays, filters)}`, {
                responseType: 'blob',
            });
            const url = window.URL.createObjectURL(new Blob([response.data]));
            const a = document.createElement('a');
            a.href = url;
            const exportPeriod = periodDays === 'custom'
                ? `${customRange.from}_to_${customRange.to}`
                : periodDays === 'today'
                ? 'today'
                : `${periodDays}d`;
            a.download = `LENS_Report_${exportPeriod}_${new Date().toISOString().slice(0, 10)}.xlsx`;
            a.click();
            window.URL.revokeObjectURL(url);
        } catch (err) {
            console.error('Export failed');
        } finally {
            setIsExporting(false);
        }
    };

    const updateFilter = (key: keyof InsightFilters, value: string) => {
        setFilters((current) => ({ ...current, [key]: value }));
    };

    const clearFilters = () => setFilters({
        type: 'ALL',
        status: 'ALL',
        authorityMode: 'ALL',
        projectId: 'ALL',
        teamId: 'ALL',
    });

    const tooltipStyle = {
        contentStyle: { backgroundColor: 'var(--tooltip-bg)', border: '1px solid var(--tooltip-border)', borderRadius: '12px' },
        itemStyle: { color: 'var(--tooltip-text)', fontSize: '10px', fontWeight: 800 },
        labelStyle: { color: 'var(--tooltip-muted)', fontSize: '10px', fontWeight: 800 },
    };

    if (isLoading) {
        return (
            <Layout>
                <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar">
                    <div className="w-full max-w-[1440px] mx-auto px-4 sm:px-6 xl:px-10 py-6 xl:py-10 space-y-8 pb-24">
                        <div className="flex justify-between items-end">
                            <Skeleton className="w-80 h-16" />
                            <Skeleton className="w-48 h-16" />
                        </div>
                        <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
                            {[0,1,2,3].map(i => <Skeleton key={i} className="h-24" />)}
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                            <Skeleton className="h-[320px]" />
                            <Skeleton className="h-[320px] md:col-span-1 xl:col-span-2" />
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                            <Skeleton className="h-72 md:col-span-1 xl:col-span-2" />
                            <Skeleton className="h-72" />
                        </div>
                        <Skeleton className="h-64" />
                    </div>
                </div>
            </Layout>
        );
    }

    const sla       = data?.sla       ?? {};
    const adhoc     = data?.adhoc     ?? {};
    const project   = data?.project   ?? {};
    const total     = data?.total     ?? {};
    const csat      = data?.csat      ?? {};
    const integrity = data?.integrity ?? {};
    const tracker   = data?.tracker   ?? {};
    const scope     = data?.scope     ?? {};
    const selectedFilterCount = Object.values(filters).filter((value) => value !== 'ALL').length;
    const activeFilterCount = tracker.filterCount ?? selectedFilterCount;
    const totalTasksInWindow = tracker.totalTasksInWindow ?? 0;
    const periodLabel = data?.period?.label ?? (periodDays === 'today' ? 'Today' : `${periodDays}D`);
    const periodStart = data?.period?.since ? new Date(data.period.since).toLocaleDateString() : periodLabel;
    const periodEnd = data?.period?.until ? new Date(data.period.until).toLocaleDateString() : 'now';

    // Reusable delivery-performance card (SLA · Adhoc · Project · Total). `total`
    // is SLA + Adhoc + Project combined — the bucket counts add up to it.
    const renderDeliveryPanel = (title: string, panel: any, outerClass = 'glass-card p-6 md:p-8') => (
        <div className={outerClass}>
            <div className="flex items-center gap-3 mb-6">
                <Clock className="w-4 h-4 text-warning shrink-0" />
                <h3 className="text-base font-bold font-outfit tracking-tight uppercase">{title}</h3>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
                {[
                    { label: 'On-Time Rate', value: formatPct(panel.onTimeRate) },
                    { label: 'Queue Aging (h)', value: panel.avgQueueAgingHours != null ? `${panel.avgQueueAgingHours.toFixed(1)}h` : '—' },
                    { label: 'Avg TAT (h)', value: panel.avgTATHours != null ? `${panel.avgTATHours.toFixed(1)}h` : '—' },
                    { label: 'Std Time (h)', value: panel.avgStandardHours != null ? `${panel.avgStandardHours.toFixed(1)}h` : '—' },
                    { label: 'Breach Count', value: panel.breachCount ?? 0 },
                ].map(m => (
                    <div key={m.label} className="theme-panel-subtle rounded-xl p-4 min-w-0">
                        <div className="text-2xl font-extrabold font-outfit tracking-tighter break-words">{m.value}</div>
                        <div className="text-[9px] font-black uppercase tracking-[0.18em] text-muted mt-1 leading-tight">{m.label}</div>
                    </div>
                ))}
            </div>
            {(panel.totalWithDue ?? 0) > 0 ? (
                <div className="mt-6 space-y-2">
                    <div className="flex justify-between text-[9px] font-black uppercase tracking-widest text-muted">
                        <span>On Time — {panel.onTimeCount}</span>
                        <span>Breach — {panel.breachCount}</span>
                    </div>
                    <div className="h-2 w-full theme-track rounded-xl overflow-hidden flex">
                        <motion.div
                            initial={{ width: 0 }}
                            animate={{ width: `${panel.onTimeRate}%` }}
                            transition={{ duration: 1 }}
                            className="h-full bg-warning rounded-l-xl"
                        />
                        <div className="h-full flex-1 bg-danger/40 rounded-r-xl" />
                    </div>
                </div>
            ) : (
                <div className="mt-6 text-[9px] font-black uppercase tracking-widest text-muted text-center">No tasks with due dates in this period</div>
            )}
        </div>
    );
    const assigneePerformance: AssigneePerformanceRow[] = Array.isArray(data?.assigneePerformance)
        ? data.assigneePerformance.map((row: PartialAssigneePerformanceRow, index: number) => normalizeAssigneePerformanceRow(row, index))
        : [];
    const efficiencyByUserId = new Map<string, EfficiencyRow>(
        (Array.isArray(data?.efficiency) ? data.efficiency : [])
            .filter((row: Partial<EfficiencyRow>) => row.userId)
            .map((row: Partial<EfficiencyRow>) => [row.userId!, {
                userId: row.userId,
                name: row.name ?? '',
                email: row.email,
                standard: row.standard ?? 0,
                actual: row.actual ?? 0,
                aiSaved: row.aiSaved ?? 0,
            }])
    );
    const assigneeChartRows = assigneePerformance.map((row) => {
        const efficiency = efficiencyByUserId.get(row.userId);
        return {
            userId: row.userId,
            name: row.name,
            email: row.email,
            standard: efficiency?.standard ?? 0,
            actual: efficiency?.actual ?? 0,
            aiSaved: efficiency?.aiSaved ?? 0,
            taskVolumeTotal: row.volume.total,
            taskVolumeHuman: row.volume.human,
            taskVolumeAutonomous: row.volume.autonomous,
            slaTotal: row.sla.slaTotal,
            slaHuman: row.sla.slaHuman,
            slaAutonomous: row.sla.slaAutonomous,
        };
    });
    const clientPortfolio: ClientPortfolio | null = data?.clientPortfolio ?? null;
    const heatmapDays: ProductivityHeatmapDay[] = Array.isArray(data?.productivityHeatmap?.days)
        ? data.productivityHeatmap.days
        : [];
    const heatmapSummary = data?.productivityHeatmap?.summary ?? {};
    const heatmapLeadingCells = heatmapDays.length > 0
        ? new Date(`${heatmapDays[0].date}T00:00:00`).getDay()
        : 0;
    const heatmapCells: Array<ProductivityHeatmapDay | null> = [
        ...Array.from({ length: heatmapLeadingCells }, () => null),
        ...heatmapDays,
    ];
    const heatmapColumnCount = Math.max(14, Math.ceil(heatmapCells.length / 7));
    const heatmapDisplayCells: Array<ProductivityHeatmapDay | null> = [
        ...heatmapCells,
        ...Array.from({ length: (heatmapColumnCount * 7) - heatmapCells.length }, () => null),
    ];
    const heatmapMaxCompleted = Math.max(Number(heatmapSummary.maxCompleted ?? 1), 1);

    const disclosureColor = integrity.disclosureIndex == null ? 'text-success'
        : integrity.disclosureIndex >= 80 ? 'text-success'
        : integrity.disclosureIndex >= 50 ? 'text-success'
        : 'text-danger';
    const heatmapCellClass = (day: ProductivityHeatmapDay | null) => {
        if (!day || day.signal === 'empty') return 'bg-white/[0.04] border-white/[0.06] text-muted';
        if (day.signal === 'green') return 'bg-success/70 border-success/40 text-text-primary shadow-lg';
        if (day.signal === 'amber') return 'bg-warning/75 border-warning/40 text-text-primary shadow-lg';
        return 'bg-danger/75 border-danger/40 text-text-primary shadow-lg';
    };
    const heatmapTitle = (day: ProductivityHeatmapDay | null) => {
        if (!day) return '';
        const signal = day.signal === 'green' ? 'Green' : day.signal === 'amber' ? 'Amber' : day.signal === 'red' ? 'Red' : 'No activity';
        const basis = day.source === 'rating'
            ? `Customer rating ${day.ratingAvg?.toFixed(1)} from ${day.ratedCount} rated Mission${day.ratedCount === 1 ? '' : 's'}`
            : day.source === 'quality'
            ? `${day.errorFreeTasks} no-error · ${day.type1Tasks} type 1 · ${day.type2Tasks} type 2`
            : 'No completed Missions';
        return `${day.date} · ${signal} · ${day.completed} completed · ${day.hours.toFixed(1)}h · ${basis}${day.topTask ? ` · ${day.topTask}` : ''}`;
    };

    return (
        <Layout>
            {/* Scroll container — no padding here, padding lives on the inner max-w wrapper */}
            <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar">
                {/* Content wrapper: max-width cap + responsive padding */}
                <div className="w-full max-w-[1440px] mx-auto px-4 sm:px-6 xl:px-10 py-6 xl:py-10 space-y-8 pb-24">

                    {/* Header */}
                    <div className="glass-card p-6 md:p-8 overflow-hidden relative">
                        <div className="absolute inset-x-0 top-0 h-1 bg-primary/30" />
                        <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-6">
                            <div className="space-y-4">
                                <div className="flex items-center gap-4">
                                    <div className="w-12 h-12 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0">
                                        <BarChart3 className="w-6 h-6 text-primary" />
                                    </div>
                                    <div>
                                        <h1 className="text-4xl sm:text-5xl xl:text-6xl font-extrabold font-outfit tracking-tighter uppercase leading-none">
                                            Insights<span className="text-luxury-gradient">.</span>
                                        </h1>
                                        <p className="text-text-secondary text-base font-medium mt-2">
                                            Role-scoped SLA, quality, CSAT and agentic execution intelligence.
                                        </p>
                                    </div>
                                </div>
                                <div className="flex flex-wrap gap-2">
                                    {[
                                        `Scope · ${scope.label ?? 'Role scoped'}`,
                                        `Role · ${scope.role ? titleCase(scope.role) : 'Current user'}`,
                                        `Window · ${periodStart} → ${periodEnd}`,
                                        `Dataset · ${totalTasksInWindow} Missions`,
                                        `${activeFilterCount} Active Filters`,
                                    ].map((chip) => (
                                        <span key={chip} className="rounded-xl border border-primary/20 bg-primary/10 px-3 py-1.5 text-[9px] font-black uppercase tracking-[0.18em] text-primary">
                                            {chip}
                                        </span>
                                    ))}
                                </div>
                            </div>

                            <div className="flex flex-col sm:flex-row sm:items-center gap-3 shrink-0">
                                <div className="flex items-center theme-panel rounded-xl p-1 gap-1 flex-wrap">
                                    {PERIODS.map(p => (
                                        <button
                                            key={p.value}
                                            onClick={() => setPeriodDays(p.value)}
                                            className={`px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all border ${
                                                periodDays === p.value
                                                    ? 'premium-active-control'
                                                    : 'border-transparent text-text-secondary hover:text-primary hover:border-primary/35'
                                            }`}
                                        >
                                            {p.label}
                                        </button>
                                    ))}
                                </div>

                                {periodDays === 'custom' && (
                                    <div className="flex items-center gap-2 theme-panel rounded-xl p-1.5">
                                        {[
                                            { label: 'From', key: 'from' as const },
                                            { label: 'To', key: 'to' as const },
                                        ].map((field) => (
                                            <label key={field.key} className="flex items-center gap-2 rounded-xl border border-primary/15 bg-primary/5 px-3 py-2">
                                                <span className="text-[8px] font-black uppercase tracking-[0.16em] text-muted">{field.label}</span>
                                                <input
                                                    type="date"
                                                    value={customRange[field.key]}
                                                    max={field.key === 'from' ? customRange.to : undefined}
                                                    min={field.key === 'to' ? customRange.from : undefined}
                                                    onChange={(event) => setCustomRange((current) => ({ ...current, [field.key]: event.target.value }))}
                                                    className="bg-transparent outline-none text-[11px] font-black text-text-primary"
                                                />
                                            </label>
                                        ))}
                                    </div>
                                )}

                                <button
                                    onClick={handleExportXlsx}
                                    disabled={isExporting}
                                    className="btn-luxury h-11 px-6 flex items-center justify-center gap-2 group disabled:opacity-50 shrink-0"
                                >
                                    <Download className="w-4 h-4 group-hover:translate-y-0.5 transition-transform" />
                                    <span className="font-bold uppercase tracking-widest text-xs">
                                        {isExporting ? 'Exporting…' : 'Export XLSX'}
                                    </span>
                                </button>
                            </div>
                        </div>
                    </div>

                    <div className="glass-card p-5 md:p-6">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <button
                                type="button"
                                onClick={() => setFiltersExpanded((current) => !current)}
                                className="flex flex-1 items-center gap-3 text-left rounded-xl border border-transparent hover:border-primary/20 hover:bg-primary/5 transition-colors"
                            >
                                <div className="w-10 h-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0">
                                    <Filter className="w-4 h-4 text-primary" />
                                </div>
                                <div className="min-w-0 flex-1">
                                    <div className="text-xs font-black uppercase tracking-[0.22em] text-text-primary">Context + Content Filters</div>
                                    <div className="text-[10px] text-muted mt-1 truncate">Role scope is always enforced. Open to narrow mission type, status, authority, project, or cluster.</div>
                                </div>
                                <span className={`rounded-xl border px-3 py-1.5 text-[9px] font-black uppercase tracking-[0.18em] ${
                                    selectedFilterCount > 0
                                        ? 'border-primary/25 bg-primary/10 text-primary'
                                        : 'border-border text-muted'
                                }`}>
                                    {selectedFilterCount > 0 ? `${selectedFilterCount} active` : 'All'}
                                </span>
                                <ChevronDown className={`w-4 h-4 text-primary transition-transform ${filtersExpanded ? 'rotate-180' : ''}`} />
                            </button>
                            {selectedFilterCount > 0 && (
                                <button
                                    onClick={clearFilters}
                                    className="rounded-xl border border-primary/20 px-4 py-2 text-[10px] font-black uppercase tracking-widest text-text-secondary hover:text-primary hover:bg-primary/10 transition-colors"
                                >
                                    Clear Filters
                                </button>
                            )}
                        </div>
                        {filtersExpanded && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3 mt-5">
                                {[
                                    { label: 'Mission Type', key: 'type' as const, options: TASK_TYPES.map((value) => ({ id: value, name: value === 'ALL' ? 'All Types' : titleCase(value) })) },
                                    { label: 'Status', key: 'status' as const, options: TASK_STATUSES.map((value) => ({ id: value, name: value === 'ALL' ? 'All Statuses' : titleCase(value) })) },
                                    { label: 'Authority', key: 'authorityMode' as const, options: AUTHORITY_MODES.map((value) => ({ id: value, name: value === 'ALL' ? 'All Modes' : titleCase(value) })) },
                                    { label: 'Project', key: 'projectId' as const, options: [{ id: 'ALL', name: 'All Projects' }, ...projects] },
                                    { label: 'Cluster', key: 'teamId' as const, options: [{ id: 'ALL', name: 'All Clusters' }, ...clusters] },
                                ].map((control) => (
                                    <label key={control.key} className="theme-panel-subtle rounded-xl p-3 min-w-0">
                                        <span className="block text-[8px] font-black uppercase tracking-[0.2em] text-muted mb-2">{control.label}</span>
                                        <select
                                            value={filters[control.key]}
                                            onChange={(event) => updateFilter(control.key, event.target.value)}
                                            className="w-full bg-transparent outline-none text-sm font-bold text-text-primary"
                                        >
                                            {control.options.map((option) => (
                                                <option key={option.id} value={option.id}>{option.name}</option>
                                            ))}
                                        </select>
                                    </label>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* KPI Strip — 2 cols on small, 4 cols on xl */}
                    <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
                        <KpiCard
                            icon={CheckCircle2}
                            label="Completed"
                            value={data?.totalCompleted ?? 0}
                            sub={`${tracker.completedInWindow ?? 0}/${totalTasksInWindow} Missions in scope`}
                            color="primary"
                        />
                        <KpiCard
                            icon={Clock}
                            label="On-Time Rate"
                            value={formatPct(sla.onTimeRate)}
                            sub={sla.totalWithDue ? `${sla.onTimeCount}/${sla.totalWithDue} with due date` : 'No due dates set'}
                            color="green"
                        />
                        <KpiCard
                            icon={Star}
                            label="Avg CSAT"
                            value={formatRating(csat.avgRating)}
                            sub={csat.ratedCount ? `${formatPct(csat.responseRate)} response rate` : 'No ratings yet'}
                            color="yellow"
                        />
                        <KpiCard
                            icon={ShieldCheck}
                            label="Disclosure Index"
                            value={integrity.disclosureIndex == null ? 'No Errors' : formatPct(integrity.disclosureIndex)}
                            sub={integrity.totalErrors ? `${integrity.type1Count}/${integrity.totalErrors} self-reported` : 'No reported errors in window'}
                            color="accent"
                        />
                    </div>

                    <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
                        {[
                            {
                                label: 'Delivery Signal',
                                value: sla.totalWithDue
                                    ? `${sla.onTimeCount}/${sla.totalWithDue} due Missions landed on time`
                                    : 'No due-date evidence in this scope',
                                tone: sla.breachCount > 0 ? 'text-warning' : 'text-success',
                            },
                            {
                                label: 'Quality Signal',
                                value: integrity.totalErrors
                                    ? `${integrity.type2Count} Receiver-reported errors need attention`
                                    : 'No reported errors in this window',
                                tone: integrity.type2Count > 0 ? 'text-danger' : 'text-success',
                            },
                            {
                                label: 'Signal Coverage',
                                value: `${csat.ratedCount ?? 0}/${csat.totalCompleted ?? 0} completed Missions have Receiver ratings`,
                                tone: (csat.responseRate ?? 0) >= 70 ? 'text-success' : 'text-warning',
                            },
                        ].map((signal) => (
                            <div key={signal.label} className="glass-card p-5 border border-primary/10">
                                <div className="text-[9px] font-black uppercase tracking-[0.22em] text-muted">{signal.label}</div>
                                <div className={`mt-2 text-sm font-black uppercase tracking-wide ${signal.tone}`}>{signal.value}</div>
                            </div>
                        ))}
                    </div>

                    {/* Row 2 — Status pie + productivity heatmap */}
                    {/* md: 2-col split (pie | heatmap), xl: 1/3 | 2/3 */}
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                        {/* Status Distribution */}
                        <div className="glass-card p-6 md:p-8 flex flex-col">
                            <div className="flex items-center gap-3 mb-6">
                                <PieChart className="w-4 h-4 text-secondary shrink-0" />
                                <h3 className="text-base font-bold font-outfit tracking-tight uppercase">Mission Status</h3>
                            </div>
                            {/* Pie stacks vertically: donut on top, legend below */}
                            <div className="flex flex-col items-center gap-4 flex-1">
                                <div className="w-full" style={{ height: 'clamp(140px, 20vh, 200px)' }}>
                                    <ChartFallback fallback={
                                        <ResponsiveContainer width="100%" height="100%">
                                            <RePieChart>
                                                <Pie data={(data?.statusDistribution ?? []).map((s: any) => ({ name: s.status, value: s._count._all }))} innerRadius="40%" outerRadius="70%" paddingAngle={4} dataKey="value">
                                                    {(data?.statusDistribution ?? []).map((s: any) => <Cell key={s.status} fill={statusColor(s.status)} />)}
                                                </Pie>
                                                <Tooltip {...tooltipStyle} />
                                            </RePieChart>
                                        </ResponsiveContainer>
                                    }>
                                        <ReactECharts
                                            style={{ height: '100%', width: '100%' }}
                                            autoResize
                                            notMerge
                                            opts={{ renderer: 'canvas' }}
                                            option={{
                                                tooltip: { ...ecTooltip(chartColors), trigger: 'item', formatter: '{b}: {c} ({d}%)' },
                                                series: [{
                                                    type: 'pie',
                                                    radius: ['38%', '68%'],
                                                    padAngle: 4,
                                                    itemStyle: { borderRadius: 4 },
                                                    label: { show: false },
                                                    emphasis: { scale: true, scaleSize: 6, label: { show: true, fontSize: 10, fontWeight: 700, color: chartColors.tooltipText } },
                                                    data: (data?.statusDistribution ?? []).map((s: any) => ({
                                                        name: s.status,
                                                        value: s._count._all,
                                                        itemStyle: { color: ecStatusColor(s.status) },
                                                    })),
                                                }],
                                            }}
                                        />
                                    </ChartFallback>
                                </div>
                                <div className="w-full space-y-2">
                                    {(data?.statusDistribution ?? []).map((s: any) => (
                                        <div key={s.status} className="flex items-center gap-2 min-w-0">
                                            <div className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: statusColor(s.status) }} />
                                            <span className="text-[9px] font-black uppercase tracking-widest text-text-secondary truncate flex-1">{s.status}</span>
                                            <span className="text-xs font-bold shrink-0">{s._count._all}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>

                        <div className="glass-card p-6 md:p-8 md:col-span-1 xl:col-span-2 overflow-hidden">
                            <div className="flex flex-col xl:flex-row xl:items-start justify-between gap-4 mb-6">
                                <div className="flex items-start gap-3">
                                    <div className="w-10 h-10 rounded-xl bg-success/10 border border-success/20 flex items-center justify-center shrink-0">
                                        <Activity className="w-4 h-4 text-success" />
                                    </div>
                                    <div>
                                        <h3 className="text-base font-bold font-outfit tracking-tight uppercase">My Productivity</h3>
                                        <p className="text-xs text-text-secondary mt-1 max-w-2xl">
                                            Daily completion quality. Rated days use customer satisfaction; unrated days use no-error, type 1 and type 2 error signals.
                                        </p>
                                    </div>
                                </div>
                                <div className="grid grid-cols-3 gap-2 shrink-0">
                                    {[
                                        { label: 'Green Days', value: heatmapSummary.green ?? 0, tone: 'text-success' },
                                        { label: 'Amber Days', value: heatmapSummary.amber ?? 0, tone: 'text-warning' },
                                        { label: 'Red Days', value: heatmapSummary.red ?? 0, tone: 'text-danger' },
                                    ].map((metric) => (
                                        <div key={metric.label} className="theme-panel-subtle rounded-xl px-3 py-2 text-center">
                                            <div className={`text-lg font-extrabold font-outfit ${metric.tone}`}>{metric.value}</div>
                                            <div className="text-[7px] font-black uppercase tracking-[0.16em] text-muted leading-tight">{metric.label}</div>
                                        </div>
                                    ))}
                                </div>
                            </div>

                            <div className="theme-panel-subtle rounded-xl p-4">
                                <div className="flex items-center justify-between gap-4 mb-4">
                                    <div className="text-[9px] font-black uppercase tracking-[0.2em] text-muted">
                                        {periodLabel} contribution map · {heatmapSummary.completed ?? 0} completed · {formatHours(heatmapSummary.hours)}
                                    </div>
                                    <div className="hidden sm:flex items-center gap-3 text-[8px] font-black uppercase tracking-[0.16em] text-muted">
                                        <span className="flex items-center gap-1"><i className="w-3 h-3 rounded-sm bg-success/70 border border-success/40" /> No errors / 4–5★</span>
                                        <span className="flex items-center gap-1"><i className="w-3 h-3 rounded-sm bg-warning/75 border border-warning/40" /> Type 1 / 3★</span>
                                        <span className="flex items-center gap-1"><i className="w-3 h-3 rounded-sm bg-danger/75 border border-danger/40" /> Type 2 / 1–2★</span>
                                    </div>
                                </div>

                                {heatmapDays.length === 0 ? (
                                    <div className="flex flex-col items-center justify-center h-44 text-muted gap-3">
                                        <Activity className="w-8 h-8 opacity-30" />
                                        <span className="text-xs font-black uppercase tracking-widest">No completed Missions in this scope</span>
                                    </div>
                                ) : (
                                    <div className="overflow-x-auto custom-scrollbar pb-1">
                                        <div className="grid grid-rows-7 grid-flow-col auto-cols-[minmax(18px,1fr)] gap-1 min-w-[520px]">
                                            {heatmapDisplayCells.map((day, index) => {
                                                const intensity = day ? 0.42 + Math.min(day.completed / heatmapMaxCompleted, 1) * 0.58 : 1;
                                                return (
                                                    <div
                                                        key={day?.date ?? `blank-${index}`}
                                                        title={heatmapTitle(day)}
                                                        className={`aspect-square rounded-[6px] border flex items-center justify-center text-[7px] font-black tabular-nums transition-transform hover:scale-125 hover:z-10 ${heatmapCellClass(day)}`}
                                                        style={day && day.signal !== 'empty' ? { opacity: intensity } : undefined}
                                                    >
                                                        {day?.ratingAvg != null ? day.ratingAvg.toFixed(1) : day?.completed ? day.completed : ''}
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}

                                <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
                                    {[
                                        { label: 'Rated Blocks', value: `${heatmapSummary.rated ?? 0}`, tone: 'text-primary' },
                                        { label: 'Completed Hours', value: formatHours(heatmapSummary.hours), tone: 'text-success' },
                                        { label: 'Signal Source', value: heatmapSummary.rated ? 'CSAT-led' : 'Quality-led', tone: 'text-warning' },
                                    ].map((metric) => (
                                        <div key={metric.label} className="rounded-xl border border-primary/10 bg-primary/5 px-3 py-2">
                                            <div className={`text-sm font-black uppercase tracking-wide ${metric.tone}`}>{metric.value}</div>
                                            <div className="text-[8px] font-black uppercase tracking-[0.18em] text-muted mt-1">{metric.label}</div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Row 2b — Delivery performance by type: Adhoc · Project · Total (= SLA+Adhoc+Project) */}
                    <div className="grid grid-cols-1 gap-6">
                        {renderDeliveryPanel('SLA Performance', sla)}
                        {renderDeliveryPanel('Adhoc Performance', adhoc)}
                        {renderDeliveryPanel('Project Performance', project)}
                        {renderDeliveryPanel('Total Performance', total)}
                    </div>

                    {/* Row 3 — Efficiency chart + Type distribution */}
                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                        <div className="md:col-span-1 xl:col-span-2 glass-card p-6 md:p-8">
                            <div className="flex items-center gap-3 mb-6">
                                <TrendingUp className="w-4 h-4 text-primary shrink-0" />
                                <h3 className="text-base font-bold font-outfit tracking-tight uppercase">Resource Efficiency</h3>
                            </div>
                            {/* Custom legend — CSS variables resolve correctly here */}
                            <div className="flex items-center gap-5 mb-4">
                                {[
                                    { color: 'var(--chart-muted)',   label: 'Standard (h)' },
                                    { color: 'var(--chart-primary)', label: 'Human Actual (h)' },
                                    { color: 'var(--chart-accent)',  label: 'Autonomous (h)' },
                                ].map(({ color, label }) => (
                                    <div key={label} className="flex items-center gap-1.5">
                                        <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 2, background: color, flexShrink: 0 }} />
                                        <span style={{ fontSize: 9, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.15em', color: 'var(--chart-axis)' }}>{label}</span>
                                    </div>
                                ))}
                            </div>
                            <div style={{ height: 'clamp(200px, 28vh, 320px)' }}>
                                <ChartFallback fallback={
                                    <ResponsiveContainer width="100%" height="100%">
                                        <BarChart data={assigneeChartRows} barCategoryGap="30%">
                                            <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                                            <XAxis dataKey="name" interval={0} axisLine={false} tickLine={false} tick={{ fill: 'var(--chart-axis)', fontSize: 10, fontWeight: 800 }} />
                                            <YAxis axisLine={false} tickLine={false} tick={{ fill: 'var(--chart-axis)', fontSize: 10, fontWeight: 800 }} unit="h" width={36} />
                                            <Tooltip cursor={false} {...tooltipStyle} formatter={(v, name) => [`${Number(v ?? 0).toFixed(1)}h`, name]} />
                                            <Bar dataKey="standard" name="Standard (h)" fill="var(--chart-muted)" radius={[4,4,0,0]} maxBarSize={40} />
                                            <Bar dataKey="actual" name="Human Actual (h)" stackId="work" fill="var(--chart-primary)" radius={[0,0,0,0]} maxBarSize={40} />
                                            <Bar dataKey="aiSaved" name="Autonomous (h)" stackId="work" fill="var(--chart-accent)" radius={[4,4,0,0]} maxBarSize={40} />
                                        </BarChart>
                                    </ResponsiveContainer>
                                }>
                                    <ReactECharts
                                        style={{ height: '100%', width: '100%' }}
                                        autoResize
                                        notMerge
                                        opts={{ renderer: 'canvas' }}
                                        option={{
                                            tooltip: { ...ecTooltip(chartColors), trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: (params: any[]) => {
                                                const label = params[0]?.name ?? '';
                                                const rows = params.map((p: any) => `<div style="display:flex;justify-content:space-between;gap:16px"><span>${p.marker}${p.seriesName}</span><b>${Number(p.value ?? 0).toFixed(1)}h</b></div>`).join('');
                                                return `<div style="font-size:10px"><div style="margin-bottom:4px;font-weight:700;color:${chartColors.tooltipMuted}">${label}</div>${rows}</div>`;
                                            }},
                                            toolbox: { show: true, right: 8, top: 0, feature: { saveAsImage: { title: 'Save', iconStyle: { borderColor: chartColors.axis } } } },
                                            grid: { top: 32, right: 40, bottom: 32, left: 8, containLabel: true },
                                            xAxis: { type: 'category', data: assigneeChartRows.map((d) => d.name), axisLine: { show: false }, axisTick: { show: false }, axisLabel: { ...ecAxisLabel(chartColors), interval: 0 } },
                                            yAxis: { type: 'value', splitLine: { lineStyle: { color: chartColors.grid, type: 'dashed' } }, axisLabel: { ...ecAxisLabel(chartColors), formatter: (v: number) => `${v}h` }, axisLine: { show: false }, axisTick: { show: false } },
                                            series: [
                                                { name: 'Standard (h)', type: 'bar', data: assigneeChartRows.map((d) => d.standard), barMaxWidth: 40, itemStyle: { color: chartColors.muted, borderRadius: [4,4,0,0] } },
                                                { name: 'Human Actual (h)', type: 'bar', data: assigneeChartRows.map((d) => d.actual), stack: 'work', barMaxWidth: 40, itemStyle: { color: chartColors.primary, borderRadius: [0,0,0,0] } },
                                                { name: 'Autonomous (h)', type: 'bar', data: assigneeChartRows.map((d) => d.aiSaved), stack: 'work', barMaxWidth: 40, itemStyle: { color: chartColors.accent, borderRadius: [4,4,0,0] } },
                                            ],
                                        }}
                                    />
                                </ChartFallback>
                            </div>
                        </div>

                        <div className="glass-card p-6 md:p-8 flex flex-col">
                            <div className="flex items-center gap-3 mb-6">
                                <Activity className="w-4 h-4 text-accent shrink-0" />
                                <h3 className="text-base font-bold font-outfit tracking-tight uppercase">Protocol Load</h3>
                            </div>
                            <div className="space-y-4 flex-1">
                                {(data?.typeDistribution ?? []).sort((a: any, b: any) => b._count._all - a._count._all).map((t: any, i: number) => {
                                    const total = (data?.typeDistribution ?? []).reduce((acc: number, cur: any) => acc + cur._count._all, 0);
                                    const pct = total > 0 ? (t._count._all / total) * 100 : 0;
                                    return (
                                        <div key={t.type} className="space-y-1.5">
                                            <div className="flex justify-between items-end min-w-0 gap-2">
                                                <span className="text-[9px] font-black uppercase tracking-widest text-text-secondary truncate">{t.type}</span>
                                                <span className="text-xs font-bold shrink-0">{t._count._all}</span>
                                            </div>
                                            <div className="h-1.5 w-full theme-track rounded-xl overflow-hidden">
                                                <motion.div
                                                    initial={{ width: 0 }}
                                                    animate={{ width: `${pct}%` }}
                                                    className="h-full bg-primary/40 rounded-xl"
                                                    transition={{ duration: 1, delay: i * 0.1 }}
                                                />
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    </div>

                    {/* Row 4 — Task Quantity + Bucket Time Pie */}
                    {assigneeChartRows.length > 0 && (() => {
                        const taskVolumeData = assigneeChartRows.map(row => ({
                            name: row.name,
                            total: row.taskVolumeTotal,
                            human: row.taskVolumeHuman,
                            autonomous: row.taskVolumeAutonomous,
                        }));
                        const hasTaskVolume = taskVolumeData.some(row => row.total > 0);

                        const bucketPieData = BUCKET_LABELS
                            .map(({ key, label }) => ({
                                name: label,
                                key,
                                value: Number(
                                    assigneePerformance
                                        .reduce((acc, row) => acc + (row.bucketHours[key] ?? 0), 0)
                                        .toFixed(1)
                                ),
                            }))
                            .filter(b => b.value > 0);

                        const bucketTotal = bucketPieData.reduce((s, b) => s + b.value, 0);

                        return (
                            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                                {/* Task quantity comparison — grouped bar */}
                                <div className="md:col-span-1 xl:col-span-2 glass-card p-6 md:p-8">
                                    <div className="flex items-center gap-3 mb-4">
                                        <Clock className="w-4 h-4 text-warning shrink-0" />
                                        <h3 className="text-base font-bold font-outfit tracking-tight uppercase">Task Volume</h3>
                                    </div>
                                    <div className="flex items-center gap-5 mb-4">
                                        {[
                                            { color: 'var(--chart-muted)',   label: 'Target' },
                                            { color: 'var(--chart-primary)', label: 'Human Actual' },
                                            { color: 'var(--chart-accent)',  label: 'Autonomous' },
                                        ].map(({ color, label }) => (
                                            <div key={label} className="flex items-center gap-1.5">
                                                <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 2, background: color, flexShrink: 0 }} />
                                                <span style={{ fontSize: 9, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.15em', color: 'var(--chart-axis)' }}>{label}</span>
                                            </div>
                                        ))}
                                    </div>
                                    {!hasTaskVolume ? (
                                        <div className="flex flex-col items-center justify-center h-48 gap-3 text-muted">
                                            <Clock className="w-8 h-8 opacity-30" />
                                            <span className="text-xs font-black uppercase tracking-widest">No completed tasks in this period</span>
                                        </div>
                                    ) : (
                                        <div style={{ height: 'clamp(200px, 28vh, 280px)' }}>
                                            <ChartFallback fallback={
                                                <ResponsiveContainer width="100%" height="100%">
                                                    <BarChart data={taskVolumeData} barCategoryGap="30%">
                                                        <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                                                        <XAxis dataKey="name" interval={0} axisLine={false} tickLine={false} tick={{ fill: 'var(--chart-axis)', fontSize: 10, fontWeight: 800 }} />
                                                        <YAxis axisLine={false} tickLine={false} tick={{ fill: 'var(--chart-axis)', fontSize: 10, fontWeight: 800 }} allowDecimals={false} width={28} />
                                                        <Tooltip cursor={false} {...tooltipStyle} formatter={(v, name) => [v, name]} />
                                                        <Bar dataKey="total"      name="Target"       fill="var(--chart-muted)"   radius={[4,4,0,0]} maxBarSize={40} />
                                                        <Bar dataKey="human"      name="Human Actual" fill="var(--chart-primary)" stackId="tasks" radius={[0,0,0,0]} maxBarSize={40} />
                                                        <Bar dataKey="autonomous" name="Autonomous"   fill="var(--chart-accent)"  stackId="tasks" radius={[4,4,0,0]} maxBarSize={40} />
                                                    </BarChart>
                                                </ResponsiveContainer>
                                            }>
                                                <ReactECharts
                                                    style={{ height: '100%', width: '100%' }}
                                                    autoResize
                                                    notMerge
                                                    opts={{ renderer: 'canvas' }}
                                                    option={{
                                                        tooltip: { ...ecTooltip(chartColors), trigger: 'axis', axisPointer: { type: 'shadow' }, formatter: (params: any[]) => {
                                                            const label = params[0]?.name ?? '';
                                                            const rows = params.map((p: any) => `<div style="display:flex;justify-content:space-between;gap:16px"><span>${p.marker}${p.seriesName}</span><b>${p.value}</b></div>`).join('');
                                                            return `<div style="font-size:10px"><div style="margin-bottom:4px;font-weight:700;color:${chartColors.tooltipMuted}">${label}</div>${rows}</div>`;
                                                        }},
                                                        toolbox: { show: true, right: 8, top: 0, feature: { saveAsImage: { title: 'Save', iconStyle: { borderColor: chartColors.axis } } } },
                                                        grid: { top: 32, right: 40, bottom: 32, left: 8, containLabel: true },
                                                        xAxis: { type: 'category', data: taskVolumeData.map(d => d.name), axisLine: { show: false }, axisTick: { show: false }, axisLabel: { ...ecAxisLabel(chartColors), interval: 0 } },
                                                        yAxis: { type: 'value', minInterval: 1, splitLine: { lineStyle: { color: chartColors.grid, type: 'dashed' } }, axisLabel: ecAxisLabel(chartColors), axisLine: { show: false }, axisTick: { show: false } },
                                                        series: [
                                                            { name: 'Target',       type: 'bar', data: taskVolumeData.map(d => d.total),      barMaxWidth: 40, itemStyle: { color: chartColors.muted,   borderRadius: [4,4,0,0] } },
                                                            { name: 'Human Actual', type: 'bar', data: taskVolumeData.map(d => d.human),      barMaxWidth: 40, itemStyle: { color: chartColors.primary, borderRadius: [0,0,0,0] }, stack: 'tasks' },
                                                            { name: 'Autonomous',   type: 'bar', data: taskVolumeData.map(d => d.autonomous), barMaxWidth: 40, itemStyle: { color: chartColors.accent,  borderRadius: [4,4,0,0] }, stack: 'tasks' },
                                                        ],
                                                    }}
                                                />
                                            </ChartFallback>
                                        </div>
                                    )}
                                </div>

                                {/* Time by Bucket — exploded pie */}
                                <div className="glass-card p-6 md:p-8 flex flex-col">
                                    <div className="flex items-center gap-3 mb-4">
                                        <PieChart className="w-4 h-4 text-primary shrink-0" />
                                        <h3 className="text-base font-bold font-outfit tracking-tight uppercase">Time by Bucket</h3>
                                    </div>
                                    {bucketPieData.length === 0 ? (
                                        <div className="flex flex-col items-center justify-center flex-1 gap-3 text-muted">
                                            <PieChart className="w-8 h-8 opacity-30" />
                                            <span className="text-xs font-black uppercase tracking-widest">No bucket data</span>
                                        </div>
                                    ) : (
                                        <div className="flex flex-col items-center gap-4 flex-1">
                                            <div className="w-full" style={{ height: 'clamp(160px, 22vh, 240px)' }}>
                                                <ChartFallback fallback={
                                                    <ResponsiveContainer width="100%" height="100%">
                                                        <RePieChart>
                                                            <Pie data={bucketPieData} dataKey="value" nameKey="name" outerRadius="72%" paddingAngle={6} label={({ percent }) => (percent ?? 0) > 0.07 ? `${((percent ?? 0) * 100).toFixed(0)}%` : ''} labelLine={false}>
                                                                {bucketPieData.map(({ key }) => <Cell key={key} fill={BUCKET_COLORS[key]} />)}
                                                            </Pie>
                                                            <Tooltip {...tooltipStyle} formatter={(v) => [`${Number(v).toFixed(1)}h`, '']} />
                                                        </RePieChart>
                                                    </ResponsiveContainer>
                                                }>
                                                    <ReactECharts
                                                        style={{ height: '100%', width: '100%' }}
                                                        autoResize
                                                        notMerge
                                                        opts={{ renderer: 'canvas' }}
                                                        option={{
                                                            tooltip: { ...ecTooltip(chartColors), trigger: 'item', formatter: (p: any) => `${p.marker}<b>${p.name}</b>: ${Number(p.value).toFixed(1)}h (${Number(p.percent ?? 0).toFixed(1)}%)` },
                                                            series: [{
                                                                type: 'pie',
                                                                radius: ['0%', '72%'],
                                                                padAngle: 6,
                                                                itemStyle: { borderRadius: 5 },
                                                                label: { formatter: '{d}%', fontSize: 10, fontWeight: 700, color: chartColors.tooltipText },
                                                                labelLine: { length: 8, length2: 6, lineStyle: { color: chartColors.axis } },
                                                                emphasis: { scale: true, scaleSize: 8, label: { fontSize: 11, fontWeight: 800 } },
                                                                data: bucketPieData.map(({ key, name, value }) => ({
                                                                    name,
                                                                    value,
                                                                    itemStyle: { color: ecBucketColors[key] },
                                                                })),
                                                            }],
                                                        }}
                                                    />
                                                </ChartFallback>
                                            </div>
                                            <div className="w-full space-y-1.5">
                                                {bucketPieData.map(({ key, name, value }) => (
                                                    <div key={key} className="flex items-center gap-2 min-w-0">
                                                        <div className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: BUCKET_COLORS[key] }} />
                                                        <span className="text-[9px] font-black uppercase tracking-widest text-text-secondary truncate flex-1">{name}</span>
                                                        <span className="text-[9px] font-bold text-muted shrink-0">{bucketTotal > 0 ? ((value / bucketTotal) * 100).toFixed(1) : 0}%</span>
                                                        <span className="text-xs font-black shrink-0">{value.toFixed(1)}h</span>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>
                        );
                    })()}

                    {clientPortfolio && (
                        <div className="glass-card p-6 md:p-8">
                            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 mb-6">
                                <div className="flex items-center gap-3">
                                    <Target className="w-4 h-4 text-primary shrink-0" />
                                    <h3 className="text-base font-bold font-outfit tracking-tight uppercase">Receiver Mission Portfolio</h3>
                                </div>
                                <div className="text-[9px] font-black uppercase tracking-widest text-muted">
                                    {clientPortfolio.periodDays}D occurrence view
                                </div>
                            </div>

                            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
                                {[
                                    { label: 'Total Missions', value: clientPortfolio.totalTasks },
                                    { label: 'Occurrences', value: clientPortfolio.occurrenceCount },
                                    { label: 'Assigned', value: `${clientPortfolio.totalAssigned} · ${clientPortfolio.assignedPercent}%` },
                                    {
                                        label: 'Hours Spent',
                                        value: formatHours(clientPortfolio.assigneeSummary.reduce((sum, row) => sum + row.hours, 0)),
                                    },
                                ].map((metric) => (
                                    <div key={metric.label} className="theme-panel-subtle rounded-xl p-4 text-center min-w-0">
                                        <div className="text-2xl font-extrabold font-outfit tracking-tighter truncate">{metric.value}</div>
                                        <div className="text-[9px] font-black uppercase tracking-[0.2em] text-muted mt-1">{metric.label}</div>
                                    </div>
                                ))}
                            </div>

                            <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
                                <div className="theme-panel-subtle rounded-xl p-4">
                                    <div className="text-[10px] font-black uppercase tracking-widest text-muted mb-4">Stage Breakdown</div>
                                    <div className="space-y-3">
                                        {clientPortfolio.stageBreakdown.map((stage) => (
                                            <div key={stage.key} className="space-y-1.5">
                                                <div className="flex justify-between gap-3 text-[10px] font-bold">
                                                    <span className="text-text-secondary uppercase tracking-widest">{stage.label}</span>
                                                    <span>{stage.count} · {stage.percent}%</span>
                                                </div>
                                                <div className="h-1.5 theme-track rounded-xl overflow-hidden">
                                                    <div className="h-full bg-primary/50 rounded-xl" style={{ width: `${stage.percent}%` }} />
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>

                                <div className="theme-panel-subtle rounded-xl p-4">
                                    <div className="text-[10px] font-black uppercase tracking-widest text-muted mb-4">Status Breakdown</div>
                                    <div className="space-y-3">
                                        {clientPortfolio.statusBreakdown.map((status) => (
                                            <div key={status.key} className="space-y-1.5">
                                                <div className="flex justify-between gap-3 text-[10px] font-bold">
                                                    <span className="text-text-secondary uppercase tracking-widest">{status.label}</span>
                                                    <span>{status.count} · {status.percent}%</span>
                                                </div>
                                                <div className="h-1.5 theme-track rounded-xl overflow-hidden">
                                                    <div className="h-full bg-success/50 rounded-xl" style={{ width: `${status.percent}%` }} />
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>

                                <div className="theme-panel-subtle rounded-xl p-4">
                                    <div className="text-[10px] font-black uppercase tracking-widest text-muted mb-4">Assignee Load</div>
                                    <div className="space-y-3 max-h-80 overflow-y-auto custom-scrollbar pr-1">
                                        {clientPortfolio.assigneeSummary.length === 0 ? (
                                            <div className="text-xs text-muted">No assignee data in this period</div>
                                        ) : clientPortfolio.assigneeSummary.map((assignee) => (
                                            <div key={assignee.userId} className="rounded-xl bg-white/[0.03] border border-white/[0.06] p-3">
                                                <div className="flex justify-between gap-3">
                                                    <div className="min-w-0">
                                                        <div className="text-xs font-bold text-text-primary truncate">{assignee.name}</div>
                                                        {assignee.email && <div className="text-[9px] text-muted truncate">{assignee.email}</div>}
                                                    </div>
                                                    <div className="text-right shrink-0">
                                                        <div className="text-xs font-black">{assignee.taskCount} tasks</div>
                                                        <div className="text-[9px] font-bold text-primary">{formatHours(assignee.hours)}</div>
                                                    </div>
                                                </div>
                                                <div className="mt-2 text-[9px] font-bold text-muted">{assignee.percentOfTasks}% of tasks</div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}

                    {assigneePerformance.length > 0 && (
                        <div className="glass-card p-6 md:p-8">
                            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 mb-6">
                                <div className="flex items-center gap-3">
                                    <Users className="w-4 h-4 text-primary shrink-0" />
                                    <h3 className="text-base font-bold font-outfit tracking-tight uppercase">Assignee Ownership</h3>
                                </div>
                                <div className="text-[9px] font-black uppercase tracking-widest text-muted">
                                    Completed tasks credited to original assignee
                                </div>
                            </div>

                            <div className="overflow-x-auto custom-scrollbar">
                                <table className="w-full min-w-[1120px] border-separate border-spacing-y-2">
                                    <thead>
                                        <tr className="text-left text-[9px] font-black uppercase tracking-[0.18em] text-muted">
                                            <th className="px-3 py-2">Assignee</th>
                                            <th className="px-3 py-2 text-right">Missions</th>
                                            <th className="px-3 py-2 text-right">Hours</th>
                                            {BUCKET_LABELS.map((bucket) => (
                                                <th key={bucket.key} className="px-3 py-2 text-right">{bucket.label}</th>
                                            ))}
                                            <th className="px-3 py-2 text-right">SLA Hours</th>
                                            <th className="px-3 py-2 text-right">On Time</th>
                                            <th className="px-3 py-2 text-right">Quality Qty</th>
                                            <th className="px-3 py-2 text-right">CSAT</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {assigneePerformance.map((row) => {
                                            const fiveStar = row.csat.distribution.find((entry) => entry.rating === 5);
                                            const fourStar = row.csat.distribution.find((entry) => entry.rating === 4);
                                            return (
                                                <tr key={row.userId} className="theme-panel-subtle">
                                                    <td className="px-3 py-3 rounded-l-xl">
                                                        <div className="font-bold text-sm text-text-primary truncate max-w-[180px]">{row.name}</div>
                                                        {row.email && <div className="text-[9px] font-bold text-muted truncate max-w-[180px]">{row.email}</div>}
                                                    </td>
                                                    <td className="px-3 py-3 text-right text-sm font-black">{row.totalCompleted}</td>
                                                    <td className="px-3 py-3 text-right text-sm font-black text-primary">{formatHours(row.totalHours)}</td>
                                                    {BUCKET_LABELS.map((bucket) => (
                                                        <td key={bucket.key} className="px-3 py-3 text-right text-xs font-bold text-text-secondary">
                                                            {formatHours(row.bucketHours[bucket.key])}
                                                        </td>
                                                    ))}
                                                    <td className="px-3 py-3 text-right">
                                                        <div className="flex justify-end gap-2 text-[10px] font-black">
                                                            <span className="text-success">{formatHours(row.sla.greenHours)}</span>
                                                            <span className="text-warning">{formatHours(row.sla.amberHours)}</span>
                                                            <span className="text-danger">{formatHours(row.sla.redHours)}</span>
                                                        </div>
                                                    </td>
                                                    <td className="px-3 py-3 text-right text-xs font-bold">
                                                        {row.sla.onTimeTasks}/{row.sla.totalWithDue}
                                                    </td>
                                                    <td className="px-3 py-3 text-right">
                                                        <div className="flex justify-end gap-2 text-[10px] font-black">
                                                            <span className="text-success">{row.quality.greenQty}</span>
                                                            <span className="text-warning">{row.quality.amberQty}</span>
                                                            <span className="text-danger">{row.quality.redQty}</span>
                                                        </div>
                                                    </td>
                                                    <td className="px-3 py-3 rounded-r-xl text-right">
                                                        <div className="text-xs font-black text-warning">
                                                            {row.csat.averageRating != null ? `${Number(row.csat.averageRating).toFixed(2)} ★` : '—'}
                                                        </div>
                                                        <div className="text-[9px] font-bold text-muted">
                                                            5★ {Math.round(fiveStar?.percentOfTotal ?? 0)}% · 4★ {Math.round(fourStar?.percentOfTotal ?? 0)}%
                                                        </div>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}

                    {/* Row 4 — CSAT distribution + Integrity */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        {/* CSAT Panel */}
                        <div className="glass-card p-6 md:p-8">
                            <div className="flex items-center gap-3 mb-6">
                                <Star className="w-4 h-4 text-warning shrink-0" />
                                <h3 className="text-base font-bold font-outfit tracking-tight uppercase">CSAT Distribution</h3>
                                {csat.avgRating != null && (
                                    <span className="ml-auto text-xl font-extrabold font-outfit text-warning shrink-0">
                                        {Number(csat.avgRating).toFixed(2)} ★
                                    </span>
                                )}
                            </div>
                            {(csat.ratingDistribution ?? []).length === 0 ? (
                                <div className="flex flex-col items-center justify-center h-36 text-muted gap-3">
                                    <Star className="w-8 h-8 opacity-30" />
                                    <span className="text-xs font-black uppercase tracking-widest">No ratings in this period</span>
                                </div>
                            ) : (
                                <div className="space-y-3">
                                    {(csat.ratingDistribution ?? []).map((row: any) => {
                                        const maxCount = Math.max(...(csat.ratingDistribution ?? []).map((r: any) => r.count), 1);
                                        const pct = row.percentOfTotal != null
                                            ? row.percentOfTotal
                                            : (row.count / maxCount) * 100;
                                        return (
                                            <div key={row.star} className="flex items-center gap-3 min-w-0">
                                                <div className="w-16 text-right text-[9px] font-black uppercase tracking-widest text-text-secondary shrink-0">
                                                    {row.label}
                                                </div>
                                                <div className="flex-1 h-4 theme-track rounded-md overflow-hidden min-w-0">
                                                    <motion.div
                                                        initial={{ width: 0 }}
                                                        animate={{ width: `${pct}%` }}
                                                        transition={{ duration: 0.8 }}
                                                        className="h-full rounded-md"
                                                        style={{ backgroundColor: CSAT_COLORS[row.star] }}
                                                    />
                                                </div>
                                                <span className="w-16 text-xs font-bold text-right shrink-0">
                                                    {row.count} · {row.percentOfTotal != null ? Number(row.percentOfTotal).toFixed(1) : Math.round(pct)}%
                                                </span>
                                            </div>
                                        );
                                    })}
                                    <div className="pt-1 text-[9px] font-black uppercase tracking-widest text-muted">
                                        {csat.responseRate != null ? Number(csat.responseRate).toFixed(1) : 0}% response rate · {csat.ratedCount}/{csat.totalCompleted} tasks rated · {Math.round(csat.unratedPercent ?? 0)}% unrated
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* Integrity Panel */}
                        <div className="glass-card p-6 md:p-8">
                            <div className="flex items-center gap-3 mb-6">
                                <Eye className="w-4 h-4 text-success shrink-0" />
                                <h3 className="text-base font-bold font-outfit tracking-tight uppercase">Quality Integrity</h3>
                            </div>

                            {/* Disclosure Index */}
                            <div className="flex items-center gap-5 mb-6">
                                <div className="relative w-20 h-20 shrink-0">
                                    <svg className="w-full h-full -rotate-90" viewBox="0 0 96 96">
                                        <circle cx="48" cy="48" r="40" fill="none" stroke="var(--chart-ring-track)" strokeWidth="4" />
                                        <motion.circle
                                            cx="48" cy="48" r="40"
                                            fill="none"
                                            stroke="var(--chart-ring-progress)"
                                            strokeWidth="4"
                                            strokeLinecap="round"
                                            strokeDasharray={251.33}
                                            initial={{ strokeDashoffset: 251.33 }}
                                            animate={{ strokeDashoffset: 251.33 * (1 - (integrity.disclosureIndex ?? 100) / 100) }}
                                            transition={{ duration: 1.2 }}
                                        />
                                    </svg>
                                    <div className="absolute inset-0 flex flex-col items-center justify-center">
                                        <span className={`text-base font-extrabold font-outfit ${disclosureColor}`}>
                                            {integrity.disclosureIndex == null ? 'None' : formatPct(integrity.disclosureIndex)}
                                        </span>
                                    </div>
                                </div>
                                <div className="space-y-1 min-w-0">
                                    <div className="text-base font-extrabold font-outfit tracking-tight">Disclosure Index</div>
                                    <p className="text-xs text-text-secondary">
                                        Measures self-reported errors out of all reported errors. No reported errors are shown separately from a perfect disclosure sample.
                                    </p>
                                </div>
                            </div>

                            <div className="grid grid-cols-3 gap-3">
                                {[
                                    { icon: AlertTriangle, label: 'Type 1 (Self)', value: integrity.type1Count ?? 0, color: 'text-warning' },
                                    { icon: AlertTriangle, label: 'Type 2 (Receiver)', value: integrity.type2Count ?? 0, color: 'text-danger' },
                                    { icon: Target, label: 'Error Rate', value: integrity.errorRate != null ? `${Number(integrity.errorRate).toFixed(1)}%` : '0%', color: 'text-warning' },
                                ].map(m => (
                                    <div key={m.label} className="theme-panel-subtle rounded-xl p-3 text-center">
                                        <m.icon className={`w-4 h-4 mx-auto mb-1.5 ${m.color}`} />
                                        <div className={`text-xl font-extrabold font-outfit ${m.color}`}>{m.value}</div>
                                        <div className="text-[8px] font-black uppercase tracking-widest text-muted mt-1 leading-tight">{m.label}</div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>

                    {/* Row 5 — Daily volume chart */}
                    {(data?.daily ?? []).length > 0 && (
                        <div className="glass-card p-6 md:p-8">
                            <div className="flex items-center gap-3 mb-6">
                                <BarChart3 className="w-4 h-4 text-primary shrink-0" />
                                <h3 className="text-base font-bold font-outfit tracking-tight uppercase">Daily Volume</h3>
                            </div>
                            <div style={{ height: 'clamp(220px, 30vh, 320px)' }}>
                                <ChartFallback fallback={
                                    <ResponsiveContainer width="100%" height="100%">
                                        <LineChart data={data.daily} margin={{ bottom: 8 }}>
                                            <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                                            <XAxis
                                                dataKey="date"
                                                axisLine={false}
                                                tickLine={false}
                                                tick={{ fill: 'var(--chart-axis)', fontSize: 9, fontWeight: 800 }}
                                                tickFormatter={formatDayMonth}
                                                interval={dailyTickInterval(data.daily.length)}
                                                minTickGap={10}
                                                height={28}
                                            />
                                            <YAxis axisLine={false} tickLine={false} tick={{ fill: 'var(--chart-axis)', fontSize: 9, fontWeight: 800 }} width={28} />
                                            <Tooltip cursor={{ stroke: 'var(--chart-grid)' }} labelFormatter={formatDayMonth} {...tooltipStyle} />
                                            <Legend wrapperStyle={{ fontSize: 9, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.15em', color: 'var(--chart-axis)' }} />
                                            <Line type="monotone" dataKey="completed" name="Completed" stroke="var(--chart-success)" strokeWidth={2.5} dot={false} />
                                            <Line type="monotone" dataKey="created"   name="Created"   stroke="var(--chart-cat-gold)" strokeWidth={2.5} strokeDasharray="6 4" dot={false} />
                                            <Line type="monotone" dataKey="errors"    name="Errors"    stroke="var(--chart-danger)"  strokeWidth={2}   dot={false} />
                                        </LineChart>
                                    </ResponsiveContainer>
                                }>
                                    <ReactECharts
                                        style={{ height: '100%', width: '100%' }}
                                        autoResize
                                        notMerge
                                        opts={{ renderer: 'canvas' }}
                                        option={{
                                            animation: true,
                                            tooltip: { ...ecTooltip(chartColors), trigger: 'axis', axisPointer: { type: 'cross', crossStyle: { color: chartColors.grid } } },
                                            legend: { bottom: 40, textStyle: { color: chartColors.axis, fontSize: 9, fontWeight: 700 }, icon: 'circle', itemWidth: 8, itemHeight: 8 },
                                            toolbox: { show: true, right: 8, top: 0, feature: { saveAsImage: { title: 'Save', iconStyle: { borderColor: chartColors.axis } }, dataZoom: { title: { zoom: 'Zoom', back: 'Reset' }, iconStyle: { borderColor: chartColors.axis } } } },
                                            dataZoom: [
                                                { type: 'inside', start: 0, end: 100 },
                                                { type: 'slider', start: 0, end: 100, height: 20, bottom: 12, borderColor: chartColors.grid, fillerColor: chartColors.primary + '22', handleStyle: { color: chartColors.primary }, textStyle: { color: chartColors.axis, fontSize: 9 } },
                                            ],
                                            grid: { top: 16, right: 40, bottom: 72, left: 8, containLabel: true },
                                            xAxis: {
                                                type: 'category',
                                                data: data.daily.map((d: any) => d.date),
                                                axisLine: { show: false },
                                                axisTick: { show: false },
                                                axisLabel: { ...ecAxisLabel(chartColors), fontSize: 9, formatter: formatDayMonth, interval: dailyTickInterval(data.daily.length) },
                                                boundaryGap: false,
                                            },
                                            yAxis: { type: 'value', minInterval: 1, splitLine: { lineStyle: { color: chartColors.grid, type: 'dashed' } }, axisLabel: { ...ecAxisLabel(chartColors), fontSize: 9 }, axisLine: { show: false }, axisTick: { show: false } },
                                            series: [
                                                {
                                                    name: 'Completed', type: 'line', smooth: true, showSymbol: false,
                                                    color: chartColors.success,
                                                    data: data.daily.map((d: any) => d.completed),
                                                    lineStyle: { width: 2.5 },
                                                    areaStyle: { color: { type: 'linear' as const, x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: withAlpha(chartColors.success, 0.22) }, { offset: 1, color: withAlpha(chartColors.success, 0) }] } },
                                                    emphasis: { focus: 'series' },
                                                },
                                                {
                                                    name: 'Created', type: 'line', smooth: true, showSymbol: false,
                                                    color: chartColors.catGold,
                                                    data: data.daily.map((d: any) => d.created),
                                                    lineStyle: { width: 2.5, type: 'dashed' },
                                                    areaStyle: { color: { type: 'linear' as const, x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: withAlpha(chartColors.catGold, 0.18) }, { offset: 1, color: withAlpha(chartColors.catGold, 0) }] } },
                                                    emphasis: { focus: 'series' },
                                                },
                                                {
                                                    name: 'Errors', type: 'line', smooth: true, showSymbol: false,
                                                    color: chartColors.danger,
                                                    data: data.daily.map((d: any) => d.errors),
                                                    lineStyle: { width: 2 },
                                                    areaStyle: { color: { type: 'linear' as const, x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: withAlpha(chartColors.danger, 0.15) }, { offset: 1, color: withAlpha(chartColors.danger, 0) }] } },
                                                    emphasis: { focus: 'series' },
                                                },
                                            ],
                                        }}
                                    />
                                </ChartFallback>
                            </div>
                        </div>
                    )}

                </div>
            </div>
        </Layout>
    );
};

export default InsightsPage;
