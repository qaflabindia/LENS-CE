import { CheckCircle, Clock, Lock, Orbit, Save, Sparkles, Workflow } from 'lucide-react';
import type { AgentAuthorityMode, EditableSequenceStep } from './task-modal-types';
import { SequenceStepCard } from './SequenceStepCard';

export function TaskSequenceEditor({
    task,
    user,
    canEditAuthorityMode,
    isAutonomousMode,
    heartbeatWindowStartAt,
    setHeartbeatWindowStartAt,
    heartbeatIntervalHours,
    setHeartbeatIntervalHours,
    setHeartbeatConfigTouched,
    isSavingSequence,
    autonomousWindowOffsetHours,
    setAutonomousWindowOffsetHours,
    autonomousIntervalHours,
    setAutonomousIntervalHours,
    autonomousMaxRetries,
    setAutonomousMaxRetries,
    isSavingAutonomousWindow,
    handleSaveAutonomousWindow,
    canConfigureSequenceNow,
    canEditSteps,
    sequenceTitle,
    setSequenceTitle,
    editableSteps,
    draggedStepId,
    setDraggedStepId,
    dragOverStepId,
    setDragOverStepId,
    moveDraggedStep,
    addSequenceStep,
    removeSequenceStep,
    updateSequenceStep,
    saveSequence,
    stepExecutions,
    completingStepId,
    stepCompletionNotes,
    setStepCompletionNotes,
    handleMarkStepComplete,
    sequenceBuilderNotice,
    showConfirmPanel,
    setShowConfirmPanel,
    handleConfirmFlow,
    isConfirmingFlow,
    agenticLeadInSavedSequence,
    sequenceSteps,
    onOpenAssistant,
    agentAuthorityMode,
    visibleDoers,
    visibleReviewers,
    activeAgentDoerPersonas,
    activeAgentReviewerPersonas,
}: {
    task: any;
    user: any;
    canEditAuthorityMode: boolean;
    isAutonomousMode: boolean;
    heartbeatWindowStartAt: string;
    setHeartbeatWindowStartAt: (v: string) => void;
    heartbeatIntervalHours: number;
    setHeartbeatIntervalHours: (v: number) => void;
    setHeartbeatConfigTouched: (v: boolean) => void;
    isSavingSequence: boolean;
    autonomousWindowOffsetHours: number;
    setAutonomousWindowOffsetHours: (v: number) => void;
    autonomousIntervalHours: number;
    setAutonomousIntervalHours: (v: number) => void;
    autonomousMaxRetries: number | '';
    setAutonomousMaxRetries: (v: number | '') => void;
    isSavingAutonomousWindow: boolean;
    handleSaveAutonomousWindow: () => void;
    canConfigureSequenceNow: boolean;
    canEditSteps: boolean;
    sequenceTitle: string;
    setSequenceTitle: (v: string) => void;
    editableSteps: EditableSequenceStep[];
    draggedStepId: string | null;
    setDraggedStepId: (v: string | null) => void;
    dragOverStepId: string | null;
    setDragOverStepId: (v: string | null) => void;
    moveDraggedStep: (id: string) => void;
    addSequenceStep: () => void;
    removeSequenceStep: (id: string) => void;
    updateSequenceStep: (id: string, field: keyof EditableSequenceStep, value: string) => void;
    saveSequence: () => void;
    stepExecutions: any[];
    completingStepId: string | null;
    stepCompletionNotes: Record<string, string>;
    setStepCompletionNotes: React.Dispatch<React.SetStateAction<Record<string, string>>>;
    handleMarkStepComplete: (stepExecId: string) => void;
    sequenceBuilderNotice: string | null;
    showConfirmPanel: boolean;
    setShowConfirmPanel: (v: boolean) => void;
    handleConfirmFlow: () => void;
    isConfirmingFlow: boolean;
    agenticLeadInSavedSequence: boolean;
    sequenceSteps: any[];
    onOpenAssistant: () => void;
    agentAuthorityMode: AgentAuthorityMode;
    visibleDoers: any[];
    visibleReviewers: any[];
    activeAgentDoerPersonas: any[];
    activeAgentReviewerPersonas: any[];
}) {
    return (
        <div className="space-y-6">
            {/* Reminder Heartbeat */}
            {canEditAuthorityMode && !isAutonomousMode && (
                <div className="space-y-4 rounded-xl border border-primary/20 bg-primary/[0.04] p-4">
                    <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                            <Clock className="w-4 h-4 text-primary shrink-0" />
                            <div className="text-[10px] font-black uppercase tracking-[0.24em] text-primary">Reminder Heartbeat</div>
                        </div>
                        {isSavingSequence && (
                            <span className="text-[9px] font-black uppercase tracking-[0.18em] text-slate-500">Saving…</span>
                        )}
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                        <div className="space-y-1.5">
                            <label className="text-[9px] font-black uppercase tracking-[0.2em] text-slate-500">Window start</label>
                            <input
                                type="datetime-local"
                                value={heartbeatWindowStartAt}
                                onChange={(e) => {
                                    setHeartbeatWindowStartAt(e.target.value);
                                    setHeartbeatConfigTouched(true);
                                }}
                                className="glass-input h-9 w-full px-3 text-xs font-mono"
                            />
                        </div>
                        <div className="space-y-1.5">
                            <label className="text-[9px] font-black uppercase tracking-[0.2em] text-slate-500">Interleave hours</label>
                            <input
                                type="number"
                                min={1}
                                max={24}
                                value={heartbeatIntervalHours}
                                onChange={(e) => {
                                    setHeartbeatIntervalHours(Math.min(24, Math.max(1, Number(e.target.value))));
                                    setHeartbeatConfigTouched(true);
                                }}
                                className="glass-input h-9 w-full px-3 text-xs font-mono"
                            />
                        </div>
                    </div>
                    <div className="rounded-lg border border-primary/20 bg-primary/[0.06] px-3 py-2 text-[11px] leading-5 text-primary">
                        Starts at <span className="font-black">{heartbeatWindowStartAt || 'unset'}</span>, then every <span className="font-black">{heartbeatIntervalHours}h</span>.
                    </div>
                </div>
            )}

            {/* Autonomous Run Window */}
            {canEditAuthorityMode && isAutonomousMode && (
                <div className="space-y-4 rounded-xl border border-amber-500/20 bg-amber-500/[0.04] p-4">
                    <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                            <Clock className="w-4 h-4 text-amber-400 shrink-0" />
                            <div className="text-[10px] font-black uppercase tracking-[0.24em] text-amber-400">Autonomous Run Window</div>
                        </div>
                        {isSavingAutonomousWindow && (
                            <span className="text-[9px] font-black uppercase tracking-[0.18em] text-slate-500">Saving…</span>
                        )}
                    </div>
                    <p className="text-[11px] leading-5 text-slate-400">
                        Expressed relative to the task's due date. The agent starts attempting <span className="text-slate-300 font-semibold">N hours before the deadline</span> and retries every interval until the deadline is reached.
                    </p>
                    <div className="grid gap-3 sm:grid-cols-3">
                        <div className="space-y-1.5">
                            <label className="text-[9px] font-black uppercase tracking-[0.2em] text-slate-500">Run window (hours before deadline)</label>
                            <input
                                type="number"
                                min={1}
                                value={autonomousWindowOffsetHours}
                                onChange={(e) => setAutonomousWindowOffsetHours(Math.max(1, Number(e.target.value)))}
                                className="glass-input h-9 w-full px-3 text-xs font-mono"
                            />
                            <p className="text-[10px] text-slate-500">How early the agent can start (e.g. 5 = 5h before deadline)</p>
                        </div>
                        <div className="space-y-1.5">
                            <label className="text-[9px] font-black uppercase tracking-[0.2em] text-slate-500">Retry interval (hours)</label>
                            <input
                                type="number"
                                min={1}
                                value={autonomousIntervalHours}
                                onChange={(e) => setAutonomousIntervalHours(Math.max(1, Number(e.target.value)))}
                                className="glass-input h-9 w-full px-3 text-xs font-mono"
                            />
                            <p className="text-[10px] text-slate-500">Gap between consecutive attempts</p>
                        </div>
                        <div className="space-y-1.5">
                            <label className="text-[9px] font-black uppercase tracking-[0.2em] text-slate-500">Max attempts (blank = no cap)</label>
                            <input
                                type="number"
                                min={1}
                                value={autonomousMaxRetries}
                                onChange={(e) => setAutonomousMaxRetries(e.target.value === '' ? '' : Math.max(1, Number(e.target.value)))}
                                placeholder="∞"
                                className="glass-input h-9 w-full px-3 text-xs font-mono"
                            />
                            <p className="text-[10px] text-slate-500">Hard ceiling on watchdog dispatches</p>
                        </div>
                    </div>
                    {(() => {
                        if (autonomousWindowOffsetHours < 1 || autonomousIntervalHours < 1) return null;
                        const windowAttempts = Math.floor(autonomousWindowOffsetHours / autonomousIntervalHours);
                        const cap = autonomousMaxRetries !== '' ? autonomousMaxRetries : null;
                        const effective = cap !== null ? Math.min(windowAttempts, cap) : windowAttempts;
                        const cappedByMax = cap !== null && cap < windowAttempts;
                        return (
                            <div className="rounded-lg border border-amber-500/20 bg-amber-500/[0.06] px-3 py-2 text-[11px] leading-5 text-amber-300">
                                <span className="font-black">{effective}</span> attempt{effective !== 1 ? 's' : ''} — starts <span className="font-black">{autonomousWindowOffsetHours}h</span> before the due date, one every <span className="font-black">{autonomousIntervalHours}h</span>.{' '}
                                {cappedByMax
                                    ? <>Stops after <span className="font-black">{cap}</span> attempt{cap !== 1 ? 's' : ''} or at deadline.</>
                                    : <>Deadline is the hard cutoff.</>
                                }
                            </div>
                        );
                    })()}
                    <div className="flex justify-end">
                        <button
                            type="button"
                            onClick={handleSaveAutonomousWindow}
                            disabled={isSavingAutonomousWindow}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-[10px] font-black uppercase tracking-[0.2em] text-amber-300 hover:bg-amber-500/15 disabled:opacity-40 transition-colors"
                        >
                            <Save className="w-3.5 h-3.5" />
                            {isSavingAutonomousWindow ? 'Saving…' : 'Save Window'}
                        </button>
                    </div>
                </div>
            )}

            {/* Flow Builder */}
            {canConfigureSequenceNow && (
                <div className="space-y-4">
                    {/* Header row */}
                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2.5">
                            <Workflow className="w-4 h-4 text-primary shrink-0" />
                            <div className="text-[10px] font-black uppercase tracking-[0.24em] text-slate-500">Flow Builder</div>
                            <button
                                onClick={onOpenAssistant}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-primary/20 bg-primary/[0.08] px-2.5 py-1.5 text-[9px] font-bold uppercase tracking-[0.18em] text-primary hover:bg-primary/15 transition-colors"
                            >
                                <Sparkles className="w-3 h-3" />
                                Assistant
                            </button>
                        </div>
                        <div className="flex items-center gap-2">
                            {canEditSteps && (
                                <>
                                    <button
                                        onClick={saveSequence}
                                        disabled={isSavingSequence || editableSteps.length === 0}
                                        className="inline-flex items-center gap-1.5 rounded-xl border border-primary/20 bg-primary/10 px-3 py-2 text-[10px] font-black uppercase tracking-[0.2em] text-primary hover:bg-primary/15 disabled:opacity-40 transition-colors"
                                    >
                                        <Save className="w-3.5 h-3.5" />
                                        {isSavingSequence ? 'Saving…' : 'Save'}
                                    </button>
                                    <button
                                        onClick={addSequenceStep}
                                        className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 bg-white/[0.03] text-lg font-bold text-slate-400 hover:border-primary/30 hover:text-primary transition-colors leading-none"
                                        title="Add step"
                                    >
                                        +
                                    </button>
                                </>
                            )}
                            {!canEditSteps && ['COMPLETED', 'PENDING_REVIEW', 'CANCELLED'].includes(task.status) && (
                                <span className="inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-[0.2em] text-slate-500">
                                    <Lock className="w-2.5 h-2.5" />
                                    {task.status === 'PENDING_REVIEW' ? 'Submitted — pending review' : 'Occurrence closed'}
                                </span>
                            )}
                        </div>
                    </div>

                    {/* Flow title */}
                    {canEditSteps ? (
                        <input
                            value={sequenceTitle}
                            onChange={(event) => setSequenceTitle(event.target.value)}
                            className="glass-input h-11 px-4 text-sm font-bold w-full"
                            placeholder="Flow title"
                        />
                    ) : (
                        <div className="px-4 py-2.5 text-sm font-bold text-slate-300">{sequenceTitle}</div>
                    )}

                    {/* Empty canvas */}
                    {editableSteps.length === 0 && (
                        <div className="flex items-center justify-center py-10">
                            <div className="h-[2px] w-16 rounded-full bg-[#39ff8a]/40 shadow-[0_0_12px_2px_rgba(57,255,138,0.35)] animate-pulse" />
                        </div>
                    )}

                    {editableSteps.length > 0 && (
                        <div className="space-y-2">
                            {editableSteps.map((step, index) => (
                                <SequenceStepCard
                                    key={step.localId}
                                    step={step}
                                    index={index}
                                    task={task}
                                    user={user}
                                    canEditSteps={canEditSteps}
                                    isAutonomousMode={isAutonomousMode}
                                    agentAuthorityMode={agentAuthorityMode}
                                    stepExec={stepExecutions.find((e: any) => e.sequenceStepId === step.localId)}
                                    humanLaneOptions={step.actorRole === 'REVIEWER' ? visibleReviewers : visibleDoers}
                                    agentLaneOptions={step.actorRole === 'REVIEWER' ? activeAgentReviewerPersonas : activeAgentDoerPersonas}
                                    draggedStepId={draggedStepId}
                                    setDraggedStepId={setDraggedStepId}
                                    dragOverStepId={dragOverStepId}
                                    setDragOverStepId={setDragOverStepId}
                                    moveDraggedStep={moveDraggedStep}
                                    removeSequenceStep={removeSequenceStep}
                                    updateSequenceStep={updateSequenceStep}
                                    completingStepId={completingStepId}
                                    stepCompletionNotes={stepCompletionNotes}
                                    setStepCompletionNotes={setStepCompletionNotes}
                                    handleMarkStepComplete={handleMarkStepComplete}
                                />
                            ))}
                        </div>
                    )}

                    {sequenceBuilderNotice && (
                        <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-3 py-2 text-[11px] font-semibold text-emerald-200">
                            {sequenceBuilderNotice}
                        </div>
                    )}
                </div>
            )}

            {/* Confirm Flow panel — AUTONOMOUS only */}
            {showConfirmPanel && canEditSteps && isAutonomousMode && (
                <div className="space-y-4 rounded-2xl border border-primary/20 bg-primary/[0.06] p-5">
                    <div className="flex items-center gap-3">
                        <Orbit className="h-4 w-4 shrink-0 text-primary" />
                        <div className="text-[10px] font-black uppercase tracking-[0.22em] text-primary">Confirm Flow</div>
                    </div>
                    <p className="text-xs leading-5 text-slate-300">
                        {agenticLeadInSavedSequence
                            ? `All ${sequenceSteps.length} ${sequenceSteps.length === 1 ? 'step is' : 'steps are'} automated. Once confirmed, LENS will execute this flow autonomously on each scheduled occurrence — no action needed from you.`
                            : `Flow has ${sequenceSteps.length} ${sequenceSteps.length === 1 ? 'step' : 'steps'}. Once confirmed, this flow activates for all scheduled occurrences.`}
                    </p>
                    <div className="flex items-center gap-3">
                        <button
                            type="button"
                            onClick={handleConfirmFlow}
                            disabled={isConfirmingFlow}
                            className="btn-luxury flex h-10 items-center gap-2 px-5 text-[10px] font-black uppercase tracking-[0.2em] disabled:opacity-50"
                        >
                            <CheckCircle className="h-3.5 w-3.5" />
                            {isConfirmingFlow ? 'Confirming…' : 'Confirm Flow'}
                        </button>
                        <button
                            type="button"
                            onClick={() => setShowConfirmPanel(false)}
                            disabled={isConfirmingFlow}
                            className="text-xs font-bold text-slate-500 hover:text-slate-300"
                        >
                            Review steps first
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}
