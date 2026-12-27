import { useState } from 'react';
import api from '../../lib/api';
import {
    DEFAULT_SEQUENCE_LLM_PROMPT,
    fromDateTimeLocalValue,
    normalizeActorRole,
    normalizeActorType,
    normalizeCandidateKind,
    normalizeStepMode,
    toEditableSequenceStep,
    type AgentAuthorityMode,
    type EditableSequenceStep,
    type SequenceDraftPayload,
} from './task-modal-types';

interface UseTaskSequenceEditorOptions {
    task: any;
    agentAuthorityMode: AgentAuthorityMode;
    setAgentAuthorityMode: (mode: AgentAuthorityMode) => void;
    agentPersonas: any[];
    heartbeatConfigTouched: boolean;
    heartbeatWindowStartAt: string;
    heartbeatIntervalHours: number;
    setHeartbeatConfigTouched: (val: boolean) => void;
    canEditAuthorityMode: boolean;
    setError: (err: string | null) => void;
    setIsSavingAuthorityMode: (val: boolean) => void;
    onUpdate: () => void | Promise<void>;
}

export function useTaskSequenceEditor({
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
}: UseTaskSequenceEditorOptions) {
    const [editableSteps, setEditableSteps] = useState<EditableSequenceStep[]>([]);
    const [sequenceTitle, setSequenceTitle] = useState('');
    const [sequenceDescription, setSequenceDescription] = useState('');
    const [sequenceLlmPromptInput, setSequenceLlmPromptInput] = useState(DEFAULT_SEQUENCE_LLM_PROMPT);
    const [sequenceNarrativePrompt, setSequenceNarrativePrompt] = useState('');
    const [sequenceDraftJson, setSequenceDraftJson] = useState('');
    const [sequenceBuilderNotice, setSequenceBuilderNotice] = useState<string | null>(null);
    const [showConfirmPanel, setShowConfirmPanel] = useState(false);
    const [isConfirmingFlow, setIsConfirmingFlow] = useState(false);
    const [, setIsApplyingSequenceDraft] = useState(false);
    const [isSavingSequence, setIsSavingSequence] = useState(false);
    const [draggedStepId, setDraggedStepId] = useState<string | null>(null);
    const [dragOverStepId, setDragOverStepId] = useState<string | null>(null);

    const addSequenceStep = () => {
        const isManualMode = agentAuthorityMode === 'DEFAULT';
        setEditableSteps((current) => ([
            ...current,
            {
                localId: `new-${Date.now()}`,
                title: 'New Step',
                description: '',
                actorType: isManualMode ? 'HUMAN' : 'AGENT',
                actorRole: 'DOER',
                candidateKind: isManualMode ? '' : 'AI_AGENT',
                stepMode: 'EXECUTE',
                plannedUserId: isManualMode ? task.assignedTo || '' : '',
                metadata: { executionPattern: 'SEQUENTIAL' },
            },
        ]));
    };

    const updateSequenceStep = (localId: string, field: keyof EditableSequenceStep, value: string) => {
        setEditableSteps((current) => current.map((step) => {
            if (step.localId !== localId) return step;
            if (field === 'actorType') {
                const actorType = normalizeActorType(value);
                return {
                    ...step,
                    actorType,
                    candidateKind: actorType === 'HUMAN' ? '' : (step.candidateKind || 'AI_AGENT'),
                    plannedUserId: actorType === 'HUMAN' ? step.plannedUserId : '',
                    selectedPersonaId: actorType === 'HUMAN' ? '' : step.selectedPersonaId,
                };
            }
            if (field === 'actorRole') {
                return { ...step, actorRole: normalizeActorRole(value), plannedUserId: '', selectedPersonaId: '' };
            }
            if (field === 'stepMode') return { ...step, stepMode: normalizeStepMode(value) };
            if (field === 'candidateKind') {
                const kind = normalizeCandidateKind(value);
                return {
                    ...step,
                    candidateKind: kind,
                    actorType: kind === '' ? 'HUMAN' : 'AGENT',
                    plannedUserId: kind === '' ? step.plannedUserId : '',
                    selectedPersonaId: kind === '' ? '' : step.selectedPersonaId,
                };
            }
            return {
                ...step,
                [field]: value,
            };
        }));
    };

    const removeSequenceStep = (localId: string) => {
        setEditableSteps((current) => current.filter((step) => step.localId !== localId));
    };

    const moveDraggedStep = (targetLocalId: string) => {
        if (!draggedStepId || draggedStepId === targetLocalId) return;
        setEditableSteps((current) => {
            const next = [...current];
            const fromIndex = next.findIndex((step) => step.localId === draggedStepId);
            const toIndex = next.findIndex((step) => step.localId === targetLocalId);
            if (fromIndex === -1 || toIndex === -1) {
                return current;
            }
            const [moved] = next.splice(fromIndex, 1);
            next.splice(toIndex, 0, moved);
            return next;
        });
    };

    const saveSequenceWithData = async (
        steps: EditableSequenceStep[],
        opts?: { title?: string; description?: string; narration?: string; llmPrompt?: string; authorityMode?: AgentAuthorityMode },
    ) => {
        const effectiveAuthorityMode = opts?.authorityMode ?? agentAuthorityMode;
        if (effectiveAuthorityMode === 'DEFAULT') {
            const agentSteps = steps.filter((s) => s.actorType !== 'HUMAN' || Boolean(s.candidateKind));
            if (agentSteps.length > 0) {
                setError(`Manual mode: ${agentSteps.length === 1 ? 'one step is' : `${agentSteps.length} steps are`} still assigned to a non-human executor. Switch the executor to Human before saving.`);
                return;
            }
        }

        if (effectiveAuthorityMode === 'AUTONOMOUS') {
            const humanSteps = steps.filter((s) => s.actorType !== 'AGENT' || s.candidateKind !== 'AI_AGENT');
            if (humanSteps.length > 0) {
                setError(`Autonomous mode: ${humanSteps.length === 1 ? 'one step is' : `${humanSteps.length} steps are`} not assigned to LENS AI Agent. Switch the executor to LENS AI Agent before saving.`);
                return;
            }
        }

        const invalidPersonaSteps = steps.filter((s) =>
            s.selectedPersonaId
            && !agentPersonas.some((persona: any) =>
                persona.id === s.selectedPersonaId
                && persona.role === s.actorRole
                && persona.status === 'ACTIVE',
            ),
        );
        if (invalidPersonaSteps.length > 0) {
            setError(`Agent lane assignment mismatch: ${invalidPersonaSteps.length === 1 ? 'one step has' : `${invalidPersonaSteps.length} steps have`} an agent persona outside its lane. Re-select the agent for the affected lane.`);
            return;
        }

        const unboundReviewerSteps = steps.filter((s) =>
            s.actorRole === 'REVIEWER'
            && normalizeActorType(s.actorType) === 'HUMAN'
            && !s.plannedUserId
            && !task.reviewerId,
        );
        if (unboundReviewerSteps.length > 0) {
            setError(`Select a reviewer for ${unboundReviewerSteps.length === 1 ? `step "${unboundReviewerSteps[0].title}"` : `${unboundReviewerSteps.length} review steps`} before saving the flow.`);
            return;
        }

        setIsSavingSequence(true);
        setError(null);
        setSequenceBuilderNotice(null);
        try {
            const response = await api.put(`/tasks/${task.id}/sequence`, {
                title: opts?.title ?? sequenceTitle,
                description: (opts?.description ?? sequenceDescription) || null,
                processNarration: (opts?.narration ?? sequenceNarrativePrompt).trim() || null,
                llmPromptInput: (opts?.llmPrompt ?? sequenceLlmPromptInput).trim() || null,
                ...(effectiveAuthorityMode !== 'AUTONOMOUS' && heartbeatConfigTouched ? {
                    windowStartAt: fromDateTimeLocalValue(heartbeatWindowStartAt),
                    heartbeatIntervalHours,
                } : {}),
                steps: steps.map((step) => {
                    const actorType = normalizeActorType(step.actorType);
                    return {
                        id: step.localId,
                        title: step.title,
                        description: step.description || null,
                        actorType,
                        actorRole: normalizeActorRole(step.actorRole),
                        candidateKind: actorType === 'HUMAN' ? null : (normalizeCandidateKind(step.candidateKind) || 'AI_AGENT'),
                        stepMode: normalizeStepMode(step.stepMode),
                        metadata: {
                            ...(step.metadata || {}),
                            plannedUserId: step.plannedUserId || null,
                            selectedPersonaId: step.selectedPersonaId || null,
                        },
                        sipoc: step.sipoc ?? null,
                    };
                }),
            });
            const savedSteps = response.data?.data?.steps;
            if (Array.isArray(savedSteps)) {
                setEditableSteps(savedSteps.map(toEditableSequenceStep));
            }
            await onUpdate();
            setHeartbeatConfigTouched(false);
            setShowConfirmPanel(true);
            setSequenceBuilderNotice(null);
        } catch (err: any) {
            setError(err.response?.data?.message || 'Failed to save task sequence');
            throw err;
        } finally {
            setIsSavingSequence(false);
        }
    };

    const saveSequence = () => {
        void saveSequenceWithData(editableSteps).catch(() => {});
    };

    const handleConfirmFlow = async () => {
        setIsConfirmingFlow(true);
        setError(null);
        try {
            await api.patch(`/tasks/${task.id}/sequence/confirm`);
            setShowConfirmPanel(false);
            await onUpdate();
        } catch (err: any) {
            setError(err.response?.data?.message || 'Failed to confirm flow');
        } finally {
            setIsConfirmingFlow(false);
        }
    };

    const applySequenceDraft = async (overrideJson?: string) => {
        const jsonSource = overrideJson ?? sequenceDraftJson;
        if (!jsonSource.trim()) {
            setError('Paste the LLM JSON output before applying');
            return;
        }

        setIsApplyingSequenceDraft(true);
        setError(null);
        setSequenceBuilderNotice(null);

        try {
            const cleaned = jsonSource
                .trim()
                .replace(/^```json\s*/i, '')
                .replace(/^```\s*/i, '')
                .replace(/```$/i, '')
                .trim();
            const parsed = JSON.parse(cleaned);
            const isAppend = !Array.isArray(parsed) && (parsed as any)?.action === 'add_steps';
            const payload: SequenceDraftPayload = Array.isArray(parsed) ? { steps: parsed } : parsed;
            const incomingSteps = Array.isArray(payload.steps) ? payload.steps : [];
            if (!incomingSteps.length) {
                throw new Error('No steps found in JSON. Expected `steps` array.');
            }

            const baseOffset = isAppend ? editableSteps.length : 0;
            const mappedIncoming: EditableSequenceStep[] = incomingSteps.map((step: any, index: number) => {
                const actorType = normalizeActorType(step?.actorType);
                const candidate = actorType === 'HUMAN' ? '' : normalizeCandidateKind(step?.candidateKind);
                return {
                    localId: typeof step?.id === 'string' && step.id ? step.id : `draft-${task.id}-${baseOffset + index + 1}-${Date.now()}`,
                    title: String(step?.title || `Step ${baseOffset + index + 1}`).trim(),
                    description: step?.description ? String(step.description) : '',
                    actorType,
                    actorRole: normalizeActorRole(step?.actorRole),
                    candidateKind: candidate,
                    stepMode: normalizeStepMode(step?.stepMode),
                    plannedUserId: step?.plannedUserId ? String(step.plannedUserId) : '',
                    metadata: {
                        ...(typeof step?.metadata === 'object' && step.metadata !== null ? step.metadata : {}),
                        plannedUserId: step?.plannedUserId ? String(step.plannedUserId) : null,
                    },
                    sipoc: step?.sipoc ?? null,
                };
            });
            const nextSteps: EditableSequenceStep[] = isAppend
                ? [...editableSteps, ...mappedIncoming]
                : mappedIncoming;

            const nextTitle =
                typeof payload.sequenceTitle === 'string' && payload.sequenceTitle.trim()
                    ? payload.sequenceTitle.trim()
                    : sequenceTitle;
            const nextDescription =
                typeof payload.sequenceDescription === 'string'
                    ? payload.sequenceDescription.trim()
                    : sequenceDescription;
            const nextNarration =
                typeof payload.processNarration === 'string' && payload.processNarration.trim()
                    ? payload.processNarration.trim()
                    : typeof payload.asIsProcess === 'string' && payload.asIsProcess.trim()
                    ? payload.asIsProcess.trim()
                    : sequenceNarrativePrompt;
            const nextLlmPrompt =
                typeof payload.llmPromptInput === 'string' && payload.llmPromptInput.trim()
                    ? payload.llmPromptInput.trim()
                    : typeof payload.llmInstructionPrompt === 'string' && payload.llmInstructionPrompt.trim()
                    ? payload.llmInstructionPrompt.trim()
                    : sequenceLlmPromptInput;
            const draftHasAgentSteps = nextSteps.some((step) => step.actorType === 'AGENT' || step.candidateKind === 'AI_AGENT');
            let nextAuthorityMode = agentAuthorityMode;
            let autoModeNotice: string | null = null;

            if (draftHasAgentSteps && agentAuthorityMode === 'DEFAULT') {
                if (!canEditAuthorityMode) {
                    throw new Error('Assistant created AI-agent steps, but this account cannot change the task mode. Ask the assigned Doer or Sovereign Admin to switch the task to Supervised or Autonomous.');
                }

                setIsSavingAuthorityMode(true);
                await api.patch(`/tasks/${task.id}/agent-authority-mode`, { mode: 'SUPERVISED' });
                setIsSavingAuthorityMode(false);
                setAgentAuthorityMode('SUPERVISED');
                nextAuthorityMode = 'SUPERVISED';
                autoModeNotice = 'Assistant created AI-agent steps, so the task was switched to Supervised. You can change it in Mission Controls.';
            }

            setEditableSteps(nextSteps);
            if (nextTitle !== sequenceTitle) setSequenceTitle(nextTitle);
            if (nextDescription !== sequenceDescription) setSequenceDescription(nextDescription);
            if (nextNarration !== sequenceNarrativePrompt) setSequenceNarrativePrompt(nextNarration);
            if (nextLlmPrompt !== sequenceLlmPromptInput) setSequenceLlmPromptInput(nextLlmPrompt);

            await saveSequenceWithData(nextSteps, {
                title: nextTitle,
                description: nextDescription,
                narration: nextNarration,
                llmPrompt: nextLlmPrompt,
                authorityMode: nextAuthorityMode,
            });
            if (autoModeNotice) setSequenceBuilderNotice(autoModeNotice);
        } catch (err: any) {
            setError(err?.message || 'Failed to parse or save JSON draft');
            throw err;
        } finally {
            setIsSavingAuthorityMode(false);
            setIsApplyingSequenceDraft(false);
        }
    };

    return {
        editableSteps,
        setEditableSteps,
        sequenceTitle,
        setSequenceTitle,
        sequenceDescription,
        setSequenceDescription,
        sequenceLlmPromptInput,
        setSequenceLlmPromptInput,
        sequenceNarrativePrompt,
        setSequenceNarrativePrompt,
        sequenceDraftJson,
        setSequenceDraftJson,
        sequenceBuilderNotice,
        setSequenceBuilderNotice,
        showConfirmPanel,
        setShowConfirmPanel,
        isConfirmingFlow,
        isSavingSequence,
        draggedStepId,
        setDraggedStepId,
        dragOverStepId,
        setDragOverStepId,
        addSequenceStep,
        updateSequenceStep,
        removeSequenceStep,
        moveDraggedStep,
        saveSequenceWithData,
        saveSequence,
        handleConfirmFlow,
        applySequenceDraft,
    };
}
