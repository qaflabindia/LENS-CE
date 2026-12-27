import React, { useState, useEffect, useCallback } from 'react';
import {
    Wrench, ShieldCheck, ShieldAlert, CheckCircle2,
    XCircle, Loader2, AlertTriangle, User, Clock, ChevronRight,
    Code2, Globe, FileText, Mail, Server, Terminal, Search, Bot,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import Layout from '../components/layout/Layout';
import api from '../lib/api';
import { useAuthStore } from '../store/authStore';
import { cn } from '../lib/utils';

// ── Types ─────────────────────────────────────────────────────────────────────

interface Toolset {
    name: string;
    label: string;
    description: string;
    selfServiceable: boolean;
    setupInstructions: string;
    enabled: boolean;
    managedInDb: boolean;
    addedByUserId: string | null;
    addedByRole: string | null;
    addedAt: string | null;
    removedByUserId: string | null;
    removedAt: string | null;
    notes: string | null;
}

// ── Risk configuration per toolset ────────────────────────────────────────────

const RISK: Record<string, { level: 'low' | 'medium' | 'high' | 'critical'; label: string }> = {
    pdf_renderer:       { level: 'low',      label: 'Low' },
    pdf_renderer_rich:  { level: 'low',      label: 'Low' },
    internet_access:    { level: 'low',      label: 'Low' },
    email_sender:       { level: 'medium',   label: 'Medium' },
    mcp:                { level: 'medium',   label: 'Medium' },
    internet_search:    { level: 'medium',   label: 'Medium' },
    code_executor:      { level: 'high',     label: 'High' },
    browser:            { level: 'high',     label: 'High' },
    terminal:           { level: 'critical', label: 'Critical' },
};

const ICON: Record<string, React.ElementType> = {
    pdf_renderer:       FileText,
    pdf_renderer_rich:  FileText,
    internet_access:    Globe,
    email_sender:       Mail,
    mcp:                Server,
    internet_search:    Search,
    code_executor:      Code2,
    browser:            Bot,
    terminal:           Terminal,
};

const riskColors = {
    low:      { badge: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400', dot: 'bg-emerald-400' },
    medium:   { badge: 'border-amber-500/30 bg-amber-500/10 text-amber-400',       dot: 'bg-amber-400' },
    high:     { badge: 'border-orange-500/30 bg-orange-500/10 text-orange-400',    dot: 'bg-orange-400' },
    critical: { badge: 'border-rose-500/30 bg-rose-500/10 text-rose-400',          dot: 'bg-rose-400' },
};

// ── Helpers ───────────────────────────────────────────────────────────────────

const formatDate = (iso: string | null) => {
    if (!iso) return '—';
    return new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

const roleLabel = (role: string | null) => {
    if (role === 'SOVEREIGN_ADMIN') return 'Sovereign Admin';
    if (role === 'ADMIN') return 'Admin';
    return role ?? '—';
};

// ── Component ─────────────────────────────────────────────────────────────────

const ToolsHubPage: React.FC = () => {
    const { user } = useAuthStore();
    const isSovereign = user?.role === 'SOVEREIGN_ADMIN';
    const isAdmin = user?.role === 'ADMIN' || isSovereign;

    const [toolsets, setToolsets] = useState<Toolset[]>([]);
    const [selected, setSelected] = useState<Toolset | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [actionLoading, setActionLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [confirmAction, setConfirmAction] = useState<{ type: 'enable' | 'disable'; toolset: Toolset } | null>(null);
    const selectedName = selected?.name;

    const fetchToolsets = useCallback(async () => {
        try {
            setIsLoading(true);
            const res = await api.get('/toolsets');
            const data: Toolset[] = res.data.data || [];
            setToolsets(data);
            // Refresh selected panel
            if (selectedName) {
                const refreshed = data.find((t) => t.name === selectedName);
                if (refreshed) setSelected(refreshed);
            }
        } catch {
            setError('Failed to load toolsets');
        } finally {
            setIsLoading(false);
        }
    }, [selectedName]);

    useEffect(() => { fetchToolsets(); }, [fetchToolsets]);

    const handleToggle = async (toolset: Toolset, enable: boolean) => {
        const risk = RISK[toolset.name]?.level ?? 'low';
        if ((risk === 'high' || risk === 'critical') && !confirmAction) {
            setConfirmAction({ type: enable ? 'enable' : 'disable', toolset });
            return;
        }
        setConfirmAction(null);
        setActionLoading(true);
        setError(null);
        try {
            await api.post(`/toolsets/${toolset.name}/${enable ? 'enable' : 'disable'}`);
            await fetchToolsets();
        } catch (err: any) {
            setError(err.response?.data?.message || `Failed to ${enable ? 'enable' : 'disable'} toolset`);
        } finally {
            setActionLoading(false);
        }
    };

    const enabledCount = toolsets.filter((t) => t.enabled).length;

    return (
        <Layout>
            <div className="flex h-full flex-col overflow-hidden">
                {/* ── Header ── */}
                <div className="border-b border-white/[0.06] bg-[#060917] px-8 py-6">
                    <div className="flex items-center justify-between">
                        <div className="space-y-1">
                            <div className="flex items-center gap-3">
                                <div className="rounded-xl border border-primary/20 bg-primary/10 p-2 text-primary">
                                    <Wrench className="h-5 w-5" />
                                </div>
                                <h1 className="text-2xl font-black uppercase tracking-[0.12em] text-slate-100">
                                    Tools Hub
                                </h1>
                            </div>
                            <p className="text-xs text-slate-500">
                                Manage system-level capability toolsets available to all agents.
                                {!isSovereign && ' Admins can enable toolsets. Only Sovereign Admin can disable.'}
                            </p>
                        </div>
                        <div className="flex items-center gap-4">
                            <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-2 text-center">
                                <div className="text-lg font-black text-emerald-400">{enabledCount}</div>
                                <div className="text-[9px] font-black uppercase tracking-widest text-slate-500">Active</div>
                            </div>
                            <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-2 text-center">
                                <div className="text-lg font-black text-slate-400">{toolsets.length - enabledCount}</div>
                                <div className="text-[9px] font-black uppercase tracking-widest text-slate-500">Inactive</div>
                            </div>
                        </div>
                    </div>
                </div>

                {/* ── Body ── */}
                <div className="flex flex-1 overflow-hidden">
                    {/* Left — toolset list */}
                    <div className="flex w-80 shrink-0 flex-col overflow-y-auto border-r border-white/[0.06] bg-[#060917]">
                        {isLoading ? (
                            <div className="flex flex-1 items-center justify-center">
                                <Loader2 className="h-6 w-6 animate-spin text-primary" />
                            </div>
                        ) : (
                            <div className="space-y-1 p-3">
                                {toolsets.map((t) => {
                                    const risk = RISK[t.name] ?? { level: 'low', label: 'Low' };
                                    const Icon = ICON[t.name] ?? Wrench;
                                    const rc = riskColors[risk.level];
                                    const isSelected = selected?.name === t.name;
                                    return (
                                        <button
                                            key={t.name}
                                            onClick={() => setSelected(t)}
                                            className={cn(
                                                'group flex w-full items-center gap-3 rounded-xl border px-3 py-3 text-left transition-all',
                                                isSelected
                                                    ? 'border-primary/30 bg-primary/[0.08]'
                                                    : 'border-transparent hover:border-white/[0.06] hover:bg-white/[0.02]',
                                            )}
                                        >
                                            <div className={cn(
                                                'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border',
                                                t.enabled
                                                    ? 'border-emerald-500/20 bg-emerald-500/10 text-emerald-400'
                                                    : 'border-white/[0.06] bg-white/[0.02] text-slate-500',
                                            )}>
                                                <Icon className="h-4 w-4" />
                                            </div>
                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center justify-between gap-2">
                                                    <span className="truncate text-[11px] font-bold uppercase tracking-widest text-slate-200">
                                                        {t.label}
                                                    </span>
                                                    <span className={cn('shrink-0 rounded-md border px-1.5 py-0.5 text-[8px] font-black uppercase tracking-widest', rc.badge)}>
                                                        {risk.label}
                                                    </span>
                                                </div>
                                                <div className="flex items-center gap-1.5 mt-0.5">
                                                    <div className={cn('h-1.5 w-1.5 rounded-full', t.enabled ? 'bg-emerald-400' : 'bg-slate-600')} />
                                                    <span className="text-[10px] text-slate-500">{t.enabled ? 'Enabled' : 'Disabled'}</span>
                                                </div>
                                            </div>
                                            <ChevronRight className={cn('h-3.5 w-3.5 shrink-0 text-slate-600 transition-transform', isSelected && 'text-primary rotate-90')} />
                                        </button>
                                    );
                                })}
                            </div>
                        )}
                    </div>

                    {/* Right — detail panel */}
                    <div className="flex-1 overflow-y-auto p-8">
                        <AnimatePresence mode="wait">
                            {selected ? (
                                <motion.div
                                    key={selected.name}
                                    initial={{ opacity: 0, y: 12 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    exit={{ opacity: 0, y: -8 }}
                                    className="max-w-2xl space-y-8"
                                >
                                    {/* Title row */}
                                    {(() => {
                                        const risk = RISK[selected.name] ?? { level: 'low', label: 'Low' };
                                        const rc = riskColors[risk.level];
                                        const Icon = ICON[selected.name] ?? Wrench;
                                        return (
                                            <div className="flex items-start gap-4">
                                                <div className={cn(
                                                    'flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border',
                                                    selected.enabled
                                                        ? 'border-emerald-500/20 bg-emerald-500/10 text-emerald-400'
                                                        : 'border-white/[0.06] bg-white/[0.02] text-slate-500',
                                                )}>
                                                    <Icon className="h-6 w-6" />
                                                </div>
                                                <div className="flex-1 space-y-1">
                                                    <div className="flex items-center gap-3 flex-wrap">
                                                        <h2 className="text-lg font-black uppercase tracking-widest text-slate-100">{selected.label}</h2>
                                                        <span className={cn('rounded-md border px-2 py-0.5 text-[9px] font-black uppercase tracking-widest', rc.badge)}>
                                                            {risk.label} Risk
                                                        </span>
                                                        {selected.enabled ? (
                                                            <span className="flex items-center gap-1 rounded-md border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 text-[9px] font-black uppercase tracking-widest text-emerald-400">
                                                                <CheckCircle2 className="h-3 w-3" /> Enabled
                                                            </span>
                                                        ) : (
                                                            <span className="flex items-center gap-1 rounded-md border border-slate-600/30 bg-slate-600/10 px-2 py-0.5 text-[9px] font-black uppercase tracking-widest text-slate-500">
                                                                <XCircle className="h-3 w-3" /> Disabled
                                                            </span>
                                                        )}
                                                    </div>
                                                    <p className="text-xs text-slate-400 leading-relaxed">{selected.description}</p>
                                                </div>
                                            </div>
                                        );
                                    })()}

                                    {/* Error */}
                                    {error && (
                                        <div className="rounded-xl border border-rose-500/20 bg-rose-500/10 px-4 py-3 text-xs font-medium text-rose-300">
                                            {error}
                                        </div>
                                    )}

                                    {/* Setup instructions (when disabled and not selfServiceable) */}
                                    {!selected.enabled && !selected.selfServiceable && (
                                        <div className="rounded-xl border border-amber-500/20 bg-amber-500/[0.06] p-4 space-y-2">
                                            <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-amber-400">
                                                <AlertTriangle className="h-3.5 w-3.5" /> Server-side setup required
                                            </div>
                                            <p className="text-xs text-slate-400 leading-relaxed">{selected.setupInstructions}</p>
                                        </div>
                                    )}

                                    {/* Audit trail */}
                                    {selected.managedInDb && (
                                        <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-5 space-y-3">
                                            <div className="text-[10px] font-black uppercase tracking-widest text-slate-500">Audit Trail</div>
                                            <div className="grid grid-cols-2 gap-4 text-xs">
                                                <div className="space-y-1">
                                                    <div className="flex items-center gap-1.5 text-slate-500">
                                                        <User className="h-3 w-3" /> Added by
                                                    </div>
                                                    <div className="font-bold text-slate-300">{roleLabel(selected.addedByRole)}</div>
                                                </div>
                                                <div className="space-y-1">
                                                    <div className="flex items-center gap-1.5 text-slate-500">
                                                        <Clock className="h-3 w-3" /> Added on
                                                    </div>
                                                    <div className="font-bold text-slate-300">{formatDate(selected.addedAt)}</div>
                                                </div>
                                                {selected.removedAt && (
                                                    <>
                                                        <div className="space-y-1">
                                                            <div className="flex items-center gap-1.5 text-slate-500">
                                                                <User className="h-3 w-3" /> Removed by
                                                            </div>
                                                            <div className="font-bold text-rose-400">{roleLabel(selected.addedByRole)}</div>
                                                        </div>
                                                        <div className="space-y-1">
                                                            <div className="flex items-center gap-1.5 text-slate-500">
                                                                <Clock className="h-3 w-3" /> Removed on
                                                            </div>
                                                            <div className="font-bold text-rose-400">{formatDate(selected.removedAt)}</div>
                                                        </div>
                                                    </>
                                                )}
                                            </div>
                                        </div>
                                    )}

                                    {/* Action buttons */}
                                    {isAdmin && (
                                        <div className="flex gap-3">
                                            {!selected.enabled && (
                                                <button
                                                    disabled={actionLoading}
                                                    onClick={() => handleToggle(selected, true)}
                                                    className="flex h-12 flex-1 items-center justify-center gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/10 text-sm font-black uppercase tracking-widest text-emerald-400 transition-all hover:bg-emerald-500/20 disabled:opacity-50"
                                                >
                                                    {actionLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                                                    Enable Toolset
                                                </button>
                                            )}
                                            {selected.enabled && isSovereign && (
                                                <button
                                                    disabled={actionLoading}
                                                    onClick={() => handleToggle(selected, false)}
                                                    className="flex h-12 flex-1 items-center justify-center gap-2 rounded-xl border border-rose-500/20 bg-rose-500/10 text-sm font-black uppercase tracking-widest text-rose-400 transition-all hover:bg-rose-500/20 disabled:opacity-50"
                                                >
                                                    {actionLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <XCircle className="h-4 w-4" />}
                                                    Disable Toolset
                                                </button>
                                            )}
                                            {selected.enabled && !isSovereign && (
                                                <div className="flex h-12 flex-1 items-center justify-center gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] text-sm font-bold text-slate-500">
                                                    <ShieldCheck className="h-4 w-4" />
                                                    Only Sovereign Admin can disable
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    {/* Risk warning for sovereign disabling */}
                                    {isSovereign && selected.enabled && (
                                        <div className="rounded-xl border border-white/[0.04] bg-white/[0.01] px-4 py-3 text-[10px] text-slate-600 leading-relaxed">
                                            <ShieldAlert className="inline h-3 w-3 mr-1.5 text-slate-600" />
                                            Disabling a toolset immediately prevents all agents from using its capabilities system-wide. Existing running sessions are not interrupted but future tool calls will fail.
                                        </div>
                                    )}
                                </motion.div>
                            ) : (
                                <motion.div
                                    key="empty"
                                    initial={{ opacity: 0 }}
                                    animate={{ opacity: 1 }}
                                    className="flex h-full flex-col items-center justify-center text-center"
                                >
                                    <div className="rounded-full border border-white/[0.06] bg-white/[0.02] p-6 mb-4">
                                        <Wrench className="h-8 w-8 text-slate-600" />
                                    </div>
                                    <div className="text-sm font-bold uppercase tracking-widest text-slate-600">Select a toolset</div>
                                    <div className="mt-1 text-xs text-slate-700">Choose a toolset from the list to view details and manage its status.</div>
                                </motion.div>
                            )}
                        </AnimatePresence>
                    </div>
                </div>
            </div>

            {/* ── Confirm dialog for high-risk toggles ── */}
            <AnimatePresence>
                {confirmAction && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="fixed inset-0 z-50 flex items-center justify-center bg-[#030612]/80 backdrop-blur-xl"
                    >
                        <motion.div
                            initial={{ scale: 0.95, y: 16 }}
                            animate={{ scale: 1, y: 0 }}
                            exit={{ scale: 0.95, y: 16 }}
                            className="w-full max-w-md rounded-3xl border border-white/10 bg-[#080c1d] p-8 shadow-2xl space-y-6"
                        >
                            <div className="flex items-center gap-3">
                                <div className="rounded-xl border border-amber-500/20 bg-amber-500/10 p-2 text-amber-400">
                                    <AlertTriangle className="h-5 w-5" />
                                </div>
                                <div>
                                    <div className="text-sm font-black uppercase tracking-widest text-slate-100">Confirm Action</div>
                                    <div className="text-xs text-slate-400">This toolset is rated HIGH or CRITICAL risk</div>
                                </div>
                            </div>
                            <p className="text-sm text-slate-300 leading-relaxed">
                                You are about to <strong className={confirmAction.type === 'enable' ? 'text-emerald-400' : 'text-rose-400'}>{confirmAction.type}</strong> the <strong className="text-slate-100">{confirmAction.toolset.label}</strong> toolset. This affects all agents across the platform immediately.
                            </p>
                            <div className="flex gap-3">
                                <button
                                    onClick={() => setConfirmAction(null)}
                                    className="flex h-12 flex-1 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-sm font-bold text-slate-400 hover:bg-white/10"
                                >
                                    Cancel
                                </button>
                                <button
                                    onClick={() => handleToggle(confirmAction.toolset, confirmAction.type === 'enable')}
                                    className={cn(
                                        'flex h-12 flex-1 items-center justify-center rounded-xl border text-sm font-black uppercase tracking-widest transition-all',
                                        confirmAction.type === 'enable'
                                            ? 'border-emerald-500/20 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20'
                                            : 'border-rose-500/20 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20',
                                    )}
                                >
                                    {confirmAction.type === 'enable' ? 'Yes, Enable' : 'Yes, Disable'}
                                </button>
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>
        </Layout>
    );
};

export default ToolsHubPage;
