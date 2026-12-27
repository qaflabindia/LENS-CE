import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, Bot, Sparkles, X } from 'lucide-react';
import { cn } from '../lib/utils';
import { TaskActionFooter } from './task-modal/TaskActionFooter';
import { TaskDelegationsPanel } from './task-modal/TaskDelegationsPanel';
import { TaskDetailsPanel } from './task-modal/TaskDetailsPanel';
import { TaskFeedbackThread } from './task-modal/TaskFeedbackThread';
import { TaskLiveExecutionPanel } from './task-modal/TaskLiveExecutionPanel';
import { TaskMissionControls } from './task-modal/TaskMissionControls';
import { TaskResultView } from './task-modal/TaskResultView';
import { TaskSequenceEditor } from './task-modal/TaskSequenceEditor';
import { TaskSubmissionForm } from './task-modal/TaskSubmissionForm';
import { useTaskModalState } from './task-modal/useTaskModalState';
import { WorkflowAssistantPopout } from './WorkflowAssistantPopout';

interface TaskModalProps {
    isOpen: boolean;
    task: any;
    onClose: () => void;
    onUpdate: () => void | Promise<void>;
    initialOpenChat?: boolean;
}

const getStatusInfo = (status: string) => {
    switch (status) {
        case 'PENDING': return { color: 'text-slate-400', label: 'Queued' };
        case 'IN_PROGRESS': return { color: 'text-primary', label: 'Active' };
        case 'PENDING_REVIEW': return { color: 'text-yellow-400', label: 'In Review' };
        case 'COMPLETED': return { color: 'text-emerald-400', label: 'Succeeded' };
        case 'ON_HOLD': return { color: 'text-amber-300', label: 'On Hold' };
        default: return { color: 'text-slate-500', label: status };
    }
};

export const TaskModal: React.FC<TaskModalProps> = ({
    isOpen,
    task,
    onClose,
    onUpdate,
    initialOpenChat,
}) => {
    const s = useTaskModalState({
        isOpen,
        task,
        onClose,
        onUpdate,
        initialOpenChat,
    });

    if (!isOpen || !task) {
        return (
            <WorkflowAssistantPopout
                isOpen={s.showWorkflowAssistant}
                taskContext={s.assistantTaskContext}
                onClose={() => s.setShowWorkflowAssistant(false)}
                onApplyDraft={(rawJson) => s.applySequenceDraft(rawJson)}
            />
        );
    }

    const statusInfo = getStatusInfo(task.status);

    return (
        <>
            <AnimatePresence>
                {isOpen && (
                    <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto p-6">
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            onClick={onClose}
                            className="absolute inset-0 bg-[#030612]/90 backdrop-blur-xl"
                        />

                        <motion.div
                            initial={{ opacity: 0, scale: 0.95, y: 20 }}
                            animate={{ opacity: 1, scale: 1, y: 0 }}
                            exit={{ opacity: 0, scale: 0.95, y: 20 }}
                            className="relative flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-[2.5rem] border border-white/10 bg-[#080c1d] shadow-[0_50px_100px_-20px_rgba(0,0,0,0.8)]"
                        >
                            <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-transparent via-primary/40 to-transparent" />

                            <div className="flex-1 overflow-y-auto p-6 sm:p-10">
                                {/* Header */}
                                <div className="mb-10 flex items-start justify-between">
                                    <div className="space-y-1">
                                        <div className="flex items-center gap-3 flex-wrap">
                                            <div className={cn('border-current bg-current/5 px-2 py-0.5 rounded-md border text-[9px] font-black uppercase tracking-widest', statusInfo.color)}>
                                                {statusInfo.label}
                                            </div>
                                            <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
                                                {task.type} / {task.priority}
                                            </div>
                                            {s.derivedExecutionMode && (
                                                <div className={cn(
                                                    'px-2 py-0.5 rounded-md border text-[9px] font-black uppercase tracking-widest',
                                                    s.derivedExecutionMode === 'AUTOMATED' && 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400',
                                                    s.derivedExecutionMode === 'MANUAL' && 'border-slate-500/30 bg-slate-500/10 text-slate-400',
                                                    s.derivedExecutionMode === 'HYBRID' && 'border-primary/30 bg-primary/10 text-primary',
                                                )}>
                                                    {s.derivedExecutionMode === 'AUTOMATED' ? '⚡ Automated' : s.derivedExecutionMode === 'HYBRID' ? '⟳ Hybrid' : '◎ Manual'}
                                                </div>
                                            )}
                                            {task.originTaskId && (
                                                <div className="px-2 py-0.5 rounded-md border border-amber-500/20 bg-amber-500/[0.06] text-[9px] font-black uppercase tracking-widest text-amber-400">
                                                    Recurring occurrence
                                                </div>
                                            )}
                                        </div>
                                        <h2 className="mt-2 text-3xl font-extrabold font-outfit uppercase tracking-tighter">
                                            {task.title}
                                        </h2>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={() => s.setShowWorkflowAssistant(true)}
                                            className="flex items-center gap-2 rounded-2xl border border-primary/30 bg-primary/10 px-4 py-2.5 text-xs font-bold text-primary transition-colors hover:bg-primary/20"
                                            title="Open AI Workflow Assistant"
                                        >
                                            <Bot className="w-4 h-4" />
                                            <span>Assistant</span>
                                            <Sparkles className="w-3 h-3 opacity-60" />
                                        </button>
                                        <button
                                            onClick={onClose}
                                            className="rounded-2xl p-3 text-slate-500 transition-colors hover:bg-white/5"
                                        >
                                            <X className="w-6 h-6" />
                                        </button>
                                    </div>
                                </div>

                                {/* Banners */}
                                {s.error && (
                                    <div className="mb-8 flex items-center gap-3 rounded-2xl border border-rose-500/20 bg-rose-500/10 p-4 text-xs font-bold font-outfit text-rose-400">
                                        <AlertCircle className="w-5 h-5 shrink-0" />
                                        {s.error}
                                    </div>
                                )}

                                {task.status === 'PENDING_REVIEW' && !task.reviewerId && (
                                    <div className="mb-6 flex items-center gap-3 rounded-2xl border border-amber-500/25 bg-amber-500/[0.07] p-4 text-xs font-bold font-outfit text-amber-300">
                                        <AlertCircle className="w-5 h-5 shrink-0" />
                                        No reviewer assigned — this task is stuck in review. Assign a reviewer from the Management tab to unblock it.
                                    </div>
                                )}

                                {/* Main Content View Modes */}
                                {s.mode === 'view' ? (
                                    <div className="grid gap-8 xl:grid-cols-[minmax(0,1.15fr)_minmax(360px,0.85fr)]">
                                        {/* Left Column: Details, Sequence, Actions */}
                                        <div className="space-y-10">
                                            <TaskDetailsPanel
                                                task={task}
                                                stepExecutions={s.stepExecutions}
                                            />
                                            <TaskSequenceEditor
                                                task={task}
                                                user={s.user}
                                                canEditAuthorityMode={s.canEditAuthorityMode}
                                                isAutonomousMode={s.isAutonomousMode}
                                                heartbeatWindowStartAt={s.heartbeatWindowStartAt}
                                                setHeartbeatWindowStartAt={s.setHeartbeatWindowStartAt}
                                                heartbeatIntervalHours={s.heartbeatIntervalHours}
                                                setHeartbeatIntervalHours={s.setHeartbeatIntervalHours}
                                                setHeartbeatConfigTouched={s.setHeartbeatConfigTouched}
                                                isSavingSequence={s.isSavingSequence}
                                                autonomousWindowOffsetHours={s.autonomousWindowOffsetHours}
                                                setAutonomousWindowOffsetHours={s.setAutonomousWindowOffsetHours}
                                                autonomousIntervalHours={s.autonomousIntervalHours}
                                                setAutonomousIntervalHours={s.setAutonomousIntervalHours}
                                                autonomousMaxRetries={s.autonomousMaxRetries}
                                                setAutonomousMaxRetries={s.setAutonomousMaxRetries}
                                                isSavingAutonomousWindow={s.isSavingAutonomousWindow}
                                                handleSaveAutonomousWindow={s.handleSaveAutonomousWindow}
                                                canConfigureSequenceNow={s.canConfigureSequenceNow}
                                                canEditSteps={s.canEditSteps}
                                                sequenceTitle={s.sequenceTitle}
                                                setSequenceTitle={s.setSequenceTitle}
                                                editableSteps={s.editableSteps}
                                                draggedStepId={s.draggedStepId}
                                                setDraggedStepId={s.setDraggedStepId}
                                                dragOverStepId={s.dragOverStepId}
                                                setDragOverStepId={s.setDragOverStepId}
                                                moveDraggedStep={s.moveDraggedStep}
                                                addSequenceStep={s.addSequenceStep}
                                                removeSequenceStep={s.removeSequenceStep}
                                                updateSequenceStep={s.updateSequenceStep}
                                                saveSequence={s.saveSequence}
                                                stepExecutions={s.stepExecutions}
                                                completingStepId={s.completingStepId}
                                                stepCompletionNotes={s.stepCompletionNotes}
                                                setStepCompletionNotes={s.setStepCompletionNotes}
                                                handleMarkStepComplete={s.handleMarkStepComplete}
                                                sequenceBuilderNotice={s.sequenceBuilderNotice}
                                                showConfirmPanel={s.showConfirmPanel}
                                                setShowConfirmPanel={s.setShowConfirmPanel}
                                                handleConfirmFlow={s.handleConfirmFlow}
                                                isConfirmingFlow={s.isConfirmingFlow}
                                                agenticLeadInSavedSequence={s.agenticLeadInSavedSequence}
                                                sequenceSteps={s.sequenceSteps}
                                                onOpenAssistant={() => s.setShowWorkflowAssistant(true)}
                                                agentAuthorityMode={s.agentAuthorityMode}
                                                visibleDoers={s.visibleDoers}
                                                visibleReviewers={s.visibleReviewers}
                                                activeAgentDoerPersonas={s.activeAgentDoerPersonas}
                                                activeAgentReviewerPersonas={s.activeAgentReviewerPersonas}
                                            />
                                            <TaskActionFooter
                                                task={task}
                                                user={s.user}
                                                agentAuthorityMode={s.agentAuthorityMode}
                                                flowIsConfirmed={s.flowIsConfirmed}
                                                agentIsExecutingDoerLane={s.agentIsExecutingDoerLane}
                                                agentIsExecutingReviewerLane={s.agentIsExecutingReviewerLane}
                                                reviewerStepIsAgentic={s.reviewerStepIsAgentic}
                                                canStartTaskNow={s.canStartTaskNow}
                                                canSubmitResults={s.canSubmitResults}
                                                isLoading={s.isLoading}
                                                handleStart={s.handleStart}
                                                setMode={s.setMode}
                                                handleApprove={s.handleApprove}
                                                openWorkbench={() => s.openWorkbench()}
                                                clientRating={s.clientRating}
                                                setClientRating={s.setClientRating}
                                                ratingFeedback={s.ratingFeedback}
                                                setRatingFeedback={s.setRatingFeedback}
                                                ratingHover={s.ratingHover}
                                                setRatingHover={s.setRatingHover}
                                                ratingSubmitted={s.ratingSubmitted}
                                                isRatingSubmitting={s.isRatingSubmitting}
                                                handleRate={s.handleRate}
                                            />
                                        </div>

                                        {/* Right Column: Live Executions, Mission Controls, Feedback, Delegations */}
                                        <div className="space-y-6">
                                            {s.hasActiveAgentLane && (
                                                <TaskLiveExecutionPanel
                                                    hasActiveAgentLane={s.hasActiveAgentLane}
                                                    backendStepEvents={s.backendStepEvents}
                                                    onOpenWorkbench={() => s.openWorkbench()}
                                                />
                                            )}
                                            <TaskMissionControls
                                                task={task}
                                                canEditAuthorityMode={s.canEditAuthorityMode}
                                                agentAuthorityMode={s.agentAuthorityMode}
                                                isSavingAuthorityMode={s.isSavingAuthorityMode}
                                                hasAgenticAccess={s.hasAgenticAccess}
                                                handleAuthorityModeChange={s.handleAuthorityModeChange}
                                                canManageTaskFlow={s.canManageTaskFlow}
                                                managementReason={s.managementReason}
                                                setManagementReason={s.setManagementReason}
                                                reassignAssignee={s.reassignAssignee}
                                                setReassignAssignee={s.setReassignAssignee}
                                                reassignReviewer={s.reassignReviewer}
                                                setReassignReviewer={s.setReassignReviewer}
                                                visibleDoers={s.visibleDoers}
                                                visibleReviewers={s.visibleReviewers}
                                                handleHold={s.handleHold}
                                                handleReassign={s.handleReassign}
                                                handleReopen={s.handleReopen}
                                                handleCancelTask={s.handleCancelTask}
                                                isManagingTask={s.isManagingTask}
                                                canHoldTaskNow={s.canHoldTaskNow}
                                                canReassignTaskNow={s.canReassignTaskNow}
                                                canReopenTaskNow={s.canReopenTaskNow}
                                                canCancelTaskNow={s.canCancelTaskNow}
                                                canMarkTaskStale={s.canMarkTaskStale}
                                                showStaleConfirm={s.showStaleConfirm}
                                                setShowStaleConfirm={s.setShowStaleConfirm}
                                                isMarkingStale={s.isMarkingStale}
                                                handleMarkStale={s.handleMarkStale}
                                                canRedactTask={s.canRedactTask}
                                                showRedactConfirm={s.showRedactConfirm}
                                                setShowRedactConfirm={s.setShowRedactConfirm}
                                                isRedacting={s.isRedacting}
                                                handleRedactTask={s.handleRedactTask}
                                            />
                                            <TaskFeedbackThread
                                                feedbackEntries={s.feedbackEntries}
                                                feedbackMessage={s.feedbackMessage}
                                                setFeedbackMessage={s.setFeedbackMessage}
                                                isSubmittingFeedback={s.isSubmittingFeedback}
                                                handleAddFeedback={s.handleAddFeedback}
                                            />
                                            <TaskDelegationsPanel
                                                agentAuthorityMode={s.agentAuthorityMode}
                                                canDelegateDoerLane={s.canDelegateDoerLane}
                                                canDelegateReviewerLane={s.canDelegateReviewerLane}
                                                hasConfiguredSequence={s.hasConfiguredSequence}
                                                taskStatus={task.status}
                                                publishedDelegations={s.publishedDelegations}
                                                delegationSession={s.delegationSession}
                                                isDelegationLoading={s.isDelegationLoading}
                                                onOpenWorkbench={(opts) => s.openWorkbench(opts)}
                                                handleResumeFromCheckpoint={s.handleResumeFromCheckpoint}
                                            />
                                        </div>
                                    </div>
                                ) : s.mode === 'submit' ? (
                                    <TaskSubmissionForm
                                        task={task}
                                        completionData={s.completionData}
                                        setCompletionData={s.setCompletionData}
                                        handleSubmitForReview={s.handleSubmitForReview}
                                        isLoading={s.isLoading}
                                        setMode={s.setMode}
                                    />
                                ) : (
                                    <TaskResultView
                                        task={task}
                                        stepExecutions={s.stepExecutions}
                                        setMode={s.setMode}
                                        onClose={onClose}
                                    />
                                )}
                            </div>
                        </motion.div>
                    </div>
                )}
            </AnimatePresence>

            <WorkflowAssistantPopout
                isOpen={s.showWorkflowAssistant}
                taskContext={s.assistantTaskContext}
                onClose={() => s.setShowWorkflowAssistant(false)}
                onApplyDraft={(rawJson) => s.applySequenceDraft(rawJson)}
            />
        </>
    );
};

export default TaskModal;
