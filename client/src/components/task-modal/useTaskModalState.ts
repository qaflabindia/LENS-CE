import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../../lib/api';
import { useAuthStore } from '../../store/authStore';
import {
    DEFAULT_SEQUENCE_LLM_PROMPT,
    toDateTimeLocalValue,
    toEditableSequenceStep,
    type AgentAuthorityMode,
    type DelegationRuntimeState,
    type TaskDelegation,
} from './task-modal-types';
import { useTaskActions } from './useTaskActions';
import { useTaskSequenceEditor } from './useTaskSequenceEditor';
import { useTaskExecution } from './useTaskExecution';
import {
    deriveAssignees,
    deriveDelegationState,
    deriveSequenceState,
    deriveTaskPermissions,
    sequenceContext,
} from './task-modal-derived';

export function useTaskModalState({
    isOpen,
    task,
    onClose,
    onUpdate,
    initialOpenChat,
}: {
    isOpen: boolean;
    task: any;
    onClose: () => void;
    onUpdate: () => void | Promise<void>;
    initialOpenChat?: boolean;
}) {
    const { user } = useAuthStore();
    const navigate = useNavigate();

    const [error, setError] = useState<string | null>(null);
    const [delegations, setDelegations] = useState<TaskDelegation[]>([]);
    const [delegationSession, setDelegationSession] = useState<Record<string, DelegationRuntimeState>>({});
    const [isDelegationLoading, setIsDelegationLoading] = useState(false);
    const [directoryUsers, setDirectoryUsers] = useState<any[]>([]);
    const [showWorkflowAssistant, setShowWorkflowAssistant] = useState(() => Boolean(initialOpenChat));
    const [agentAuthorityMode, setAgentAuthorityMode] = useState<AgentAuthorityMode>(task?.agentAuthorityMode ?? 'DEFAULT');
    const [isSavingAuthorityMode, setIsSavingAuthorityMode] = useState(false);
    const [autonomousWindowOffsetHours, setAutonomousWindowOffsetHours] = useState<number>(
        task?.autonomousWindowOffsetHours ?? 5
    );
    const [autonomousIntervalHours, setAutonomousIntervalHours] = useState<number>(
        task?.autonomousIntervalHours ?? 1
    );
    const [autonomousMaxRetries, setAutonomousMaxRetries] = useState<number | ''>(
        task?.autonomousMaxRetries ?? ''
    );
    const [heartbeatWindowStartAt, setHeartbeatWindowStartAt] = useState<string>(
        toDateTimeLocalValue(task?.windowStartAt || task?.scheduledDate || null)
    );
    const [heartbeatIntervalHours, setHeartbeatIntervalHours] = useState<number>(
        task?.heartbeatIntervalHours ?? 3
    );
    const [heartbeatConfigTouched, setHeartbeatConfigTouched] = useState(false);
    const [isSavingAutonomousWindow, setIsSavingAutonomousWindow] = useState(false);
    const [agentPersonas, setAgentPersonas] = useState<any[]>([]);

    const taskActions = useTaskActions({ task, onClose, onUpdate, setError });

    const permissions = deriveTaskPermissions(task, user);
    const { canEditAuthorityMode } = permissions;

    const taskSequence = useTaskSequenceEditor({
        task,
        agentAuthorityMode,
        setAgentAuthorityMode,
        agentPersonas,
        heartbeatConfigTouched,
        heartbeatWindowStartAt,
        heartbeatIntervalHours,
        setHeartbeatConfigTouched,
        canEditAuthorityMode,
        setError,
        setIsSavingAuthorityMode,
        onUpdate,
    });

    const {
        setClientRating,
        setRatingFeedback,
        setRatingSubmitted,
        setFeedbackEntries,
        setReassignAssignee,
        setReassignReviewer,
        setFeedbackMessage,
        setManagementReason,
    } = taskActions;

    const {
        setEditableSteps,
        setSequenceTitle,
        setSequenceDescription,
        setSequenceLlmPromptInput,
        setSequenceNarrativePrompt,
        setSequenceDraftJson,
        setSequenceBuilderNotice,
        setShowConfirmPanel,
    } = taskSequence;

    const taskResetIdRef = useRef<string | null>(null);

    useEffect(() => {
        if (!task) return;
        const isNewTask = taskResetIdRef.current !== task.id;
        taskResetIdRef.current = task.id;

        setClientRating(task?.clientRating ?? 0);
        setRatingFeedback((task as any)?.clientRatingFeedback ?? '');
        setRatingSubmitted(Boolean(task?.clientRating));
        setFeedbackEntries(Array.isArray(task.feedbackEntries) ? task.feedbackEntries : []);
        setReassignAssignee(task.assignedTo || '');
        setReassignReviewer(task.reviewerId || '');
        setAgentAuthorityMode((task.agentAuthorityMode ?? 'DEFAULT') as AgentAuthorityMode);
        setAutonomousWindowOffsetHours(task.autonomousWindowOffsetHours ?? 5);
        setAutonomousIntervalHours(task.autonomousIntervalHours ?? 1);
        setAutonomousMaxRetries(task.autonomousMaxRetries ?? '');
        setHeartbeatWindowStartAt(toDateTimeLocalValue(task.windowStartAt || task.scheduledDate || null));
        setHeartbeatIntervalHours(task.heartbeatIntervalHours ?? 3);
        setHeartbeatConfigTouched(false);

        if (!isNewTask) return;

        setError(null);
        const nextSteps = Array.isArray(task.sequence?.steps) && task.sequence.steps.length > 0
            ? task.sequence.steps.map(toEditableSequenceStep)
            : [];
        setEditableSteps(nextSteps);
        setSequenceTitle(task.sequence?.title || `${task.title} Flow`);
        setSequenceDescription(task.sequence?.description || '');
        setSequenceLlmPromptInput(
            typeof task.sequence?.metadata?.llmPromptInput === 'string' && task.sequence.metadata.llmPromptInput.trim()
                ? task.sequence.metadata.llmPromptInput
                : DEFAULT_SEQUENCE_LLM_PROMPT,
        );
        const sequenceProcessNarration = typeof task.sequence?.metadata?.processNarration === 'string'
            ? task.sequence.metadata.processNarration
            : '';
        setSequenceNarrativePrompt(sequenceProcessNarration || (!task.sequence?.id ? task.narration || '' : ''));
        setSequenceDraftJson('');
        setSequenceBuilderNotice(null);
        setFeedbackMessage('');
        setManagementReason('');
        setShowConfirmPanel(false);
        setShowWorkflowAssistant(Boolean(initialOpenChat));
    }, [
        task,
        initialOpenChat,
        setClientRating,
        setRatingFeedback,
        setRatingSubmitted,
        setFeedbackEntries,
        setReassignAssignee,
        setReassignReviewer,
        setEditableSteps,
        setSequenceTitle,
        setSequenceDescription,
        setSequenceLlmPromptInput,
        setSequenceNarrativePrompt,
        setSequenceDraftJson,
        setSequenceBuilderNotice,
        setFeedbackMessage,
        setManagementReason,
        setShowConfirmPanel,
    ]);

    const fetchDelegations = useCallback(async () => {
        const taskId = task?.id;
        const userRole = user?.role;

        if (!isOpen || !taskId || !userRole || !['ADMIN', 'DOER', 'REVIEWER'].includes(userRole)) {
            setDelegations([]);
            setDelegationSession({});
            return;
        }

        setIsDelegationLoading(true);
        try {
            const response = await api.get(`/tasks/${taskId}/agent-delegations`);
            const items = response.data.data || [];
            setDelegations(items);
        } catch (err: any) {
            setError(err.response?.data?.message || 'Failed to load task delegations');
        } finally {
            setIsDelegationLoading(false);
        }
    }, [isOpen, task?.id, user?.role]);

    useEffect(() => {
        fetchDelegations();
    }, [fetchDelegations]);

    useEffect(() => {
        const userId = user?.id;
        if (!isOpen || !task?.id || !userId) return;

        const loadTaskContext = async () => {
            try {
                const [feedbackResponse, usersResponse, personasResponse] = await Promise.all([
                    api.get(`/tasks/${task.id}/feedback`),
                    api.get('/users'),
                    api.get('/agents/personas'),
                ]);
                setFeedbackEntries(feedbackResponse.data.data || []);
                setDirectoryUsers(usersResponse.data.data || []);
                setAgentPersonas(personasResponse.data.personas || []);
            } catch {
                // keep modal usable even if auxiliary context fails
            }
        };

        loadTaskContext();
    }, [isOpen, task?.id, user?.id, setFeedbackEntries]);

    const { sequenceStepsForContext, stepExecutionsForContext } = useMemo(
        () => sequenceContext(task),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [task?.sequence?.steps, task?.runs],
    );

    const assistantTaskContext = useMemo(() => {
        const completedStatuses = new Set(['COMPLETED', 'SKIPPED']);
        return {
            taskId: task?.id,
            title: task?.title,
            description: task?.description,
            steps: (taskSequence.editableSteps.length > 0 ? taskSequence.editableSteps : sequenceStepsForContext).map((step: any) => {
                const exec = stepExecutionsForContext.find((e: any) => e.sequenceStepId === (step.localId || step.id));
                return {
                    title: step.title,
                    stepMode: step.stepMode || 'EXECUTE',
                    actorType: step.actorType || 'HUMAN',
                    actorRole: step.actorRole || 'DOER',
                    locked: exec ? completedStatuses.has(exec.status) : false,
                };
            }),
        };
    }, [task?.id, task?.title, task?.description, taskSequence.editableSteps, sequenceStepsForContext, stepExecutionsForContext]);

    const sequenceSteps = sequenceStepsForContext;
    const stepExecutions = stepExecutionsForContext;
    const delegationState = deriveDelegationState(delegations, delegationSession);
    const sequenceState = deriveSequenceState(task, sequenceSteps, stepExecutions, agentAuthorityMode);
    const assignees = deriveAssignees(directoryUsers, agentPersonas);
    const execution = useTaskExecution({
        task,
        stepExecutions,
        canSubmitResults: sequenceState.canSubmitResults,
        onUpdate,
        setError,
    });

    const handleAuthorityModeChange = async (newMode: AgentAuthorityMode) => {
        if (!task?.id || newMode === agentAuthorityMode || isSavingAuthorityMode) return;

        setIsSavingAuthorityMode(true);
        setError(null);
        try {
            await api.patch(`/tasks/${task.id}/agent-authority-mode`, { mode: newMode });
            setAgentAuthorityMode(newMode);

            if (newMode === 'DEFAULT') {
                taskSequence.setEditableSteps((prev) =>
                    prev.map((s) =>
                        s.actorType !== 'HUMAN' || s.candidateKind
                            ? { ...s, actorType: 'HUMAN', candidateKind: '', selectedPersonaId: '' }
                            : s,
                    ),
                );
            }
            if (newMode === 'AUTONOMOUS') {
                taskSequence.setEditableSteps((prev) =>
                    prev.map((s) =>
                        ({ ...s, actorType: 'AGENT', candidateKind: 'AI_AGENT', plannedUserId: '', selectedPersonaId: '' }),
                    ),
                );
            }

            await onUpdate();
        } catch (err: any) {
            setError(err.response?.data?.message || 'Failed to update execution trust level');
        } finally {
            setIsSavingAuthorityMode(false);
        }
    };

    const handleSaveAutonomousWindow = async () => {
        if (!task?.id || isSavingAutonomousWindow) return;
        setIsSavingAutonomousWindow(true);
        setError(null);
        try {
            await api.patch(`/tasks/${task.id}/autonomous-window`, {
                offsetHours:   autonomousWindowOffsetHours || null,
                intervalHours: autonomousIntervalHours || null,
                maxRetries:    autonomousMaxRetries !== '' ? autonomousMaxRetries : null,
            });
            await onUpdate();
        } catch (err: any) {
            setError(err.response?.data?.message || 'Failed to save autonomous run window');
        } finally {
            setIsSavingAutonomousWindow(false);
        }
    };

    const openWorkbench = (options?: {
        delegation?: TaskDelegation | null;
        step?: any;
        execution?: any;
    }) => {
        const params = new URLSearchParams();
        if (task.id) {
            params.set('taskId', task.id);
        }
        if (options?.delegation?.id) {
            params.set('delegationId', options.delegation.id);
        }
        if (options?.step?.id) {
            params.set('sequenceStepId', options.step.id);
        }
        if (options?.execution?.id) {
            params.set('stepExecutionId', options.execution.id);
        }
        navigate(`/command-center?${params.toString()}`);
    };

    return {
        ...execution,
        ...permissions,
        ...delegationState,
        ...sequenceState,
        ...assignees,
        user,
        error,
        setError,
        delegations,
        delegationSession,
        isDelegationLoading,
        editableSteps: taskSequence.editableSteps,
        sequenceTitle: taskSequence.sequenceTitle,
        setSequenceTitle: taskSequence.setSequenceTitle,
        sequenceDescription: taskSequence.sequenceDescription,
        setSequenceDescription: taskSequence.setSequenceDescription,
        sequenceBuilderNotice: taskSequence.sequenceBuilderNotice,
        showConfirmPanel: taskSequence.showConfirmPanel,
        setShowConfirmPanel: taskSequence.setShowConfirmPanel,
        isConfirmingFlow: taskSequence.isConfirmingFlow,
        isSavingSequence: taskSequence.isSavingSequence,
        draggedStepId: taskSequence.draggedStepId,
        setDraggedStepId: taskSequence.setDraggedStepId,
        dragOverStepId: taskSequence.dragOverStepId,
        setDragOverStepId: taskSequence.setDragOverStepId,
        feedbackEntries: taskActions.feedbackEntries,
        feedbackMessage: taskActions.feedbackMessage,
        setFeedbackMessage: taskActions.setFeedbackMessage,
        isSubmittingFeedback: taskActions.isSubmittingFeedback,
        managementReason: taskActions.managementReason,
        setManagementReason: taskActions.setManagementReason,
        reassignAssignee: taskActions.reassignAssignee,
        setReassignAssignee: taskActions.setReassignAssignee,
        reassignReviewer: taskActions.reassignReviewer,
        setReassignReviewer: taskActions.setReassignReviewer,
        isManagingTask: taskActions.isManagingTask,
        showRedactConfirm: taskActions.showRedactConfirm,
        setShowRedactConfirm: taskActions.setShowRedactConfirm,
        isRedacting: taskActions.isRedacting,
        showStaleConfirm: taskActions.showStaleConfirm,
        setShowStaleConfirm: taskActions.setShowStaleConfirm,
        isMarkingStale: taskActions.isMarkingStale,
        showWorkflowAssistant,
        setShowWorkflowAssistant,
        agentAuthorityMode,
        isSavingAuthorityMode,
        autonomousWindowOffsetHours,
        setAutonomousWindowOffsetHours,
        autonomousIntervalHours,
        setAutonomousIntervalHours,
        autonomousMaxRetries,
        setAutonomousMaxRetries,
        heartbeatWindowStartAt,
        setHeartbeatWindowStartAt,
        heartbeatIntervalHours,
        setHeartbeatIntervalHours,
        setHeartbeatConfigTouched,
        isSavingAutonomousWindow,
        clientRating: taskActions.clientRating,
        setClientRating: taskActions.setClientRating,
        ratingFeedback: taskActions.ratingFeedback,
        setRatingFeedback: taskActions.setRatingFeedback,
        ratingHover: taskActions.ratingHover,
        setRatingHover: taskActions.setRatingHover,
        isRatingSubmitting: taskActions.isRatingSubmitting,
        ratingSubmitted: taskActions.ratingSubmitted,
        sequenceStepsForContext,
        stepExecutionsForContext,
        assistantTaskContext,
        sequenceSteps,
        stepExecutions,
        handleAuthorityModeChange,
        handleSaveAutonomousWindow,
        handleRate: taskActions.handleRate,
        handleAddFeedback: taskActions.handleAddFeedback,
        handleHold: taskActions.handleHold,
        handleReopen: taskActions.handleReopen,
        handleReassign: taskActions.handleReassign,
        handleCancelTask: taskActions.handleCancelTask,
        handleRedactTask: taskActions.handleRedactTask,
        handleMarkStale: taskActions.handleMarkStale,
        addSequenceStep: taskSequence.addSequenceStep,
        updateSequenceStep: taskSequence.updateSequenceStep,
        removeSequenceStep: taskSequence.removeSequenceStep,
        moveDraggedStep: taskSequence.moveDraggedStep,
        saveSequence: taskSequence.saveSequence,
        handleConfirmFlow: taskSequence.handleConfirmFlow,
        applySequenceDraft: taskSequence.applySequenceDraft,
        openWorkbench,
    };
}
