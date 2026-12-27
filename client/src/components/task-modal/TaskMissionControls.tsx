import { Bot, EyeOff, UserCog } from 'lucide-react';
import { cn } from '../../lib/utils';
import {
    AGENT_AUTHORITY_MODE_OPTIONS,
    type AgentAuthorityMode,
} from './task-modal-types';

export function TaskMissionControls({
    task,
    canEditAuthorityMode,
    agentAuthorityMode,
    isSavingAuthorityMode,
    hasAgenticAccess,
    handleAuthorityModeChange,
    canManageTaskFlow,
    managementReason,
    setManagementReason,
    reassignAssignee,
    setReassignAssignee,
    reassignReviewer,
    setReassignReviewer,
    visibleDoers,
    visibleReviewers,
    handleHold,
    handleReassign,
    handleReopen,
    handleCancelTask,
    isManagingTask,
    canHoldTaskNow,
    canReassignTaskNow,
    canReopenTaskNow,
    canCancelTaskNow,
    canMarkTaskStale,
    showStaleConfirm,
    setShowStaleConfirm,
    isMarkingStale,
    handleMarkStale,
    canRedactTask,
    showRedactConfirm,
    setShowRedactConfirm,
    isRedacting,
    handleRedactTask,
}: {
    task: any;
    canEditAuthorityMode: boolean;
    agentAuthorityMode: AgentAuthorityMode;
    isSavingAuthorityMode: boolean;
    hasAgenticAccess: boolean;
    handleAuthorityModeChange: (mode: AgentAuthorityMode) => void;
    canManageTaskFlow: boolean;
    managementReason: string;
    setManagementReason: (v: string) => void;
    reassignAssignee: string;
    setReassignAssignee: (v: string) => void;
    reassignReviewer: string;
    setReassignReviewer: (v: string) => void;
    visibleDoers: any[];
    visibleReviewers: any[];
    handleHold: () => void;
    handleReassign: () => void;
    handleReopen: () => void;
    handleCancelTask: () => void;
    isManagingTask: boolean;
    canHoldTaskNow: boolean;
    canReassignTaskNow: boolean;
    canReopenTaskNow: boolean;
    canCancelTaskNow: boolean;
    canMarkTaskStale: boolean;
    showStaleConfirm: boolean;
    setShowStaleConfirm: (v: boolean) => void;
    isMarkingStale: boolean;
    handleMarkStale: () => void;
    canRedactTask: boolean;
    showRedactConfirm: boolean;
    setShowRedactConfirm: (v: boolean) => void;
    isRedacting: boolean;
    handleRedactTask: () => void;
}) {
    const authorityModeSelector = canEditAuthorityMode ? (
        <div className="space-y-4 rounded-xl border border-primary/20 bg-primary/[0.04] p-4">
            <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                    <Bot className="w-4 h-4 text-primary shrink-0" />
                    <div className="text-[10px] font-black uppercase tracking-[0.24em] text-primary">Agent Execution Trust</div>
                </div>
                {isSavingAuthorityMode && (
                    <span className="text-[9px] font-black uppercase tracking-[0.18em] text-slate-500">Saving</span>
                )}
            </div>
            <div className="grid gap-2 sm:grid-cols-3 xl:grid-cols-1">
                {AGENT_AUTHORITY_MODE_OPTIONS.map((option) => {
                    const selected = agentAuthorityMode === option.value;
                    const requiresPro = option.value === 'SUPERVISED' || option.value === 'AUTONOMOUS';
                    const locked = requiresPro && !hasAgenticAccess;
                    const slaOnly = option.value === 'AUTONOMOUS' && task.type !== 'SLA';
                    const isDisabled = isSavingAuthorityMode || locked || slaOnly;
                    return (
                        <button
                            key={option.value}
                            type="button"
                            onClick={() => !locked && !slaOnly && handleAuthorityModeChange(option.value)}
                            disabled={isDisabled}
                            title={slaOnly ? 'Autonomous mode is only available for SLA tasks.' : undefined}
                            className={cn(
                                'min-h-[96px] rounded-xl border p-3 text-left transition-colors',
                                locked || slaOnly
                                    ? 'border-white/[0.06] bg-white/[0.01] text-slate-600 cursor-not-allowed'
                                    : selected
                                        ? 'border-primary/40 bg-primary/10 text-slate-100'
                                        : 'border-white/10 bg-white/[0.03] text-slate-300 hover:border-primary/30 hover:bg-primary/[0.05] disabled:opacity-50',
                            )}
                        >
                            <span className="flex items-center gap-2">
                                <span className={cn(
                                    'flex h-4 w-4 items-center justify-center rounded-full border',
                                    locked || slaOnly ? 'border-slate-700' : selected ? 'border-primary' : 'border-slate-600',
                                )}>
                                    {!locked && !slaOnly && selected && <span className="h-2 w-2 rounded-full bg-primary" />}
                                    {locked && <span className="text-[8px]">🔒</span>}
                                </span>
                                <span className="text-[11px] font-black uppercase tracking-[0.18em]">{option.label}</span>
                                {locked && (
                                    <span className="ml-auto text-[8px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded bg-primary/10 text-primary/60 border border-primary/20">PRO</span>
                                )}
                                {slaOnly && (
                                    <span className="ml-auto text-[8px] font-black uppercase tracking-wider px-1.5 py-0.5 rounded bg-white/[0.04] text-slate-600 border border-white/[0.06]">SLA only</span>
                                )}
                            </span>
                            <span className="mt-2 block text-[11px] leading-5 text-slate-500">
                                {locked
                                    ? 'Upgrade to unlock agentic execution modes.'
                                    : slaOnly
                                        ? 'Only available for SLA tasks.'
                                        : option.description}
                            </span>
                        </button>
                    );
                })}
            </div>
            {!hasAgenticAccess && (
                <p className="text-[9px] text-slate-600 text-center pt-1">
                    Supervised & Autonomous modes require a PRO subscription.{' '}
                    <a href="/admin?tab=subscription" className="text-primary/70 hover:text-primary underline underline-offset-2">Subscribe</a>
                </p>
            )}
        </div>
    ) : null;

    return (
        <div className="space-y-5 rounded-[2rem] border border-white/[0.06] bg-[#060917] p-6">
            <div className="flex items-center gap-3">
                <div className="rounded-2xl border border-amber-500/15 bg-amber-500/10 p-3 text-amber-300">
                    <UserCog className="w-5 h-5" />
                </div>
                <div>
                    <div className="text-[10px] font-black uppercase tracking-[0.24em] text-amber-300">Mission Controls</div>
                </div>
            </div>

            {authorityModeSelector}

            {canManageTaskFlow ? (
                <div className="space-y-4">
                    <textarea
                        value={managementReason}
                        onChange={(event) => setManagementReason(event.target.value)}
                        rows={3}
                        placeholder="Reason for hold, reopen, reassignment, or stale suppression"
                        className="w-full rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-primary/40 focus:outline-none"
                    />

                    <div className="grid gap-3 sm:grid-cols-2">
                        <select
                            value={reassignAssignee}
                            onChange={(event) => setReassignAssignee(event.target.value)}
                            className="rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm text-slate-100 focus:border-primary/40 focus:outline-none"
                        >
                            <option value="">Select Doer</option>
                            {visibleDoers.map((entry) => (
                                <option key={entry.id} value={entry.id}>
                                    {[entry.firstName, entry.lastName].filter(Boolean).join(' ') || entry.email}
                                </option>
                            ))}
                        </select>
                        <select
                            value={reassignReviewer}
                            onChange={(event) => setReassignReviewer(event.target.value)}
                            className="rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm text-slate-100 focus:border-primary/40 focus:outline-none"
                        >
                            <option value="">Keep Reviewer</option>
                            {visibleReviewers.map((entry) => (
                                <option key={entry.id} value={entry.id}>
                                    {[entry.firstName, entry.lastName].filter(Boolean).join(' ') || entry.email}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                        <button
                            onClick={handleHold}
                            disabled={isManagingTask || !canHoldTaskNow}
                            className="h-12 rounded-2xl border border-amber-500/20 bg-amber-500/10 text-xs font-black uppercase tracking-[0.18em] text-amber-300 disabled:opacity-50"
                        >
                            Hold
                        </button>
                        <button
                            onClick={handleReassign}
                            disabled={isManagingTask || !canReassignTaskNow}
                            className="h-12 rounded-2xl border border-white/10 bg-white/[0.03] text-xs font-black uppercase tracking-[0.18em] text-slate-100 disabled:opacity-50"
                        >
                            Reassign
                        </button>
                        <button
                            onClick={handleReopen}
                            disabled={isManagingTask || !canReopenTaskNow}
                            className="h-12 rounded-2xl border border-primary/20 bg-primary/10 text-xs font-black uppercase tracking-[0.18em] text-primary disabled:opacity-50"
                        >
                            Reopen
                        </button>
                        <button
                            onClick={handleCancelTask}
                            disabled={isManagingTask || !canCancelTaskNow}
                            className="h-12 rounded-2xl border border-rose-500/20 bg-rose-500/10 text-xs font-black uppercase tracking-[0.18em] text-rose-300 disabled:opacity-50"
                        >
                            Cancel
                        </button>
                    </div>

                    {canMarkTaskStale && (
                        <div className="space-y-3 rounded-2xl border border-amber-500/20 bg-amber-500/10 px-4 py-4">
                            <div className="flex items-start gap-3">
                                <EyeOff className="mt-0.5 h-4 w-4 text-amber-300" />
                                <div>
                                    <div className="text-xs font-black uppercase tracking-[0.18em] text-amber-300">Suppress From Display</div>
                                    <p className="mt-1 text-xs leading-relaxed text-slate-400">
                                        Mark this task stale to hide it from normal task boards and reports without deleting its records.
                                    </p>
                                </div>
                            </div>

                            {showStaleConfirm ? (
                                <div className="space-y-2">
                                    {!managementReason.trim() && (
                                        <p className="text-[10px] text-amber-400/80 font-semibold tracking-wide">
                                            Enter a reason above to confirm
                                        </p>
                                    )}
                                    <div className="flex gap-2">
                                        <button
                                            onClick={handleMarkStale}
                                            disabled={isMarkingStale || !managementReason.trim()}
                                            className="flex-1 h-10 rounded-xl border border-amber-500/30 bg-amber-500/20 text-xs font-black uppercase tracking-[0.18em] text-amber-300 disabled:opacity-50"
                                        >
                                            {isMarkingStale ? 'Marking...' : 'Confirm Stale'}
                                        </button>
                                        <button
                                            onClick={() => setShowStaleConfirm(false)}
                                            disabled={isMarkingStale}
                                            className="flex-1 h-10 rounded-xl border border-white/10 bg-white/[0.03] text-xs font-black uppercase tracking-[0.18em] text-slate-400 disabled:opacity-50"
                                        >
                                            Keep Visible
                                        </button>
                                    </div>
                                </div>
                            ) : (
                                <button
                                    onClick={() => setShowStaleConfirm(true)}
                                    disabled={isManagingTask}
                                    className="h-10 w-full rounded-xl border border-amber-500/30 bg-transparent text-xs font-black uppercase tracking-[0.18em] text-amber-300 hover:bg-amber-500/10 disabled:opacity-50"
                                >
                                    Mark Stale
                                </button>
                            )}
                        </div>
                    )}
                </div>
            ) : !authorityModeSelector ? (
                <div className="rounded-2xl border border-white/[0.06] bg-white/[0.02] px-4 py-5 text-xs text-slate-400">
                    Manage options available to client, reviewer, and admin.
                </div>
            ) : null}

            {canRedactTask && (
                <div className="mt-4 space-y-3">
                    <div className="h-px bg-rose-900/30" />
                    {showRedactConfirm ? (
                        <div className="rounded-2xl border border-rose-500/30 bg-rose-950/40 px-4 py-4 space-y-3">
                            <p className="text-xs font-bold uppercase tracking-[0.18em] text-rose-300">Permanently delete this task?</p>
                            <p className="text-xs text-slate-400 leading-relaxed">
                                This removes the task and all its data — sessions, feedback, and delegations — permanently. This cannot be undone.
                            </p>
                            <div className="flex gap-2">
                                <button
                                    onClick={handleRedactTask}
                                    disabled={isRedacting}
                                    className="flex-1 h-10 rounded-xl border border-rose-500/30 bg-rose-500/20 text-xs font-black uppercase tracking-[0.18em] text-rose-300 disabled:opacity-50"
                                >
                                    {isRedacting ? 'Redacting…' : 'Confirm Redact'}
                                </button>
                                <button
                                    onClick={() => setShowRedactConfirm(false)}
                                    disabled={isRedacting}
                                    className="flex-1 h-10 rounded-xl border border-white/10 bg-white/[0.03] text-xs font-black uppercase tracking-[0.18em] text-slate-400 disabled:opacity-50"
                                >
                                    Keep Task
                                </button>
                            </div>
                        </div>
                    ) : (
                        <button
                            onClick={() => setShowRedactConfirm(true)}
                            className="w-full h-10 rounded-2xl border border-rose-900/40 bg-transparent text-xs font-black uppercase tracking-[0.18em] text-rose-600 hover:border-rose-500/30 hover:bg-rose-950/30 hover:text-rose-400 transition-colors"
                        >
                            Redact Task
                        </button>
                    )}
                </div>
            )}
        </div>
    );
}
