import { useEffect, useRef, useState } from 'react';
import api from '../../lib/api';

const initialCompletion = (task: any) => ({
    actualQty: task?.standardQty || 1,
    actualTime: (task?.standardTime || 60) / 60,
    hasError: false,
    errorQty: 0,
    errorType: '',
    narration: '',
});

const apiMessage = (err: any, fallback: string) => err.response?.data?.message || fallback;

/** Running the task: start it, complete steps, submit results, and approve the review. */
export function useTaskExecution({
    task,
    stepExecutions,
    canSubmitResults,
    onUpdate,
    setError,
}: {
    task: any;
    stepExecutions: any[];
    canSubmitResults: boolean;
    onUpdate: () => void | Promise<void>;
    setError: (message: string | null) => void;
}) {
    const [isLoading, setIsLoading] = useState(false);
    const [mode, setMode] = useState<'view' | 'submit' | 'result'>('view');
    const [completionData, setCompletionData] = useState(() => initialCompletion(task));
    const [stepCompletionNotes, setStepCompletionNotes] = useState<Record<string, string>>({});
    const [completingStepId, setCompletingStepId] = useState<string | null>(null);

    const lastTaskIdRef = useRef<string | null>(null);
    useEffect(() => {
        if (!task || lastTaskIdRef.current === task.id) return;
        lastTaskIdRef.current = task.id;
        setCompletionData(initialCompletion(task));
        setMode('view');
        setStepCompletionNotes({});
        setCompletingStepId(null);
    }, [task]);

    const withLoading = async (run: () => Promise<void>, failure: string) => {
        setIsLoading(true);
        try {
            await run();
            return true;
        } catch (err: any) {
            setError(apiMessage(err, failure));
            return false;
        } finally {
            setIsLoading(false);
        }
    };

    const handleStart = () => withLoading(async () => {
        await api.patch(`/tasks/${task.id}/status`, { status: 'IN_PROGRESS' });
        await onUpdate();
    }, 'Failed to start task');

    const handleSubmitForReview = async () => {
        if (!canSubmitResults) {
            setError('Add workflow steps and complete the final step before submitting results.');
            return;
        }
        const hasDeviation = completionData.actualQty !== task.standardQty;
        if ((hasDeviation || completionData.hasError) && !completionData.errorType) {
            setError('Please select an Error Type when reporting an error.');
            return;
        }
        await withLoading(async () => {
            await api.patch(`/tasks/${task.id}/status`, {
                status: 'COMPLETED',
                actualQty: completionData.actualQty,
                actualHours: Math.round(completionData.actualTime * 60),
                ...(completionData.errorType && {
                    errorType: completionData.errorType,
                    errorQty: completionData.errorQty || 0,
                }),
                narration: completionData.narration,
            });
            await onUpdate();
            setMode('result');
        }, 'Failed to capture results');
    };

    const handleApprove = async () => {
        await withLoading(async () => {
            const reviewerStepExecution = stepExecutions.find(
                (e: any) => ['ACTIVE', 'READY'].includes(e.status) && e.sequenceStep?.actorRole === 'REVIEWER',
            );
            if (reviewerStepExecution) {
                await api.post(`/tasks/${task.id}/steps/${reviewerStepExecution.id}/complete`, {
                    outputSummary: 'Reviewed and approved.',
                });
            } else {
                await api.patch(`/tasks/${task.id}/status`, { status: 'COMPLETED' });
            }
            await onUpdate();
            setMode('view');
        }, 'Failed to complete review');
    };

    const handleMarkStepComplete = async (stepExecId: string) => {
        setCompletingStepId(stepExecId);
        setError(null);
        try {
            const note = stepCompletionNotes[stepExecId]?.trim() || null;
            await api.post(`/tasks/${task.id}/steps/${stepExecId}/complete`, { outputSummary: note });
            setStepCompletionNotes((prev) => { const n = { ...prev }; delete n[stepExecId]; return n; });
            await onUpdate();
        } catch (err: any) {
            setError(apiMessage(err, 'Failed to mark step complete'));
        } finally {
            setCompletingStepId(null);
        }
    };

    const handleResumeFromCheckpoint = async (delegationId: string) => {
        setError(null);
        try {
            await api.post(`/tasks/${task.id}/agent-delegations/${delegationId}/resume-checkpoint`);
            await onUpdate();
        } catch (err: any) {
            setError(apiMessage(err, 'Failed to resume session from checkpoint'));
        }
    };

    return {
        isLoading,
        mode,
        setMode,
        completionData,
        setCompletionData,
        stepCompletionNotes,
        setStepCompletionNotes,
        completingStepId,
        handleStart,
        handleSubmitForReview,
        handleApprove,
        handleMarkStepComplete,
        handleResumeFromCheckpoint,
    };
}
