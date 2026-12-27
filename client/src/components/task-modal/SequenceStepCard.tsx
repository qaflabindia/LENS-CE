import { Check, GripVertical, Hourglass, Loader2, Trash2 } from 'lucide-react';
import { cn } from '../../lib/utils';
import type { AgentAuthorityMode, EditableSequenceStep } from './task-modal-types';
import { SipocCard } from './SipocCard';

export interface SequenceStepCardProps {
    step: EditableSequenceStep;
    index: number;
    task: any;
    user: any;
    canEditSteps: boolean;
    isAutonomousMode: boolean;
    agentAuthorityMode: AgentAuthorityMode;
    stepExec: any;
    humanLaneOptions: any[];
    agentLaneOptions: any[];
    draggedStepId: string | null;
    setDraggedStepId: (v: string | null) => void;
    dragOverStepId: string | null;
    setDragOverStepId: (v: string | null) => void;
    moveDraggedStep: (id: string) => void;
    removeSequenceStep: (id: string) => void;
    updateSequenceStep: (id: string, field: keyof EditableSequenceStep, value: string) => void;
    completingStepId: string | null;
    stepCompletionNotes: Record<string, string>;
    setStepCompletionNotes: React.Dispatch<React.SetStateAction<Record<string, string>>>;
    handleMarkStepComplete: (stepExecId: string) => void;
}

function canCompleteStep(
    step: EditableSequenceStep,
    stepExec: any,
    task: any,
    user: any,
    agentAuthorityMode: AgentAuthorityMode,
) {
    const isDefaultMode = agentAuthorityMode === 'DEFAULT' || !agentAuthorityMode;
    const isHumanStep = step.actorType === 'HUMAN' || step.actorType === 'MIXED';
    const isStuckAgentStep = stepExec != null && ['BLOCKED', 'FAILED'].includes(stepExec.status);
    const actionableStatuses = (isDefaultMode || isStuckAgentStep)
        ? ['ACTIVE', 'READY', 'BLOCKED', 'FAILED']
        : ['ACTIVE', 'READY'];
    const stepIsActionable = stepExec != null && actionableStatuses.includes(stepExec.status);
    const roleCanComplete = user?.role === 'ADMIN'
        || (user?.role === 'DOER' && task.assignedTo === user?.id && step.actorRole !== 'REVIEWER')
        || (user?.role === 'REVIEWER' && task.reviewerId === user?.id && step.actorRole === 'REVIEWER');
    return (isHumanStep || isDefaultMode || isStuckAgentStep) && stepIsActionable && roleCanComplete;
}

const SELECT_CLASS = 'glass-input h-11 px-3 py-0 text-sm font-bold leading-none';
const FIELD_LABEL = 'block text-[9px] font-black uppercase tracking-[0.18em] text-slate-500';

export function SequenceStepCard({
    step,
    index,
    task,
    user,
    canEditSteps,
    isAutonomousMode,
    agentAuthorityMode,
    stepExec,
    humanLaneOptions,
    agentLaneOptions,
    draggedStepId,
    setDraggedStepId,
    dragOverStepId,
    setDragOverStepId,
    moveDraggedStep,
    removeSequenceStep,
    updateSequenceStep,
    completingStepId,
    stepCompletionNotes,
    setStepCompletionNotes,
    handleMarkStepComplete,
}: SequenceStepCardProps) {
    const execStatus: string | null = stepExec?.status || null;
    const isDragging = draggedStepId === step.localId;
    const isDragTarget = dragOverStepId === step.localId && draggedStepId !== step.localId;
    const canMarkThisStepComplete = canCompleteStep(step, stepExec, task, user, agentAuthorityMode);
    const isCompletingThis = completingStepId === stepExec?.id;
    const laneLabel = step.actorRole === 'REVIEWER' ? 'Reviewer' : 'Doer';
    const clearDrag = () => { setDraggedStepId(null); setDragOverStepId(null); };

    return (
        <div
            draggable={canEditSteps}
            onDragStart={canEditSteps ? () => setDraggedStepId(step.localId) : undefined}
            onDragOver={canEditSteps ? (event) => { event.preventDefault(); setDragOverStepId(step.localId); } : undefined}
            onDragLeave={canEditSteps ? () => setDragOverStepId(null) : undefined}
            onDrop={canEditSteps ? () => { moveDraggedStep(step.localId); clearDrag(); } : undefined}
            onDragEnd={canEditSteps ? clearDrag : undefined}
            className={cn(
                'rounded-2xl border p-4 space-y-3 transition-all',
                isDragging && 'opacity-30 scale-[0.98]',
                canMarkThisStepComplete && 'border-primary/20 bg-primary/[0.03]',
                isDragTarget
                    ? 'border-primary/40 bg-primary/[0.06] shadow-[0_0_0_1px_rgba(0,225,255,0.15)]'
                    : !canMarkThisStepComplete && 'border-white/[0.06] bg-black/20',
            )}
        >
            <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                    <GripVertical className={cn('w-4 h-4 shrink-0 text-slate-600', canEditSteps && 'cursor-grab')} />
                    <span className="text-[10px] font-black uppercase tracking-[0.22em] text-slate-500">{index + 1}</span>
                    {execStatus && (
                        <span className={cn(
                            'flex items-center gap-1 text-[9px] font-black uppercase tracking-[0.18em]',
                            execStatus === 'COMPLETED' ? 'text-emerald-400' :
                            execStatus === 'ACTIVE' ? 'text-primary animate-pulse' :
                            execStatus === 'FAILED' ? 'text-rose-400' :
                            execStatus === 'SKIPPED' ? 'text-slate-500' : 'text-slate-600',
                        )}>
                            {(execStatus === 'ACTIVE' || execStatus === 'READY') && (
                                <Hourglass className="w-3 h-3 shrink-0" />
                            )}
                            {execStatus === 'COMPLETED' ? '✓ done' : execStatus.toLowerCase()}
                        </span>
                    )}
                </div>
                <div className="flex items-center gap-2">
                    {canMarkThisStepComplete && (
                        <button
                            onClick={() => handleMarkStepComplete(stepExec.id)}
                            disabled={isCompletingThis}
                            className="w-8 h-8 rounded-full border-2 border-emerald-500/50 bg-emerald-500/10 flex items-center justify-center hover:bg-emerald-500/25 hover:border-emerald-400 disabled:opacity-40 transition-all shrink-0 shadow-[0_0_10px_rgba(52,211,153,0.15)]"
                            title="Mark step complete"
                        >
                            {isCompletingThis
                                ? <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
                                : <Check className="w-3.5 h-3.5 text-emerald-400" />
                            }
                        </button>
                    )}
                    {canEditSteps && (
                        <button
                            onClick={() => removeSequenceStep(step.localId)}
                            className="flex h-6 w-6 items-center justify-center rounded-lg text-slate-600 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                            title="Remove step"
                        >
                            <Trash2 className="w-3.5 h-3.5" />
                        </button>
                    )}
                </div>
            </div>

            {canMarkThisStepComplete && (
                <input
                    value={stepCompletionNotes[stepExec.id] || ''}
                    onChange={(e) => setStepCompletionNotes((prev) => ({ ...prev, [stepExec.id]: e.target.value }))}
                    className="glass-input h-8 px-3 text-xs w-full"
                    placeholder="Optional: add a completion note…"
                />
            )}

            {canEditSteps ? (
                <input
                    value={step.title}
                    onChange={(event) => updateSequenceStep(step.localId, 'title', event.target.value)}
                    className="glass-input h-10 px-3 text-sm font-bold w-full"
                    placeholder="Step title"
                />
            ) : (
                <div className="text-sm font-bold text-slate-200 px-1">{step.title}</div>
            )}

            {canEditSteps ? (
                <div className="grid grid-cols-2 gap-2">
                    <label className="space-y-1">
                        <span className={FIELD_LABEL}>Mode</span>
                        <select
                            value={step.stepMode}
                            onChange={(event) => updateSequenceStep(step.localId, 'stepMode', event.target.value)}
                            className={SELECT_CLASS}
                        >
                            <option value="EXECUTE">Execute</option>
                            <option value="REVIEW">Review</option>
                            <option value="APPROVAL">Approval</option>
                            <option value="HANDOFF">Handoff</option>
                        </select>
                    </label>
                    <label className="space-y-1">
                        <span className={FIELD_LABEL}>Lane</span>
                        <select
                            value={step.actorRole}
                            onChange={(event) => updateSequenceStep(step.localId, 'actorRole', event.target.value)}
                            className={SELECT_CLASS}
                        >
                            <option value="DOER">Doer</option>
                            <option value="REVIEWER">Reviewer</option>
                        </select>
                    </label>
                    <label className="col-span-2 space-y-1">
                        <span className={FIELD_LABEL}>Executor</span>
                        <select
                            value={step.candidateKind || ''}
                            onChange={(event) => updateSequenceStep(step.localId, 'candidateKind', event.target.value)}
                            className={cn(SELECT_CLASS, 'w-full')}
                        >
                            {(agentAuthorityMode === 'DEFAULT' || agentAuthorityMode === 'SUPERVISED') && (
                                <option value="">Human (manual)</option>
                            )}
                            {(agentAuthorityMode === 'SUPERVISED' || agentAuthorityMode === 'AUTONOMOUS') && (
                                <option value="AI_AGENT">LENS AI Agent {laneLabel}</option>
                            )}
                        </select>
                    </label>
                    {!isAutonomousMode && !step.candidateKind && (
                        <label className="col-span-2 space-y-1">
                            <span className={FIELD_LABEL}>Assigned {laneLabel}</span>
                            <select
                                value={step.plannedUserId || ''}
                                onChange={(event) => updateSequenceStep(step.localId, 'plannedUserId', event.target.value)}
                                className={cn(SELECT_CLASS, 'w-full')}
                            >
                                <option value="">— Unassigned —</option>
                                {humanLaneOptions.map((entry: any) => (
                                    <option key={entry.id} value={entry.id}>
                                        {entry.firstName} {entry.lastName}
                                    </option>
                                ))}
                            </select>
                        </label>
                    )}
                    {step.candidateKind === 'AI_AGENT' && agentLaneOptions.length > 0 && (
                        <label className="col-span-2 space-y-1">
                            <span className={FIELD_LABEL}>Agent {laneLabel}</span>
                            <select
                                value={step.selectedPersonaId || ''}
                                onChange={(event) => updateSequenceStep(step.localId, 'selectedPersonaId', event.target.value)}
                                className={cn(SELECT_CLASS, 'w-full')}
                            >
                                <option value="">— Default LENS AI Agent —</option>
                                {agentLaneOptions.map((persona: any) => (
                                    <option key={persona.id} value={persona.id}>{persona.name}</option>
                                ))}
                            </select>
                        </label>
                    )}
                </div>
            ) : (
                <div className="flex flex-wrap gap-1.5">
                    <span className="rounded-lg border border-primary/20 bg-primary/10 px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.14em] text-primary">{step.stepMode}</span>
                    <span className="rounded-lg border border-amber-500/20 bg-amber-500/10 px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.14em] text-amber-400">{step.actorRole}</span>
                    <span className="rounded-lg border border-slate-500/20 bg-slate-500/10 px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.14em] text-slate-400">
                        {step.candidateKind ? step.candidateKind.replace(/_/g, ' ') : 'Human'}
                    </span>
                </div>
            )}

            {canEditSteps ? (
                <textarea
                    value={step.description || ''}
                    onChange={(event) => updateSequenceStep(step.localId, 'description', event.target.value)}
                    className="glass-input min-h-[4rem] resize-none px-3 py-2.5 text-sm w-full"
                    placeholder="What happens in this step"
                    rows={3}
                />
            ) : (
                step.description ? <p className="text-xs leading-relaxed text-slate-400 px-1">{step.description}</p> : null
            )}

            {step.sipoc && <SipocCard sipoc={step.sipoc} />}
        </div>
    );
}
