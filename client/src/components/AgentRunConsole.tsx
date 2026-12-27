import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    Activity,
    AlertTriangle,
    BookOpen,
    Calendar,
    CheckCircle2,
    ChevronDown,
    Clock,
    Database,
    DollarSign,
    FileText,
    Fingerprint,
    Gavel,
    GitBranch,
    History,
    Image,
    KeyRound,
    Link2,
    MessageSquareText,
    RotateCcw,
    Settings,
    ShieldAlert,
    ShieldCheck,
    Square,
    Users,
    Zap,
} from 'lucide-react';
import { cn } from '../lib/utils';
import api from '../lib/api';
import { useAuthStore } from '../store/authStore';
import { normalizeCapabilityNames } from './agentRunConsole.utils';

interface AgentRunConsoleProps {
    session: any;
    events: any[];
    isActive?: boolean;
    onCancel?: () => Promise<void> | void;
    onRetry?: () => Promise<void> | void;
}

const panelClass = 'rounded-3xl border border-white/[0.08] bg-white/[0.025] p-5 min-w-0 overflow-hidden';

const formatTimestamp = (value?: string | number | null) => {
    if (!value) return 'Unknown';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return date.toLocaleString();
};

const formatDate = (value?: string | null) => {
    if (!value) return null;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
};

const compactJson = (value: unknown) => JSON.stringify(value ?? {}, null, 2);

const money = (value?: number | null) => `$${Number(value || 0).toFixed(4)}`;

const AnimatedLens: React.FC<{ active?: boolean }> = ({ active = false }) => (
    <div className="relative flex h-12 w-12 items-center justify-center">
        <div className={cn(
            'absolute inset-0 rounded-full border border-primary/25',
            active ? 'animate-ping bg-primary/10' : 'bg-white/[0.02]',
        )} />
        <div className="absolute h-8 w-8 rounded-full border border-primary/40 bg-[#030612]" />
        <div className={cn(
            'absolute h-3.5 w-3.5 rounded-full bg-primary shadow-[0_0_22px_rgba(0,225,255,0.8)]',
            active ? 'animate-pulse' : '',
        )} />
        <div className="absolute left-8 top-8 h-3 w-1 rotate-[-45deg] rounded-full bg-primary/70" />
    </div>
);

const eventPayload = (event: any): Record<string, any> => (
    event?.payload && typeof event.payload === 'object' ? event.payload : {}
);

const capabilityFromEvent = (event: any) => {
    const payload = eventPayload(event);
    return payload.capabilityName || payload.capability || payload.pendingCapabilityName || payload.toolCallId || null;
};

const describeBackendStep = (event: any) => {
    const payload = eventPayload(event);
    const eventType = String(event?.eventType || 'EVENT');
    const capability = capabilityFromEvent(event);
    const message = payload.message || payload.safeMessage || payload.summary || payload.reason || payload.text;

    const fallbackDetail = (fallbackStr: string) => {
        if (message) return String(message);
        if (capability) return String(capability);
        const keys = Object.keys(payload);
        if (keys.length > 0) {
            return JSON.stringify(payload, null, 2);
        }
        return fallbackStr;
    };

    if (payload.kind === 'budget_check') {
        const budget = payload.budget || {};
        return {
            title: 'Budget Checked',
            detail: `${money(budget.sessionSpendUsd)} / ${money(budget.sessionBudgetUsd)} session · ${money(budget.dailySpendUsd)} / ${money(budget.dailyBudgetUsd)} daily`,
            tone: budget.exceeded ? 'danger' : budget.nearLimit ? 'warn' : 'ok',
        };
    }
    if (payload.kind === 'autonomous_continuation') {
        return {
            title: 'Continuation Checkpoint',
            detail: fallbackDetail('Turn budget reached; state saved for the next autonomous run.'),
            tone: 'warn',
        };
    }
    if (eventType === 'TOOL_REQUESTED') {
        return {
            title: `Calling ${capability || 'capability'}`,
            detail: fallbackDetail('Backend requested a governed tool execution.'),
            tone: 'info',
        };
    }
    if (eventType === 'TOOL_COMPLETED') {
        return {
            title: `${capability || 'Capability'} ${payload.ok === false ? 'failed' : 'completed'}`,
            detail: fallbackDetail(payload.stateChanged ? 'State changed.' : 'No state mutation.'),
            tone: payload.ok === false ? 'danger' : 'ok',
        };
    }
    if (eventType === 'GOVERNANCE_ALLOWED') {
        return {
            title: 'Governance Allowed',
            detail: fallbackDetail(capability ? `${capability} cleared policy checks.` : 'Policy checks passed.'),
            tone: 'ok',
        };
    }
    if (eventType === 'HUMAN_CHECKPOINT_REQUIRED') {
        return {
            title: 'Human Checkpoint',
            detail: fallbackDetail(capability ? `${capability} requires approval before mutation.` : 'Approval required before mutation.'),
            tone: 'warn',
        };
    }
    if (eventType === 'STATUS_CHANGE') {
        return {
            title: `Status ${payload.status || 'changed'}`,
            detail: fallbackDetail(payload.blockedCategory || 'Session status changed.'),
            tone: payload.status === 'BLOCKED' || payload.status === 'FAILED' ? 'danger' : 'info',
        };
    }
    if (eventType === 'ERROR') {
        return {
            title: 'Runtime Error',
            detail: fallbackDetail(payload.code || 'Agent run emitted an error.'),
            tone: 'danger',
        };
    }
    if (eventType === 'PROGRESS') {
        return {
            title: String(payload.phase || 'Progress'),
            detail: fallbackDetail(payload.capabilityName || 'Runtime state updated.'),
            tone: 'info',
        };
    }
    return {
        title: eventType.replaceAll('_', ' '),
        detail: fallbackDetail('Backend event recorded.'),
        tone: 'info',
    };
};

const DOER_CAPABILITIES = [
    'claim_task', 'submit_task', 'hold_task', 'log_event', 'heartbeat',
    'skills_list', 'skill_view', 'skill_manage', 'skill_curator',
    'session_search',
    'discover_local_services', 'code_run_script',
    'list_shared_files', 'read_shared_file', 'validate_file', 'generate_report',
    'submit_visual_evidence', 'delegate_steps',
];
const REVIEWER_CAPABILITIES = [
    'approve_task', 'reject_task', 'request_rework', 'hold_task',
    'log_event', 'heartbeat',
    'skills_list', 'skill_view', 'skill_curator', 'session_search',
    'list_shared_files', 'read_shared_file', 'validate_file', 'generate_report',
    'submit_visual_evidence',
];

const STEP_STATUS_COLOR: Record<string, string> = {
    COMPLETED:  'text-emerald-400 border-emerald-500/30 bg-emerald-500/5',
    FAILED:     'text-rose-400 border-rose-500/30 bg-rose-500/5',
    CANCELLED:  'text-slate-500 border-white/[0.06] bg-black/10',
    SKIPPED:    'text-slate-500 border-white/[0.06] bg-black/10',
    RUNNING:    'text-primary border-primary/20 bg-primary/5',
    PENDING:    'text-slate-400 border-white/[0.06] bg-black/10',
    BLOCKED:    'text-amber-400 border-amber-500/20 bg-amber-500/5',
};

interface RunTurn {
    id: string;
    model: string;
    provider: string;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    latencyMs: number;
    estimatedCost: number;
    timestamp: string;
}
interface RunTotals {
    runs: number;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    estimatedCost: number;
    totalLatencyMs: number;
}

const fmtTokens = (n: number) =>
    n >= 1_000_000 ? `${(n / 1_000_000).toFixed(2)}M`
    : n >= 1_000   ? `${(n / 1_000).toFixed(1)}K`
    : String(n);
const fmtCost = (n: number) => `$${n.toFixed(5)}`;

// ── LiveToolTimeline ──────────────────────────────────────────────────────────

interface ToolEntry {
    toolCallId: string;
    capabilityName: string;
    startTs: number;
    endTs?: number;
    status: 'running' | 'success' | 'error' | 'blocked';
    resultPreview?: string;
}

type TLItem =
    | { kind: 'tool'; entry: ToolEntry; id: string }
    | { kind: 'marker'; id: string; label: string; ts: number; tone: 'info' | 'warn' | 'danger' };

function buildTimeline(events: any[]): TLItem[] {
    const sorted = [...events].sort(
        (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime(),
    );
    const toolMap = new Map<string, ToolEntry>();
    const result: TLItem[] = [];

    for (const ev of sorted) {
        const p = eventPayload(ev);
        const et: string = ev.eventType;

        if (et === 'TOOL_REQUESTED') {
            const toolCallId = p.toolCallId || ev.id;
            const capabilityName = p.capabilityName || p.capability || 'capability';
            const entry: ToolEntry = {
                toolCallId,
                capabilityName,
                startTs: new Date(ev.timestamp).getTime(),
                status: 'running',
            };
            result.push({ kind: 'tool', entry, id: ev.id });
            toolMap.set(toolCallId, entry);

        } else if (et === 'TOOL_COMPLETED' || et === 'TOOL_BLOCKED') {
            const toolCallId = p.toolCallId;
            const entry = toolCallId ? toolMap.get(toolCallId) : null;
            if (entry) {
                entry.endTs = new Date(ev.timestamp).getTime();
                if (et === 'TOOL_BLOCKED') {
                    entry.status = 'blocked';
                    entry.resultPreview = (p.reason || p.message || 'Blocked by governance').slice(0, 300);
                } else {
                    entry.status = p.ok === false ? 'error' : 'success';
                    entry.resultPreview = (p.ok === false
                        ? (p.safeMessage || p.message || 'Execution failed.')
                        : JSON.stringify(p.output ?? { ok: true })
                    ).slice(0, 300);
                }
            } else {
                const capabilityName = p.capabilityName || p.capability || 'Capability';
                result.push({
                    kind: 'marker', id: ev.id,
                    label: et === 'TOOL_BLOCKED'
                        ? `${capabilityName} blocked`
                        : `${capabilityName} ${p.ok === false ? 'failed' : 'completed'}`,
                    ts: new Date(ev.timestamp).getTime(),
                    tone: p.ok === false ? 'danger' : 'info',
                });
            }

        } else if (et === 'STATUS_CHANGE') {
            result.push({
                kind: 'marker', id: ev.id,
                label: `Status → ${p.status || 'changed'}`,
                ts: new Date(ev.timestamp).getTime(),
                tone: p.status === 'FAILED' || p.status === 'STALE' ? 'danger' : 'info',
            });
        } else if (et === 'HUMAN_CHECKPOINT_REQUIRED') {
            result.push({
                kind: 'marker', id: ev.id,
                label: 'Awaiting human approval',
                ts: new Date(ev.timestamp).getTime(),
                tone: 'warn',
            });
        } else if (et === 'THINKING') {
            result.push({
                kind: 'marker', id: ev.id,
                label: String(p.text || 'Working through next step').slice(0, 90),
                ts: new Date(ev.timestamp).getTime(),
                tone: 'info',
            });
        } else if (et === 'NOTE' && (p.kind === 'operator_message' || typeof p.message === 'string')) {
            result.push({
                kind: 'marker', id: ev.id,
                label: `Operator update: ${String(p.message || '').slice(0, 70)}`,
                ts: new Date(ev.timestamp).getTime(),
                tone: 'warn',
            });
        } else if (et === 'ERROR') {
            result.push({
                kind: 'marker', id: ev.id,
                label: `Error${p.message ? ': ' + String(p.message).slice(0, 60) : ''}`,
                ts: new Date(ev.timestamp).getTime(),
                tone: 'danger',
            });
        } else if (et === 'DONE') {
            result.push({
                kind: 'marker', id: ev.id,
                label: 'Session complete',
                ts: new Date(ev.timestamp).getTime(),
                tone: 'info',
            });
        }
    }
    return result;
}

const LiveToolTimeline: React.FC<{ events: any[]; isActive?: boolean }> = ({ events, isActive }) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const items = useMemo(() => buildTimeline(events), [events]);

    useEffect(() => {
        if (isActive && containerRef.current) {
            containerRef.current.scrollTop = containerRef.current.scrollHeight;
        }
    }, [items.length, isActive]);

    if (items.length === 0) {
        return (
            <div className="py-12 text-center text-xs font-black uppercase tracking-[0.3em] text-slate-500">
                {isActive ? 'Waiting for agent actions…' : 'No tool calls recorded.'}
            </div>
        );
    }

    return (
        <div ref={containerRef} className="max-h-[44vh] space-y-2 overflow-auto pr-1 custom-scrollbar">
            {items.map((item) => {
                if (item.kind === 'marker') {
                    return (
                        <div key={item.id} className={cn(
                            'flex items-center gap-3 px-3 py-1.5 rounded-xl border text-[10px] font-black uppercase tracking-[0.18em]',
                            item.tone === 'danger'
                                ? 'border-rose-500/20 bg-rose-500/5 text-rose-400'
                                : item.tone === 'warn'
                                    ? 'border-amber-500/20 bg-amber-500/5 text-amber-300'
                                    : 'border-white/[0.04] bg-transparent text-slate-600',
                        )}>
                            <div className="h-px flex-1 bg-current opacity-20" />
                            <span>{item.label}</span>
                            <div className="h-px flex-1 bg-current opacity-20" />
                            <span className="shrink-0 font-mono text-[9px] normal-case tracking-normal opacity-50">
                                {new Date(item.ts).toLocaleTimeString()}
                            </span>
                        </div>
                    );
                }

                const { entry } = item;
                const isRunning = entry.status === 'running';
                const isSuccess = entry.status === 'success';
                const isError = entry.status === 'error';
                const elapsedMs = entry.endTs != null ? entry.endTs - entry.startTs : null;
                const elapsedLabel = elapsedMs != null
                    ? elapsedMs >= 1000 ? `${(elapsedMs / 1000).toFixed(1)}s` : `${elapsedMs}ms`
                    : null;

                return (
                    <div key={item.id} className={cn(
                        'rounded-2xl border p-3 transition-colors',
                        isRunning ? 'border-primary/30 bg-primary/[0.04]' :
                        isSuccess  ? 'border-emerald-500/20 bg-emerald-500/[0.03]' :
                        isError    ? 'border-rose-500/20 bg-rose-500/[0.04]' :
                                     'border-amber-500/20 bg-amber-500/[0.04]',
                    )}>
                        <div className="flex items-center gap-3">
                            {isRunning ? (
                                <div className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-primary/20 border-t-primary" />
                            ) : isSuccess ? (
                                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                            ) : isError ? (
                                <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
                            ) : (
                                <ShieldAlert className="h-4 w-4 shrink-0 text-amber-400" />
                            )}

                            <span className={cn(
                                'flex-1 truncate text-sm font-bold font-mono',
                                isRunning ? 'text-primary' :
                                isSuccess  ? 'text-emerald-300' :
                                isError    ? 'text-rose-300' : 'text-amber-300',
                            )}>
                                {entry.capabilityName}
                            </span>

                            {isRunning && (
                                <span className="text-[9px] font-black uppercase tracking-[0.2em] text-primary/60 animate-pulse">
                                    running
                                </span>
                            )}
                            {elapsedLabel && (
                                <span className="shrink-0 rounded-full bg-white/[0.04] px-2 py-0.5 text-[9px] font-black uppercase tracking-[0.15em] text-slate-500">
                                    {elapsedLabel}
                                </span>
                            )}
                            <span className="shrink-0 font-mono text-[9px] text-slate-600">
                                {new Date(entry.startTs).toLocaleTimeString()}
                            </span>
                        </div>

                        {entry.resultPreview && (
                            <pre className={cn(
                                'mt-2 max-h-24 overflow-auto rounded-xl px-3 py-2 font-mono text-[10px] leading-4 whitespace-pre-wrap break-all',
                                isError
                                    ? 'bg-rose-900/20 text-rose-300'
                                    : entry.status === 'blocked'
                                        ? 'bg-amber-900/15 text-amber-300'
                                        : 'bg-black/30 text-slate-400',
                            )}>
                                {entry.resultPreview}
                            </pre>
                        )}
                    </div>
                );
            })}
        </div>
    );
};

const RunReceiptsDrawer: React.FC<{ sessionKey: string }> = ({ sessionKey }) => {
    const [open, setOpen]       = useState(false);
    const [turns, setTurns]     = useState<RunTurn[]>([]);
    const [totals, setTotals]   = useState<RunTotals | null>(null);
    const [loading, setLoading] = useState(false);
    const [loaded, setLoaded]   = useState(false);

    const load = async () => {
        if (loaded) return;
        setLoading(true);
        try {
            const res = await api.get(`/admin/usage/session/${encodeURIComponent(sessionKey)}`);
            const d = res.data?.data;
            setTotals(d?.totals ?? null);
            setTurns(d?.turns ?? []);
            setLoaded(true);
        } catch {
            // non-fatal
        } finally {
            setLoading(false);
        }
    };

    const toggle = () => {
        if (!open) load();
        setOpen((v) => !v);
    };

    return (
        <div className={panelClass}>
            <button
                onClick={toggle}
                className="flex w-full items-center justify-between gap-3"
            >
                <div className="flex items-center gap-3">
                    <DollarSign className="h-4 w-4 text-amber-300" />
                    <div className="text-[10px] font-black uppercase tracking-[0.28em] text-slate-500">
                        Run Receipts
                    </div>
                </div>
                <ChevronDown className={cn('h-4 w-4 text-slate-500 transition-transform', open ? 'rotate-180' : '')} />
            </button>

            {open && (
                <div className="mt-4 space-y-4">
                    {loading && (
                        <div className="py-6 text-center">
                            <div className="inline-block h-5 w-5 animate-spin rounded-full border-2 border-primary/20 border-t-primary" />
                        </div>
                    )}

                    {!loading && totals && (
                        <div className="grid grid-cols-2 gap-3 text-xs">
                            <div className="rounded-2xl border border-white/[0.06] bg-black/20 p-3">
                                <div className="text-[9px] font-black uppercase tracking-[0.2em] text-slate-500">Total Tokens</div>
                                <div className="mt-1 font-bold text-slate-200">{fmtTokens(totals.totalTokens)}</div>
                                <div className="mt-0.5 text-[9px] text-slate-600">
                                    {fmtTokens(totals.promptTokens)} in / {fmtTokens(totals.completionTokens)} out
                                </div>
                            </div>
                            <div className="rounded-2xl border border-amber-500/15 bg-amber-500/5 p-3">
                                <div className="text-[9px] font-black uppercase tracking-[0.2em] text-slate-500">Est. Cost</div>
                                <div className="mt-1 font-bold text-amber-300">{fmtCost(totals.estimatedCost)}</div>
                                <div className="mt-0.5 text-[9px] text-slate-600">{totals.runs} turns</div>
                            </div>
                            <div className="rounded-2xl border border-white/[0.06] bg-black/20 p-3">
                                <div className="text-[9px] font-black uppercase tracking-[0.2em] text-slate-500">Avg Latency</div>
                                <div className="mt-1 font-bold text-emerald-300">
                                    {totals.runs > 0 ? `${Math.round(totals.totalLatencyMs / totals.runs)}ms` : '—'}
                                </div>
                            </div>
                            <div className="rounded-2xl border border-white/[0.06] bg-black/20 p-3 flex items-center gap-2">
                                <Clock className="h-3 w-3 text-slate-500" />
                                <div>
                                    <div className="text-[9px] font-black uppercase tracking-[0.2em] text-slate-500">Total Runtime</div>
                                    <div className="mt-0.5 font-bold text-slate-200">
                                        {totals.totalLatencyMs >= 60_000
                                            ? `${(totals.totalLatencyMs / 60_000).toFixed(1)}min`
                                            : `${(totals.totalLatencyMs / 1_000).toFixed(1)}s`}
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}

                    {!loading && turns.length > 0 && (
                        <div className="max-h-[260px] space-y-2 overflow-auto">
                            {turns.map((turn, idx) => (
                                <div key={turn.id} className="rounded-xl border border-white/[0.06] bg-black/15 px-3 py-2 text-xs">
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="font-mono text-slate-500">#{idx + 1}</span>
                                        <span className="font-bold text-slate-300 truncate flex-1 mx-2">{turn.model}</span>
                                        <span className="text-amber-300 shrink-0">{fmtCost(turn.estimatedCost)}</span>
                                    </div>
                                    <div className="mt-1 flex gap-3 text-[9px] text-slate-600">
                                        <span>{fmtTokens(turn.promptTokens)} in</span>
                                        <span>{fmtTokens(turn.completionTokens)} out</span>
                                        <span>{turn.latencyMs}ms</span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}

                    {!loading && loaded && turns.length === 0 && (
                        <div className="py-6 text-center text-[10px] font-black uppercase tracking-[0.28em] text-slate-600">
                            No metrics recorded for this session.
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

// ── CognitiveTrustDrawer ─────────────────────────────────────────────────────

interface TrustData {
    session: {
        id: string;
        sessionKey: string;
        agentRole: string;
        status: string;
        spawnDepth: number;
        parentSessionId: string | null;
        parentAgentDid: string | null;
    };
    agentIdentity: { doerDid: string | null; reviewerDid: string | null };
    verifiableCredentials: Array<{
        id: string;
        eventType: string;
        issuedAt: string;
        capabilityName: string;
        issuerDid: string;
        subjectId: string;
        jwtCredential: any;
    }>;
    ledgerAnchors: Array<{
        id: string;
        action: string;
        ledgerTxId: string;
        trustAnchorProvider: string | null;
        timestamp: string;
    }>;
    spawnTree: Array<{
        sessionId: string;
        sessionKey: string;
        agentRole: string;
        spawnDepth: number;
        parentAgentDid: string | null;
        status: string;
        isRoot: boolean;
    }>;
}

const ACTION_LABEL: Record<string, string> = {
    AGENT_TASK_CLAIMED:   'MAKER CLAIM',
    AGENT_TASK_SUBMITTED: 'MAKER SUBMISSION',
    AGENT_TASK_APPROVED:  'CHECKER APPROVAL',
    AGENT_TASK_REJECTED:  'CHECKER REJECTION',
};

const CognitiveTrustDrawer: React.FC<{ sessionId: string }> = ({ sessionId }) => {
    const [open, setOpen]       = useState(false);
    const [data, setData]       = useState<TrustData | null>(null);
    const [loading, setLoading] = useState(false);
    const [loaded, setLoaded]   = useState(false);
    const [expandedVc, setExpandedVc] = useState<string | null>(null);

    const load = async () => {
        if (loaded) return;
        setLoading(true);
        try {
            const res = await api.get(`/agents/sessions/${sessionId}/trust`);
            setData(res.data?.data ?? null);
            setLoaded(true);
        } catch {
            // non-fatal
        } finally {
            setLoading(false);
        }
    };

    const toggle = () => {
        if (!open) load();
        setOpen((v) => !v);
    };

    const did = (s: string | null | undefined) =>
        s ? `${s.slice(0, 22)}…${s.slice(-8)}` : '—';

    return (
        <div className={panelClass}>
            <button onClick={toggle} className="flex w-full items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                    <Fingerprint className="h-4 w-4 text-violet-400" />
                    <div className="text-[10px] font-black uppercase tracking-[0.28em] text-slate-500">
                        Cognitive Trust
                    </div>
                    {data && (
                        <span className="rounded-full bg-violet-500/10 px-2 py-0.5 text-[9px] font-black uppercase tracking-[0.18em] text-violet-300">
                            {data.ledgerAnchors.length} anchors · {data.verifiableCredentials.length} VCs
                        </span>
                    )}
                </div>
                <ChevronDown className={cn('h-4 w-4 text-slate-500 transition-transform', open ? 'rotate-180' : '')} />
            </button>

            {open && (
                <div className="mt-5 space-y-5">
                    {loading && (
                        <div className="py-8 text-center">
                            <div className="inline-block h-5 w-5 animate-spin rounded-full border-2 border-violet-500/20 border-t-violet-400" />
                        </div>
                    )}

                    {!loading && data && (
                        <>
                            {/* ── Agent Identity ───────────────────────────── */}
                            <div>
                                <div className="mb-3 flex items-center gap-2 text-[9px] font-black uppercase tracking-[0.24em] text-slate-600">
                                    <Users className="h-3 w-3" />
                                    Agent Identity
                                </div>
                                <div className="space-y-2">
                                    {[
                                        { label: 'DOER DID',     did: data.agentIdentity.doerDid,     role: 'DOER' },
                                        { label: 'REVIEWER DID', did: data.agentIdentity.reviewerDid, role: 'REVIEWER' },
                                    ].map(({ label, did: d, role }) => (
                                        <div
                                            key={role}
                                            className="flex items-start justify-between gap-3 rounded-2xl border border-violet-500/15 bg-violet-500/5 p-3"
                                        >
                                            <div>
                                                <div className="text-[9px] font-black uppercase tracking-[0.22em] text-violet-400">
                                                    {label}
                                                </div>
                                                <div className="mt-1 break-all font-mono text-[10px] text-slate-300">
                                                    {d || <span className="text-slate-600">Not provisioned</span>}
                                                </div>
                                            </div>
                                            {d && (
                                                <button
                                                    title="Copy DID"
                                                    onClick={() => navigator.clipboard?.writeText(d)}
                                                    className="mt-0.5 shrink-0 text-slate-600 hover:text-violet-400"
                                                >
                                                    <Link2 className="h-3 w-3" />
                                                </button>
                                            )}
                                        </div>
                                    ))}
                                    {data.session.parentAgentDid && (
                                        <div className="rounded-2xl border border-white/[0.06] bg-black/20 p-3">
                                            <div className="text-[9px] font-black uppercase tracking-[0.22em] text-slate-600">
                                                Spawned by (depth {data.session.spawnDepth})
                                            </div>
                                            <div className="mt-1 break-all font-mono text-[10px] text-slate-400">
                                                {data.session.parentAgentDid}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* ── Verifiable Credentials ───────────────────── */}
                            <div>
                                <div className="mb-3 flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2 text-[9px] font-black uppercase tracking-[0.24em] text-slate-600">
                                        <KeyRound className="h-3 w-3" />
                                        Verifiable Credentials
                                    </div>
                                    <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[9px] font-black uppercase tracking-[0.18em] text-emerald-300">
                                        {data.verifiableCredentials.length}
                                    </span>
                                </div>

                                {data.verifiableCredentials.length === 0 ? (
                                    <div className="rounded-2xl border border-dashed border-white/[0.08] py-6 text-center text-[10px] font-black uppercase tracking-[0.22em] text-slate-700">
                                        No VCs issued this session
                                    </div>
                                ) : (
                                    <div className="space-y-2">
                                        {data.verifiableCredentials.map((vc) => (
                                            <div key={vc.id} className="rounded-2xl border border-emerald-500/15 bg-emerald-500/5 p-3">
                                                <div className="flex items-center justify-between gap-2">
                                                    <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[9px] font-black uppercase tracking-[0.16em] text-emerald-400">
                                                        {vc.capabilityName || vc.eventType.replace(/_/g, ' ')}
                                                    </span>
                                                    <span className="text-[9px] text-slate-600">
                                                        {formatTimestamp(vc.issuedAt)}
                                                    </span>
                                                </div>
                                                <div className="mt-2 text-[10px] text-slate-400">
                                                    <span className="text-slate-600">Issuer </span>
                                                    <span className="font-mono">{did(vc.issuerDid)}</span>
                                                </div>
                                                {vc.subjectId && (
                                                    <div className="mt-0.5 text-[10px] text-slate-500 font-mono truncate">
                                                        {vc.subjectId}
                                                    </div>
                                                )}
                                                <button
                                                    onClick={() => setExpandedVc(expandedVc === vc.id ? null : vc.id)}
                                                    className="mt-2 text-[9px] font-black uppercase tracking-[0.2em] text-emerald-600 hover:text-emerald-400"
                                                >
                                                    {expandedVc === vc.id ? 'Hide JWT' : 'Inspect JWT'}
                                                </button>
                                                {expandedVc === vc.id && (
                                                    <pre className="mt-2 max-h-40 overflow-auto rounded-xl bg-black/30 p-3 text-[9px] leading-4 text-slate-400 whitespace-pre-wrap break-all">
                                                        {JSON.stringify(vc.jwtCredential, null, 2)}
                                                    </pre>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>

                            {/* ── Ledger Anchors ───────────────────────────── */}
                            <div>
                                <div className="mb-3 flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2 text-[9px] font-black uppercase tracking-[0.24em] text-slate-600">
                                        <Database className="h-3 w-3" />
                                        Ledger Anchors
                                    </div>
                                    <span className="rounded-full bg-sky-500/10 px-2 py-0.5 text-[9px] font-black uppercase tracking-[0.18em] text-sky-300">
                                        {data.ledgerAnchors.length}
                                    </span>
                                </div>

                                {data.ledgerAnchors.length === 0 ? (
                                    <div className="rounded-2xl border border-dashed border-white/[0.08] py-6 text-center text-[10px] font-black uppercase tracking-[0.22em] text-slate-700">
                                        No Fabric anchors recorded
                                    </div>
                                ) : (
                                    <div className="space-y-2">
                                        {data.ledgerAnchors.map((anchor, idx) => (
                                            <div key={anchor.id} className="rounded-2xl border border-sky-500/15 bg-sky-500/5 p-3">
                                                <div className="flex items-center justify-between gap-2">
                                                    <span className="rounded-full bg-sky-500/10 px-2 py-0.5 text-[9px] font-black uppercase tracking-[0.16em] text-sky-400">
                                                        {ACTION_LABEL[anchor.action] || anchor.action.replace(/_/g, ' ')}
                                                    </span>
                                                    <span className="text-[9px] text-slate-600">
                                                        {formatTimestamp(anchor.timestamp)}
                                                    </span>
                                                </div>
                                                <div className="mt-2 flex items-center gap-1.5">
                                                    <span className="text-[9px] font-black uppercase tracking-[0.18em] text-slate-600">
                                                        #{idx + 1}
                                                    </span>
                                                    <span className="font-mono text-[10px] text-slate-300 break-all">
                                                        {anchor.ledgerTxId}
                                                    </span>
                                                </div>
                                                {anchor.trustAnchorProvider && (
                                                    <div className="mt-1 text-[9px] text-slate-600">
                                                        via {anchor.trustAnchorProvider}
                                                    </div>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>

                            {/* ── Spawn Tree ───────────────────────────────── */}
                            {data.spawnTree.length > 1 && (
                                <div>
                                    <div className="mb-3 flex items-center gap-2 text-[9px] font-black uppercase tracking-[0.24em] text-slate-600">
                                        <GitBranch className="h-3 w-3" />
                                        Spawn Tree ({data.spawnTree.length} sessions)
                                    </div>
                                    <div className="space-y-2">
                                        {data.spawnTree.map((node) => (
                                            <div
                                                key={node.sessionId}
                                                style={{ marginLeft: `${node.spawnDepth * 12}px` }}
                                                className="rounded-2xl border border-white/[0.06] bg-black/20 p-3"
                                            >
                                                <div className="flex items-center gap-2">
                                                    {node.isRoot && (
                                                        <span className="rounded-full bg-white/[0.04] px-2 py-0.5 text-[9px] font-black uppercase tracking-[0.16em] text-slate-500">
                                                            root
                                                        </span>
                                                    )}
                                                    <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[9px] font-black uppercase tracking-[0.16em] text-primary">
                                                        {node.agentRole}
                                                    </span>
                                                    <span className="text-[9px] text-slate-600">
                                                        depth {node.spawnDepth}
                                                    </span>
                                                    <span className={cn(
                                                        'ml-auto text-[9px] font-black uppercase tracking-[0.14em]',
                                                        node.status === 'COMPLETED' ? 'text-emerald-400' :
                                                        node.status === 'FAILED' ? 'text-rose-400' :
                                                        node.status === 'RUNNING' ? 'text-primary' :
                                                        'text-slate-500',
                                                    )}>
                                                        {node.status}
                                                    </span>
                                                </div>
                                                <div className="mt-1 truncate font-mono text-[9px] text-slate-600">
                                                    {node.sessionKey}
                                                </div>
                                                {node.parentAgentDid && (
                                                    <div className="mt-0.5 text-[9px] text-slate-700">
                                                        ↑ {did(node.parentAgentDid)}
                                                    </div>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </>
                    )}

                    {!loading && loaded && !data && (
                        <div className="py-6 text-center text-[10px] font-black uppercase tracking-[0.28em] text-slate-600">
                            Trust data unavailable.
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

const AgentRunConsole: React.FC<AgentRunConsoleProps> = ({
    session,
    events = [],
    isActive = false,
    onCancel,
    onRetry,
}) => {
    const currentUser = useAuthStore((state) => state.user);
    const [setupApprovalState, setSetupApprovalState] = useState<Record<string, { status: 'approving' | 'approved' | 'error'; message?: string }>>({});
    const [operatorMessage, setOperatorMessage] = useState('');
    const [operatorMessageState, setOperatorMessageState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
    const task = session?.task;
    const schedulerCtx = session?.schedulerContext;
    const stepExecutions: any[] = Array.isArray(session?.stepExecutions) ? session.stepExecutions : [];

    const timeline = useMemo(
        () => [...events]
            .filter((event) => event.eventType !== 'TEXT_DELTA')
            .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()),
        [events],
    );

    const thoughtStream = useMemo(() => {
        return [...events]
            .filter((event) => event.eventType === 'TEXT_DELTA')
            .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime())
            .map((event) => {
                const payload = eventPayload(event);
                return typeof payload.text === 'string' ? payload.text : '';
            })
            .join('');
    }, [events]);

    const backendSteps = useMemo(
        () => [...events]
            .filter((event) => [
                'PROGRESS',
                'STATUS_CHANGE',
                'TOOL_REQUESTED',
                'TOOL_COMPLETED',
                'TOOL_BLOCKED',
                'GOVERNANCE_ALLOWED',
                'HUMAN_CHECKPOINT_REQUIRED',
                'ERROR',
                'DONE',
            ].includes(event.eventType))
            .sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime())
            .slice(-18)
            .map((event) => ({ event, view: describeBackendStep(event) })),
        [events],
    );

    const latestBudget = useMemo(() => {
        const budgetEvent = backendSteps
            .map((step) => eventPayload(step.event))
            .reverse()
            .find((payload) => payload.kind === 'budget_check' && payload.budget);
        return budgetEvent?.budget || null;
    }, [backendSteps]);

    const governanceEvents = useMemo(
        () => timeline.filter((event) => [
            'GOVERNANCE_ALLOWED',
            'GOVERNANCE_BLOCKED',
            'HUMAN_CHECKPOINT_REQUIRED',
            'TOOL_BLOCKED',
        ].includes(event.eventType)),
        [timeline],
    );

    const toolEvents = useMemo(
        () => timeline.filter((event) => ['TOOL_REQUESTED', 'TOOL_COMPLETED'].includes(event.eventType)),
        [timeline],
    );

    const capabilitySetupRequests = useMemo(
        () => timeline.filter((event) => {
            const payload = eventPayload(event);
            return event.eventType === 'CAPABILITY_SETUP_REQUESTED'
                || (event.eventType === 'NOTE' && typeof payload.toolset === 'string' && typeof payload.setupInstructions === 'string');
        }),
        [timeline],
    );

    const evidenceEvents = useMemo(
        () => timeline.filter((event) => event.eventType === 'VISUAL_EVIDENCE_SUBMITTED'),
        [timeline],
    );

    const ledgerHistory = Array.isArray(session?.ledgerHistory) ? session.ledgerHistory : [];
    const taskId = session?.taskId || task?.id;
    const canSendOperatorMessage = Boolean(isActive && session?.id && operatorMessage.trim());

    const sendOperatorMessage = async () => {
        if (!canSendOperatorMessage) return;
        setOperatorMessageState('sending');
        try {
            await api.post(`/agents/sessions/${session.id}/operator-message`, {
                message: operatorMessage.trim(),
            });
            setOperatorMessage('');
            setOperatorMessageState('sent');
            window.setTimeout(() => setOperatorMessageState('idle'), 1800);
        } catch {
            setOperatorMessageState('error');
        }
    };

    const agentRole: string = session?.agentRole ?? '';
    const normalizedCapabilities = normalizeCapabilityNames(session?.capabilities);
    const capabilities = normalizedCapabilities.length > 0
        ? normalizedCapabilities
        : agentRole === 'REVIEWER' ? REVIEWER_CAPABILITIES : DOER_CAPABILITIES;

    return (
        <div className="glass-card space-y-6 border-white/[0.08] bg-[#030612]/85 p-5 min-w-0 overflow-hidden sm:p-8 sm:space-y-8">

            {/* ── Task Context Strip ──────────────────────────────────────── */}
            {schedulerCtx && (
                <div className="rounded-3xl border border-white/[0.06] bg-[#060917] px-5 py-4">
                    <div className="mb-3 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.28em] text-slate-500">
                        <Calendar className="h-3.5 w-3.5" />
                        Task Context
                    </div>
                    <div className="flex flex-wrap gap-4 text-xs">
                        {schedulerCtx.queueState && (
                            <div>
                                <div className="text-[9px] font-black uppercase tracking-[0.22em] text-slate-600">Queue</div>
                                <div className="mt-0.5 font-bold text-primary">{schedulerCtx.queueState}</div>
                            </div>
                        )}
                        {schedulerCtx.priority && (
                            <div>
                                <div className="text-[9px] font-black uppercase tracking-[0.22em] text-slate-600">Priority</div>
                                <div className="mt-0.5 font-bold text-slate-200">{schedulerCtx.priority}</div>
                            </div>
                        )}
                        {schedulerCtx.dueDate && (
                            <div>
                                <div className="text-[9px] font-black uppercase tracking-[0.22em] text-slate-600">Due</div>
                                <div className="mt-0.5 font-bold text-slate-200">{formatDate(schedulerCtx.dueDate)}</div>
                            </div>
                        )}
                        {schedulerCtx.scheduledDate && (
                            <div>
                                <div className="text-[9px] font-black uppercase tracking-[0.22em] text-slate-600">Scheduled</div>
                                <div className="mt-0.5 font-bold text-slate-200">{formatDate(schedulerCtx.scheduledDate)}</div>
                            </div>
                        )}
                        {schedulerCtx.standardTimeMinutes != null && (
                            <div>
                                <div className="text-[9px] font-black uppercase tracking-[0.22em] text-slate-600">Est. Time</div>
                                <div className="mt-0.5 font-bold text-slate-200">{schedulerCtx.standardTimeMinutes} min</div>
                            </div>
                        )}
                        {schedulerCtx.scheduleName && (
                            <div>
                                <div className="text-[9px] font-black uppercase tracking-[0.22em] text-slate-600">Schedule</div>
                                <div className="mt-0.5 font-bold text-slate-200">
                                    {schedulerCtx.scheduleName}
                                    {schedulerCtx.scheduleFrequency && (
                                        <span className="ml-1 text-slate-500">· {schedulerCtx.scheduleFrequency}</span>
                                    )}
                                </div>
                            </div>
                        )}
                        {schedulerCtx.pickedUpAt && (
                            <div>
                                <div className="text-[9px] font-black uppercase tracking-[0.22em] text-slate-600">Picked Up</div>
                                <div className="mt-0.5 font-bold text-slate-200">{formatTimestamp(schedulerCtx.pickedUpAt)}</div>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* ── Header: title + stat cards ─────────────────────────────── */}
            <div className="flex flex-col gap-6 xl:flex-row xl:items-start xl:justify-between">
                <div className="space-y-3 min-w-0 flex-1">
                    <div className="flex items-center gap-3 text-[10px] font-black uppercase tracking-[0.32em] text-slate-500">
                        <Activity className="h-4 w-4 text-primary" />
                        Agent Execution Console
                    </div>
                    <div>
                        <h3 className="font-outfit text-3xl font-bold tracking-tight text-slate-100">
                            {task?.title || 'No session selected'}
                        </h3>
                        <p className="mt-2 max-w-3xl text-sm text-slate-400">
                            Agent-native session timeline for governed LENS work, capability calls, and trust evidence.
                        </p>
                    </div>
                </div>

                <div className="grid w-full grid-cols-2 gap-3 sm:grid-cols-4 xl:w-auto xl:min-w-[400px] shrink-0">
                    <div className={panelClass}>
                        <div className="text-[10px] font-black uppercase tracking-[0.24em] text-slate-500">Status</div>
                        <div className="mt-2 text-lg font-bold text-slate-100">{session?.status || 'IDLE'}</div>
                        <div className="mt-1 text-xs text-slate-400">{isActive ? 'Live' : 'Archived'}</div>
                    </div>
                    <div className={panelClass}>
                        <div className="text-[10px] font-black uppercase tracking-[0.24em] text-slate-500">Governance</div>
                        <div className="mt-2 text-lg font-bold text-slate-100">{governanceEvents.length} decisions</div>
                        <div className="mt-1 text-xs text-slate-400">Policy enforced</div>
                    </div>
                    <div className={panelClass}>
                        <div className="text-[10px] font-black uppercase tracking-[0.24em] text-slate-500">Capabilities</div>
                        <div className="mt-2 text-lg font-bold text-slate-100">{toolEvents.length} calls</div>
                        <div className="mt-1 text-xs text-slate-400">Mission scoped</div>
                    </div>
                    <div className={panelClass}>
                        <div className="text-[10px] font-black uppercase tracking-[0.24em] text-slate-500">Budget</div>
                        <div className={cn(
                            'mt-2 text-lg font-bold',
                            latestBudget?.exceeded ? 'text-rose-300' : latestBudget?.nearLimit ? 'text-amber-300' : 'text-emerald-300',
                        )}>
                            {latestBudget ? money(latestBudget.sessionRemainingUsd) : '—'}
                        </div>
                        <div className="mt-1 text-xs text-slate-400">
                            {latestBudget ? 'session remaining' : 'waiting for check'}
                        </div>
                    </div>
                </div>
            </div>

            {/* ── Session identity + controls ────────────────────────────── */}
            <div className="flex flex-wrap items-center gap-3 rounded-3xl border border-white/[0.06] bg-black/20 p-4">
                <span className="rounded-full bg-emerald-500/10 px-3 py-1 text-[10px] font-black uppercase tracking-[0.2em] text-emerald-300">
                    {session?.agentRole || 'No role'}
                </span>
                <span className="rounded-full bg-white/[0.04] px-3 py-1 text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">
                    {session?.sessionKey || 'No session key'}
                </span>
                <div className="ml-auto flex items-center gap-3">
                    <button
                        onClick={() => onRetry?.()}
                        disabled={isActive || session?.status !== 'FAILED'}
                        className="flex h-11 items-center gap-2 rounded-2xl border border-white/10 bg-white/5 px-4 text-[10px] font-black uppercase tracking-[0.22em] text-slate-300 disabled:opacity-40"
                    >
                        <RotateCcw className="h-4 w-4" />
                        Retry
                    </button>
                    <button
                        onClick={() => onCancel?.()}
                        disabled={!isActive}
                        className="flex h-11 items-center gap-2 rounded-2xl border border-rose-500/20 bg-rose-500/10 px-4 text-[10px] font-black uppercase tracking-[0.22em] text-rose-300 disabled:opacity-40"
                    >
                        <Square className="h-4 w-4" />
                        Stop
                    </button>
                </div>
                <div className="basis-full rounded-2xl border border-white/[0.06] bg-[#02050d] p-3">
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
                        <div className="min-w-0 flex-1">
                            <div className="mb-2 flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.22em] text-slate-500">
                                <MessageSquareText className="h-3.5 w-3.5 text-primary" />
                                Mid-run update
                            </div>
                            <textarea
                                value={operatorMessage}
                                onChange={(event) => {
                                    setOperatorMessage(event.target.value);
                                    if (operatorMessageState === 'error' || operatorMessageState === 'sent') {
                                        setOperatorMessageState('idle');
                                    }
                                }}
                                onKeyDown={(event) => {
                                    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                                        event.preventDefault();
                                        void sendOperatorMessage();
                                    }
                                }}
                                disabled={!isActive || operatorMessageState === 'sending'}
                                rows={2}
                                placeholder={isActive ? 'Tell the agent what changed. It will apply this before the next model turn.' : 'Start or select a live session to send updates.'}
                                className="w-full resize-none rounded-xl border border-white/[0.06] bg-white/[0.025] px-3 py-2 text-sm text-slate-200 placeholder-slate-600 outline-none focus:border-primary/30 disabled:opacity-50"
                            />
                        </div>
                        <div className="flex items-center gap-3">
                            {operatorMessageState === 'sent' && (
                                <span className="text-[10px] font-black uppercase tracking-[0.18em] text-emerald-300">Queued</span>
                            )}
                            {operatorMessageState === 'error' && (
                                <span className="text-[10px] font-black uppercase tracking-[0.18em] text-rose-300">Failed</span>
                            )}
                            <button
                                onClick={() => void sendOperatorMessage()}
                                disabled={!canSendOperatorMessage || operatorMessageState === 'sending'}
                                className="flex h-10 items-center gap-2 rounded-xl border border-primary/30 bg-primary/10 px-4 text-[10px] font-black uppercase tracking-[0.22em] text-primary hover:bg-primary/15 disabled:opacity-40"
                            >
                                <MessageSquareText className="h-4 w-4" />
                                {operatorMessageState === 'sending' ? 'Sending' : 'Send update'}
                            </button>
                        </div>
                    </div>
                </div>
            </div>

            {/* ── Main 2-column grid ─────────────────────────────────────── */}
            <div className="grid grid-cols-1 gap-6 2xl:grid-cols-[1.1fr_0.9fr] min-w-0">

                {/* Left column */}
                <div className="space-y-6 min-w-0">

                    {/* Live Tool Timeline */}
                    <div className={panelClass}>
                        <div className="mb-4 flex items-center justify-between gap-4">
                            <div className="flex items-center gap-3">
                                <AnimatedLens active={isActive} />
                                <div>
                                    <div className="text-[10px] font-black uppercase tracking-[0.28em] text-slate-500">
                                        Live Tool Timeline
                                    </div>
                                    <div className="mt-1 text-xs text-slate-400">
                                        Ordered tool calls with live status, elapsed time, and result preview.
                                    </div>
                                </div>
                            </div>
                            <div className="rounded-xl bg-white/[0.04] px-3 py-1 text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">
                                {toolEvents.length} calls
                            </div>
                        </div>

                        <div className="rounded-xl border border-white/[0.06] bg-[#02050d] p-3">
                            <LiveToolTimeline events={events} isActive={isActive} />
                        </div>
                    </div>

                    {/* Agent Thought Stream */}
                    <div className={panelClass}>
                        <div className="mb-4 flex items-center justify-between gap-4">
                            <div className="flex items-center gap-3">
                                <Activity className={cn("h-4 w-4", isActive ? "text-primary animate-pulse" : "text-slate-500")} />
                                <div className="text-[10px] font-black uppercase tracking-[0.28em] text-slate-500">
                                    Agent Thought Stream
                                </div>
                            </div>
                            <div className="rounded-full bg-white/[0.04] px-3 py-1 text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">
                                {thoughtStream.length} chars
                            </div>
                        </div>

                        <div className="max-h-[30vh] overflow-auto rounded-3xl border border-white/[0.06] bg-[#02050d] p-5 font-mono text-xs text-slate-300 leading-relaxed whitespace-pre-wrap break-words">
                            {thoughtStream ? (
                                <>
                                    {thoughtStream}
                                    {isActive && <span className="inline-block h-3 w-1.5 bg-primary animate-pulse ml-0.5" />}
                                </>
                            ) : (
                                <div className="py-8 text-center text-xs font-black uppercase tracking-[0.3em] text-slate-500">
                                    {isActive ? 'Waiting for agent thoughts...' : 'No thought stream available.'}
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Workflow Draft Panel — only when step executions are present */}
                    {stepExecutions.length > 0 && (
                        <div className={panelClass}>
                            <div className="mb-4 flex items-center justify-between gap-4">
                                <div className="flex items-center gap-3">
                                    <GitBranch className="h-4 w-4 text-primary" />
                                    <div className="text-[10px] font-black uppercase tracking-[0.28em] text-slate-500">
                                        Workflow Draft
                                    </div>
                                </div>
                                <div className="rounded-full bg-white/[0.04] px-3 py-1 text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">
                                    {stepExecutions.length} steps
                                </div>
                            </div>
                            <div className="space-y-3">
                                {stepExecutions.map((step: any) => (
                                    <div
                                        key={step.id}
                                        className={cn(
                                            'rounded-2xl border p-4',
                                            STEP_STATUS_COLOR[String(step.status)] || STEP_STATUS_COLOR.PENDING,
                                        )}
                                    >
                                        <div className="flex items-start justify-between gap-3">
                                            <div>
                                                <div className="text-sm font-bold text-slate-100">
                                                    {step.sequenceStep?.title || `Step ${step.sequenceStep?.orderIndex ?? '?'}`}
                                                </div>
                                                {step.sequenceStep?.description && (
                                                    <div className="mt-1 text-xs text-slate-400 leading-5">
                                                        {step.sequenceStep.description}
                                                    </div>
                                                )}
                                            </div>
                                            <span className="shrink-0 text-[10px] font-black uppercase tracking-[0.2em]">
                                                {step.status}
                                            </span>
                                        </div>
                                        {step.outputSummary && (
                                            <div className="mt-3 rounded-xl bg-black/20 px-3 py-2 text-xs text-slate-300">
                                                {step.outputSummary}
                                            </div>
                                        )}
                                        <div className="mt-2 flex flex-wrap gap-3 text-[10px] text-slate-500">
                                            {step.selectedCandidateKind && (
                                                <span>{step.selectedCandidateKind}</span>
                                            )}
                                            {step.startedAt && (
                                                <span>Started {formatTimestamp(step.startedAt)}</span>
                                            )}
                                            {step.completedAt && (
                                                <span>Ended {formatTimestamp(step.completedAt)}</span>
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Governed Event Timeline */}
                    <div className={panelClass}>
                        <div className="mb-4 flex items-center justify-between gap-4">
                            <div className="flex items-center gap-3">
                                <MessageSquareText className="h-4 w-4 text-primary" />
                                <div className="text-[10px] font-black uppercase tracking-[0.28em] text-slate-500">
                                    Governed Event Timeline
                                </div>
                            </div>
                            <div className="rounded-full bg-white/[0.04] px-3 py-1 text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">
                                {timeline.length} events
                            </div>
                        </div>

                        <div className="max-h-[50vh] space-y-4 overflow-auto rounded-3xl border border-white/[0.06] bg-[#02050d] p-4">
                            {timeline.length === 0 ? (
                                <div className="py-16 text-center text-xs font-black uppercase tracking-[0.3em] text-slate-500">
                                    No activity yet.
                                </div>
                            ) : (
                                timeline.map((event) => {
                                    const isTrustEvent = event.eventType === 'AGENT_SIGNED_ACTION' || event.eventType === 'AGENT_SIGNED_SUBMISSION';
                                    const isBlocked = event.eventType === 'GOVERNANCE_BLOCKED' || event.eventType === 'TOOL_BLOCKED';
                                    return (
                                        <div
                                            key={event.id}
                                            className={cn(
                                                'rounded-2xl border p-4',
                                                isBlocked    ? 'border-rose-500/20 bg-rose-500/5' :
                                                isTrustEvent ? 'border-violet-500/20 bg-violet-500/5' :
                                                               'border-white/[0.06] bg-white/[0.02]',
                                            )}
                                        >
                                            <div className="flex items-center justify-between gap-3">
                                                <div className="flex items-center gap-2">
                                                    <span className={cn(
                                                        'rounded-full px-3 py-1 text-[10px] font-black uppercase tracking-[0.2em]',
                                                        isBlocked    ? 'bg-rose-500/10 text-rose-400' :
                                                        isTrustEvent ? 'bg-violet-500/10 text-violet-300' :
                                                                       'bg-primary/10 text-primary',
                                                    )}>
                                                        {String(event.eventType || 'EVENT').replaceAll('_', ' ')}
                                                    </span>
                                                    {isTrustEvent && (
                                                        <span className="flex items-center gap-1 rounded-full border border-violet-500/20 bg-violet-500/5 px-2 py-0.5 text-[9px] font-black uppercase tracking-[0.18em] text-violet-400">
                                                            <Fingerprint className="h-2.5 w-2.5" />
                                                            VC
                                                        </span>
                                                    )}
                                                </div>
                                                <span className="text-[10px] font-black uppercase tracking-[0.22em] text-slate-600">
                                                    {formatTimestamp(event.timestamp)}
                                                </span>
                                            </div>
                                            {isTrustEvent && (event.payload as any)?.capability && (
                                                <div className="mt-2 text-[10px] font-black uppercase tracking-[0.18em] text-violet-500">
                                                    {(event.payload as any).capability}
                                                </div>
                                            )}
                                            <pre className="mt-3 whitespace-pre-wrap break-all overflow-x-auto text-sm leading-6 text-slate-200">
                                                {typeof event.payload === 'string' ? event.payload : compactJson(event.payload)}
                                            </pre>
                                        </div>
                                    );
                                })
                            )}
                        </div>
                    </div>

                    {/* Governance + Capability Audit */}
                    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                        <div className={panelClass}>
                            <div className="mb-4 flex items-center gap-3">
                                <Gavel className="h-4 w-4 text-primary" />
                                <div className="text-[10px] font-black uppercase tracking-[0.28em] text-slate-500">
                                    Governance Decisions
                                </div>
                            </div>
                            {governanceEvents.length === 0 ? (
                                <div className="py-10 text-center text-xs font-black uppercase tracking-[0.3em] text-slate-500">
                                    No governance decisions recorded.
                                </div>
                            ) : (
                                <div className="max-h-[35vh] space-y-4 overflow-auto">
                                    {governanceEvents.map((event) => (
                                        <div key={event.id} className="rounded-2xl border border-white/[0.06] bg-black/20 p-4">
                                            <div className="text-[10px] font-black uppercase tracking-[0.2em] text-primary">
                                                {String(event.eventType).replaceAll('_', ' ')}
                                            </div>
                                            <pre className="mt-3 whitespace-pre-wrap break-all overflow-x-auto rounded-xl bg-black/20 p-3 text-[10px] text-slate-400">
                                                {compactJson(event.payload)}
                                            </pre>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>

                        <div className={panelClass}>
                            <div className="mb-4 flex items-center gap-3">
                                <History className="h-4 w-4 text-primary" />
                                <div className="text-[10px] font-black uppercase tracking-[0.28em] text-slate-500">
                                    Capability Audit
                                </div>
                            </div>
                            {toolEvents.length === 0 ? (
                                <div className="py-10 text-center text-xs font-black uppercase tracking-[0.3em] text-slate-500">
                                    No capability calls.
                                </div>
                            ) : (
                                <div className="max-h-[35vh] space-y-4 overflow-auto">
                                    {toolEvents.map((event) => {
                                        const p = event.payload as any;
                                        const unavailable = p?.result?.capabilityUnavailable ?? p?.capabilityUnavailable;
                                        const usedFallback = p?.result?.metadata?.usedFallback;
                                        const isCompleted = event.eventType === 'TOOL_COMPLETED';

                                        if (unavailable) {
                                            return (
                                                <div key={event.id} className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4">
                                                    <div className="flex items-start gap-3">
                                                        <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-amber-500/10">
                                                            <AlertTriangle className="h-4 w-4 text-amber-400" />
                                                        </div>
                                                        <div className="flex-1 min-w-0">
                                                            <div className="flex items-center justify-between gap-2">
                                                                <span className="font-bold text-amber-300 text-sm">
                                                                    Capability Unavailable
                                                                </span>
                                                                <span className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-600">
                                                                    {formatTimestamp(event.timestamp)}
                                                                </span>
                                                            </div>
                                                            <div className="mt-1 text-xs text-amber-200/80 font-mono">
                                                                {unavailable.capabilityName}
                                                            </div>
                                                            <p className="mt-2 text-xs text-slate-300">
                                                                {unavailable.missingMessage}
                                                            </p>
                                                            {unavailable.instructions && (
                                                                <div className="mt-3 rounded-xl border border-amber-500/20 bg-black/30 p-3">
                                                                    <div className="flex items-center gap-2 mb-2">
                                                                        <Settings className="h-3 w-3 text-amber-400" />
                                                                        <span className="text-[10px] font-black uppercase tracking-[0.2em] text-amber-500">
                                                                            Setup Required
                                                                        </span>
                                                                    </div>
                                                                    <p className="text-xs text-slate-400 leading-relaxed">
                                                                        {unavailable.instructions}
                                                                    </p>
                                                                    {unavailable.configKey && (
                                                                        <code className="mt-2 block rounded-lg bg-black/40 px-2 py-1 text-[10px] text-primary font-mono">
                                                                            {unavailable.configKey}
                                                                        </code>
                                                                    )}
                                                                    {unavailable.selfServiceable && (
                                                                        <span className="mt-2 inline-block rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-black uppercase tracking-[0.15em] text-emerald-400 border border-emerald-500/20">
                                                                            Self-serviceable
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            )}
                                                            {unavailable.fallbackCapability && (
                                                                <div className="mt-2 flex items-center gap-1.5 text-[10px] text-slate-500">
                                                                    <GitBranch className="h-3 w-3" />
                                                                    Auto-routed to fallback: <span className="font-mono text-slate-400">{unavailable.fallbackCapability}</span>
                                                                </div>
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>
                                            );
                                        }

                                        return (
                                            <div key={event.id} className={cn(
                                                'rounded-2xl border p-4',
                                                isCompleted
                                                    ? 'border-emerald-500/20 bg-emerald-500/[0.03]'
                                                    : 'border-white/[0.06] bg-black/20'
                                            )}>
                                                <div className="flex items-center justify-between gap-3">
                                                    <div className="flex items-center gap-2">
                                                        {isCompleted
                                                            ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                                                            : <Activity className="h-3.5 w-3.5 text-primary" />
                                                        }
                                                        <span className="font-bold text-slate-200">
                                                            {p?.capabilityName || p?.toolCallId || 'Capability'}
                                                        </span>
                                                        {usedFallback && (
                                                            <span className="rounded-full bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-[0.15em] text-amber-400 border border-amber-500/20">
                                                                fallback
                                                            </span>
                                                        )}
                                                    </div>
                                                    <span className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-600">
                                                        {formatTimestamp(event.timestamp)}
                                                    </span>
                                                </div>
                                                <pre className="mt-3 whitespace-pre-wrap break-all overflow-x-auto rounded-xl bg-black/20 p-3 text-[10px] text-slate-400">
                                                    {compactJson(p)}
                                                </pre>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    </div>
                </div>

                {/* Right column */}
                <div className="space-y-6 min-w-0">

                    {/* Agent Briefing Panel */}
                    <div className={panelClass}>
                        <div className="mb-4 flex items-center gap-3">
                            <BookOpen className="h-4 w-4 text-primary" />
                            <div className="text-[10px] font-black uppercase tracking-[0.28em] text-slate-500">
                                Agent Briefing
                            </div>
                        </div>
                        <div className="space-y-4">
                            <div className="rounded-2xl border border-white/[0.06] bg-black/20 p-4">
                                <div className="text-[9px] font-black uppercase tracking-[0.22em] text-slate-500">Role</div>
                                <div className="mt-1 font-bold text-emerald-300 uppercase tracking-wider">
                                    {agentRole || '—'}
                                </div>
                            </div>
                            {task?.description ? (
                                <div className="rounded-2xl border border-white/[0.06] bg-black/20 p-4">
                                    <div className="mb-2 text-[9px] font-black uppercase tracking-[0.22em] text-slate-500">Description</div>
                                    <div className="text-xs leading-6 text-slate-300 whitespace-pre-wrap">{task.description}</div>
                                </div>
                            ) : null}
                            {task?.narration ? (
                                <div className="rounded-2xl border border-primary/10 bg-primary/5 p-4">
                                    <div className="mb-2 text-[9px] font-black uppercase tracking-[0.22em] text-slate-500">Agent Narration</div>
                                    <div className="text-xs leading-6 text-slate-200 whitespace-pre-wrap">{task.narration}</div>
                                </div>
                            ) : null}
                            {!task?.description && !task?.narration && (
                                <div className="py-8 text-center text-[10px] font-black uppercase tracking-[0.28em] text-slate-600">
                                    No briefing content.
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Capability Setup Requests — agent-initiated setup approvals */}
                    {capabilitySetupRequests.length > 0 && (
                        <div className="rounded-3xl border border-primary/30 bg-primary/[0.04] p-6">
                            <div className="mb-4 flex items-center gap-3">
                                <Settings className="h-4 w-4 text-primary" />
                                <div className="text-[10px] font-black uppercase tracking-[0.28em] text-slate-400">
                                    Capability Setup Requests
                                </div>
                                <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-black text-primary">
                                    {capabilitySetupRequests.length}
                                </span>
                            </div>
                            <div className="space-y-3">
                                {capabilitySetupRequests.map((event) => {
                                    const p = event.payload as any;
                                    const approvalState = setupApprovalState[event.id];
                                    const handleApprove = async () => {
                                        setSetupApprovalState((prev) => ({
                                            ...prev,
                                            [event.id]: { status: 'approving', message: 'Approving setup and resuming session...' },
                                        }));
                                        try {
                                            await api.post(`/toolsets/${encodeURIComponent(p.toolset)}/enable`);
                                            if (session?.id && session?.status === 'BLOCKED') {
                                                await api.post(`/agents/sessions/${session.id}/approve-checkpoint`, {
                                                    checkpointId: session.summary?.pendingToolCallId,
                                                    taskId: session.taskId,
                                                });
                                            }
                                            setSetupApprovalState((prev) => ({
                                                ...prev,
                                                [event.id]: { status: 'approved', message: 'Approved. Agent session is resuming.' },
                                            }));
                                        } catch (err) {
                                            console.error('Approval failed', err);
                                            const message = err && typeof err === 'object' && 'response' in err
                                                ? String((err as any).response?.data?.message || (err as any).response?.data?.error || 'Approval failed.')
                                                : 'Approval failed.';
                                            setSetupApprovalState((prev) => ({
                                                ...prev,
                                                [event.id]: { status: 'error', message },
                                            }));
                                        }
                                    };
                                    return (
                                        <div key={event.id} className="rounded-2xl border border-primary/20 bg-black/30 p-4">
                                            <div className="flex items-start justify-between gap-3">
                                                <div className="flex-1 min-w-0">
                                                    <div className="flex items-center gap-2">
                                                        <span className="font-bold text-primary text-sm font-mono">{p.toolset}</span>
                                                        {p.urgency === 'high' && (
                                                            <span className="rounded-full bg-rose-500/10 border border-rose-500/20 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-[0.15em] text-rose-400">high urgency</span>
                                                        )}
                                                        {p.selfServiceable && (
                                                            <span className="rounded-full bg-emerald-500/10 border border-emerald-500/20 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-[0.15em] text-emerald-400">self-serviceable</span>
                                                        )}
                                                    </div>
                                                    <p className="mt-1 text-xs text-slate-300">{p.reason}</p>
                                                    <p className="mt-2 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-500">
                                                        Platform approval: Admin
                                                    </p>
                                                    {p.setupInstructions && (
                                                        <p className="mt-2 text-[10px] text-slate-500 leading-relaxed">{p.setupInstructions}</p>
                                                    )}
                                                </div>
                                            </div>
                                            <div className="mt-3 flex items-center gap-2">
                                                {currentUser?.role === 'ADMIN' && (
                                                    <button
                                                        onClick={handleApprove}
                                                        disabled={approvalState?.status === 'approving' || approvalState?.status === 'approved'}
                                                        className="rounded-xl bg-emerald-500/10 border border-emerald-500/20 px-3 py-1.5 text-[10px] font-black uppercase tracking-[0.15em] text-emerald-400 hover:bg-emerald-500/20 transition-colors"
                                                    >
                                                        Enable Toolset
                                                    </button>
                                                )}
                                                <span className="text-[10px] text-slate-600 ml-auto">{formatTimestamp(event.timestamp)}</span>
                                            </div>
                                            {approvalState?.message && (
                                                <div className={cn(
                                                    'mt-3 rounded-xl border px-3 py-2 text-[10px] font-bold tracking-[0.08em]',
                                                    approvalState.status === 'error'
                                                        ? 'border-rose-500/20 bg-rose-500/10 text-rose-300'
                                                        : approvalState.status === 'approved'
                                                            ? 'border-emerald-500/20 bg-emerald-500/10 text-emerald-300'
                                                            : 'border-primary/20 bg-primary/10 text-primary',
                                                )}>
                                                    {approvalState.message}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    {/* Capability Preview */}
                    <div className={panelClass}>
                        <div className="mb-4 flex items-center gap-3">
                            <Zap className="h-4 w-4 text-amber-300" />
                            <div className="text-[10px] font-black uppercase tracking-[0.28em] text-slate-500">
                                Available Capabilities
                            </div>
                        </div>
                        <div className="flex flex-wrap gap-2">
                            {capabilities.map((cap: string) => (
                                <span
                                    key={cap}
                                    className="rounded-full border border-white/[0.08] bg-white/[0.03] px-3 py-1 text-[10px] font-black uppercase tracking-[0.18em] text-slate-400"
                                >
                                    {cap.replaceAll('_', ' ')}
                                </span>
                            ))}
                        </div>
                    </div>

                    {/* Visual Evidence Panel — only shown when evidence events exist */}
                    {evidenceEvents.length > 0 && (
                        <div className={panelClass}>
                            <div className="mb-4 flex items-center justify-between gap-4">
                                <div className="flex items-center gap-3">
                                    <Image className="h-4 w-4 text-sky-400" />
                                    <div className="text-[10px] font-black uppercase tracking-[0.28em] text-slate-500">
                                        Visual Evidence
                                    </div>
                                </div>
                                <div className="rounded-full bg-sky-500/10 px-3 py-1 text-[10px] font-black uppercase tracking-[0.2em] text-sky-300">
                                    {evidenceEvents.length} submitted
                                </div>
                            </div>
                            <div className="space-y-3">
                                {evidenceEvents.map((event) => (
                                    <div key={event.id} className="rounded-2xl border border-sky-500/15 bg-sky-500/5 p-4">
                                        <div className="text-xs font-bold text-slate-200 break-all">
                                            {event.payload?.description || 'Evidence submitted'}
                                        </div>
                                        {event.payload?.imageUrl && (
                                            <a
                                                href={event.payload.imageUrl}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="mt-2 block text-[10px] font-black uppercase tracking-[0.2em] text-sky-400 hover:underline"
                                            >
                                                View Image
                                            </a>
                                        )}
                                        {event.payload?.hash && (
                                            <div className="mt-2 font-mono text-[9px] text-slate-500 break-all">
                                                SHA: {event.payload.hash}
                                            </div>
                                        )}
                                        <div className="mt-2 text-[9px] text-slate-600">
                                            {formatTimestamp(event.timestamp)}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Run Receipts Drawer */}
                    {session?.sessionKey && (
                        <RunReceiptsDrawer sessionKey={session.sessionKey} />
                    )}

                    {/* Cognitive Trust Drawer */}
                    {session?.id && (
                        <CognitiveTrustDrawer sessionId={session.id} />
                    )}

                    {/* Trust Verification */}
                    <div className={panelClass}>
                        <div className="mb-4 flex items-center gap-3">
                            <ShieldCheck className="h-4 w-4 text-emerald-400" />
                            <div className="text-[10px] font-black uppercase tracking-[0.28em] text-slate-500">
                                Trust Verification
                            </div>
                        </div>
                        <div className="space-y-4">
                            <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/5 p-4">
                                <div className="flex items-center gap-2 text-xs font-bold text-emerald-400">
                                    <ShieldCheck className="h-3 w-3" />
                                    Agent Identity
                                </div>
                                <div className="mt-2 break-all font-mono text-[10px] text-slate-400">
                                    {session?.agentDid || session?.agent?.did || 'Not attached to this session payload'}
                                </div>
                            </div>
                            <div className="rounded-2xl border border-white/[0.06] bg-black/20 p-4">
                                <div className="mb-2 flex items-center justify-between">
                                    <div className="text-[10px] font-black uppercase tracking-[0.24em] text-slate-500">
                                        Forensic Center
                                    </div>
                                    <FileText className="h-3 w-3 text-primary" />
                                </div>
                                <button
                                    className="w-full rounded-xl border border-primary/20 bg-primary/10 py-2 text-[10px] font-black uppercase tracking-[0.2em] text-primary transition-all hover:bg-primary hover:text-black disabled:opacity-40"
                                    disabled={!taskId}
                                    onClick={() => taskId && window.open(`/api/admin/forensics/tasks/${taskId}/certificate`, '_blank')}
                                >
                                    Open Audit Certificate
                                </button>
                            </div>
                            <div className="rounded-2xl border border-white/[0.06] bg-black/20 p-4">
                                <div className="text-[10px] font-black uppercase tracking-[0.24em] text-slate-500">DLT Proof</div>
                                <div className="mt-2 flex items-center justify-between text-xs">
                                    <span className="text-slate-400">Ledger</span>
                                    <span className="text-slate-200">Hyperledger Fabric / Mock</span>
                                </div>
                                <div className="mt-1 flex items-center justify-between text-xs">
                                    <span className="text-slate-400">Receipts</span>
                                    <span className="font-bold text-emerald-400">{ledgerHistory.length}</span>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Institutional Ledger Trace */}
                    <div className={panelClass}>
                        <div className="mb-4 flex items-center gap-3">
                            <Database className="h-4 w-4 text-emerald-400" />
                            <div className="text-[10px] font-black uppercase tracking-[0.28em] text-slate-500">
                                Institutional Ledger Trace
                            </div>
                        </div>
                        <div className="custom-scrollbar max-h-[35vh] space-y-3 overflow-auto pr-2">
                            {ledgerHistory.length === 0 ? (
                                <div className="rounded-2xl border border-dashed border-white/10 py-8 text-center text-[10px] font-black uppercase tracking-[0.2em] text-slate-600">
                                    No ledger anchors yet.
                                </div>
                            ) : (
                                [...ledgerHistory].reverse().map((entry: any, index: number) => (
                                    <div key={entry.id || index} className="rounded-2xl border border-white/[0.06] bg-black/40 p-3">
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="text-[10px] font-black uppercase tracking-widest text-emerald-400">
                                                {entry.newState || entry.eventType || 'STATE'}
                                            </span>
                                            <span className="font-mono text-[9px] text-slate-500">
                                                {formatTimestamp(entry.timestamp)}
                                            </span>
                                        </div>
                                        <div className="mt-2 truncate font-mono text-[10px] text-slate-300">
                                            TX: {String(entry.id || entry.txId || 'unknown').slice(0, 32)}
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>
                    </div>

                    {/* Session Lifecycle */}
                    <div className={panelClass}>
                        <div className="mb-4 flex items-center gap-3">
                            <ShieldAlert className="h-4 w-4 text-amber-300" />
                            <div className="text-[10px] font-black uppercase tracking-[0.28em] text-slate-500">
                                Session Lifecycle
                            </div>
                        </div>
                        <div className="space-y-4">
                            <div className="flex items-center justify-between text-xs">
                                <span className="text-[10px] uppercase tracking-widest text-slate-400">Started</span>
                                <span className="font-bold text-slate-200">{formatTimestamp(session?.startedAt)}</span>
                            </div>
                            <div className="flex items-center justify-between text-xs">
                                <span className="text-[10px] uppercase tracking-widest text-slate-400">Ended</span>
                                <span className="font-bold text-slate-200">{formatTimestamp(session?.endedAt)}</span>
                            </div>
                            <div className="flex items-center justify-between text-xs">
                                <span className="text-[10px] uppercase tracking-widest text-slate-400">Last Event</span>
                                <span className="font-bold text-slate-200">{formatTimestamp(timeline[0]?.timestamp)}</span>
                            </div>
                            <div className="flex items-center justify-between text-xs">
                                <span className="text-[10px] uppercase tracking-widest text-slate-400">Event Count</span>
                                <span className="font-bold text-slate-200">{timeline.length}</span>
                            </div>
                        </div>
                    </div>

                    {session?.status === 'COMPLETED' && (
                        <div className="rounded-3xl border border-emerald-500/20 bg-emerald-500/5 p-5">
                            <div className="flex items-center gap-3 text-sm font-bold text-emerald-300">
                                <CheckCircle2 className="h-4 w-4" />
                                Agent run completed
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

export default AgentRunConsole;
