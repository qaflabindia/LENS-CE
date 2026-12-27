import { Bot, Hourglass, Orbit } from 'lucide-react';
import {
    describeAgentEvent,
    getDelegationRunState,
    type DelegationRuntimeState,
    type TaskDelegation,
} from './task-modal-types';

export function TaskDelegationsPanel({
    agentAuthorityMode,
    canDelegateDoerLane,
    canDelegateReviewerLane,
    hasConfiguredSequence,
    taskStatus,
    publishedDelegations,
    delegationSession,
    isDelegationLoading,
    onOpenWorkbench,
    handleResumeFromCheckpoint,
}: {
    agentAuthorityMode: string;
    canDelegateDoerLane: boolean;
    canDelegateReviewerLane: boolean;
    hasConfiguredSequence: boolean;
    taskStatus: string;
    publishedDelegations: TaskDelegation[];
    delegationSession: Record<string, DelegationRuntimeState>;
    isDelegationLoading: boolean;
    onOpenWorkbench: (options?: { delegation?: TaskDelegation | null; step?: any; execution?: any }) => void;
    handleResumeFromCheckpoint: (delegationId: string) => void;
}) {
    if (agentAuthorityMode === 'DEFAULT') return null;

    return (
        <div className="space-y-6">
            {/* Workflow Automation banner */}
            <div className="space-y-5 rounded-[2rem] border border-white/[0.06] bg-[#060917] p-6">
                <div className="flex items-center gap-3">
                    <div className="rounded-2xl border border-primary/15 bg-primary/10 p-3 text-primary">
                        <Orbit className="w-5 h-5" />
                    </div>
                    <div>
                        <div className="text-[10px] font-black uppercase tracking-[0.24em] text-primary">Workflow Automation</div>
                    </div>
                </div>

                {(canDelegateDoerLane || canDelegateReviewerLane) ? (
                    <div className="space-y-3">
                        {!hasConfiguredSequence ? (
                            <div className="rounded-2xl border border-amber-500/20 bg-amber-500/10 px-4 py-3 text-xs font-medium text-amber-200">
                                Save the workflow before picking up or opening Agent Chat.
                            </div>
                        ) : taskStatus === 'COMPLETED' ? (
                            <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-3 text-xs font-medium text-emerald-200">
                                Workflow complete. This task instance is closed unless it is reopened.
                            </div>
                        ) : (
                            <div className="rounded-2xl border border-primary/20 bg-primary/10 px-4 py-3 text-xs font-medium leading-relaxed text-slate-200">
                                LENS now follows the saved workflow cursor. Human steps wait for the owner; AI agent steps are dispatched automatically when they become ready.
                            </div>
                        )}
                    </div>
                ) : (
                    <div className="rounded-2xl border border-white/[0.06] bg-white/[0.02] px-4 py-5 text-xs text-slate-400">
                        Automation follows the saved workflow. Session controls are available to the assigned owner or Admin.
                    </div>
                )}

                <button
                    onClick={() => onOpenWorkbench()}
                    className="w-full rounded-2xl border border-primary/20 bg-primary/10 px-4 py-3 text-xs font-black uppercase tracking-[0.2em] text-primary hover:bg-primary/15"
                >
                    Open Agentic Command Center
                </button>
            </div>

            {/* Agent Sessions list */}
            <div className="space-y-4">
                <div className="flex items-center justify-between">
                    <div className="text-[10px] font-black uppercase tracking-[0.24em] text-slate-500">Agent Sessions</div>
                    <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-500">
                        {isDelegationLoading ? 'Syncing...' : `${publishedDelegations.length} active`}
                    </div>
                </div>

                {publishedDelegations.length ? (
                    <div className="space-y-4">
                        {publishedDelegations.map((delegation) => {
                            const runState = getDelegationRunState(delegation, delegationSession);
                            const workspace = delegation.metadata?.agentWorkspace || delegation.metadata?.providerWorkspace;

                            return (
                                <div key={delegation.id} className="space-y-4 rounded-[2rem] border border-white/[0.06] bg-white/[0.02] p-5">
                                    <div className="flex items-start justify-between gap-4">
                                        <div className="space-y-1">
                                            <div className="flex items-center gap-2">
                                                <div className="rounded-xl border border-primary/20 bg-primary/10 p-2 text-primary">
                                                    <Bot className="w-4 h-4" />
                                                </div>
                                                <div>
                                                    <div className="text-sm font-black uppercase tracking-wider text-white">
                                                        {delegation.candidateLabel || delegation.candidateKind}
                                                    </div>
                                                    <div className="text-[10px] font-bold uppercase tracking-[0.24em] text-slate-500">
                                                        {delegation.targetAgentRole} · {delegation.candidateKind}
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                        <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-[10px] font-black uppercase tracking-[0.22em] text-slate-300">
                                            {runState}
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-2 gap-3 text-xs">
                                        <div className="rounded-2xl border border-white/[0.06] bg-[#060917] px-4 py-3">
                                            <div className="text-[9px] font-black uppercase tracking-[0.22em] text-slate-500">Delegation</div>
                                            <div className="mt-1 font-mono text-slate-200">
                                                {delegation.metadata?.dispatch?.runId || delegation.metadata?.dispatch?.agentId || 'Pending launch'}
                                            </div>
                                        </div>
                                        <div className="rounded-2xl border border-white/[0.06] bg-[#060917] px-4 py-3">
                                            <div className="text-[9px] font-black uppercase tracking-[0.22em] text-slate-500">Provider Workspace</div>
                                            <div className="mt-1 font-mono text-slate-200">
                                                {workspace || delegation.agentProviderConfigId || 'Hub-bound session'}
                                            </div>
                                        </div>
                                    </div>

                                    {Array.isArray(delegation.recentEvents) && delegation.recentEvents.length > 0 && (
                                        <div className="space-y-2 rounded-2xl border border-white/[0.06] bg-[#060917] px-4 py-3">
                                            <div className="text-[9px] font-black uppercase tracking-[0.22em] text-slate-500">Live Progress</div>
                                            <div className="space-y-2">
                                                {delegation.recentEvents.slice(-4).map((event) => (
                                                    <div key={event.id} className="flex items-start gap-3 text-xs">
                                                        <div className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                                                        <div className="min-w-0 flex-1">
                                                            <div className="truncate font-semibold text-slate-200">{describeAgentEvent(event)}</div>
                                                            <div className="mt-0.5 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-600">
                                                                {event.eventType.replace(/_/g, ' ')}
                                                            </div>
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                            {delegation.outputSummary && (
                                                <div className="border-t border-white/[0.06] pt-3 text-xs leading-relaxed text-slate-400">
                                                    {delegation.outputSummary}
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    {/* Skill pool restriction */}
                                    {delegation.linkedAgentSession?.blockedCategory === 'SKILL_POOL_RESTRICTION' && (
                                        <div className="rounded-2xl border border-amber-500/20 bg-amber-500/[0.06] p-4 space-y-2">
                                            <div className="flex items-center gap-2">
                                                <Hourglass className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                                                <p className="text-[10px] font-black uppercase tracking-widest text-amber-400">
                                                    Halted — skill pool restriction
                                                </p>
                                            </div>
                                            <p className="text-[10px] text-slate-500 leading-relaxed">
                                                {delegation.linkedAgentSession.blockedReason || 'A required skill is not in this persona\'s allowed pool. Add it in Admin → Personas → AI Persona, then resume.'}
                                            </p>
                                            <button
                                                onClick={() => handleResumeFromCheckpoint(delegation.id)}
                                                className="w-full rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-[10px] font-black uppercase tracking-[0.2em] text-amber-300 hover:bg-amber-500/20 transition-colors"
                                            >
                                                Resume from Checkpoint
                                            </button>
                                        </div>
                                    )}

                                    <button
                                        onClick={() => onOpenWorkbench({ delegation })}
                                        className="w-full rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3 text-xs font-black uppercase tracking-[0.2em] text-slate-100 hover:border-primary/30 hover:text-primary"
                                    >
                                        Open Session In Command Center
                                    </button>
                                </div>
                            );
                        })}
                    </div>
                ) : (
                    <div className="rounded-[2rem] border border-dashed border-white/10 bg-white/[0.02] px-6 py-10 text-center text-sm text-slate-500">
                        No delegated agent session is attached to this task yet.
                    </div>
                )}
            </div>
        </div>
    );
}
