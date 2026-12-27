import { useState } from 'react';
import api from '../../lib/api';

interface UseTaskActionsOptions {
    task: any;
    onClose: () => void;
    onUpdate: () => void | Promise<void>;
    setError: (err: string | null) => void;
}

export function useTaskActions({ task, onClose, onUpdate, setError }: UseTaskActionsOptions) {
    const [managementReason, setManagementReason] = useState('');
    const [reassignAssignee, setReassignAssignee] = useState(task?.assignedTo || '');
    const [reassignReviewer, setReassignReviewer] = useState(task?.reviewerId || '');
    const [isManagingTask, setIsManagingTask] = useState(false);
    const [showRedactConfirm, setShowRedactConfirm] = useState(false);
    const [isRedacting, setIsRedacting] = useState(false);
    const [showStaleConfirm, setShowStaleConfirm] = useState(false);
    const [isMarkingStale, setIsMarkingStale] = useState(false);

    const [clientRating, setClientRating] = useState<number>(task?.clientRating ?? 0);
    const [ratingFeedback, setRatingFeedback] = useState<string>((task as any)?.clientRatingFeedback ?? '');
    const [ratingHover, setRatingHover] = useState(0);
    const [isRatingSubmitting, setIsRatingSubmitting] = useState(false);
    const [ratingSubmitted, setRatingSubmitted] = useState(Boolean(task?.clientRating));

    const [feedbackEntries, setFeedbackEntries] = useState<any[]>(Array.isArray(task?.feedbackEntries) ? task.feedbackEntries : []);
    const [feedbackMessage, setFeedbackMessage] = useState('');
    const [isSubmittingFeedback, setIsSubmittingFeedback] = useState(false);

    const handleRate = async (rating: number) => {
        setIsRatingSubmitting(true);
        try {
            await api.post(`/tasks/${task.id}/rate`, {
                rating,
                feedback: ratingFeedback.trim() || undefined,
            });
            setClientRating(rating);
            setRatingSubmitted(true);
            await onUpdate();
        } catch (err: any) {
            setError(err.response?.data?.message || 'Failed to submit rating');
        } finally {
            setIsRatingSubmitting(false);
        }
    };

    const handleAddFeedback = async () => {
        if (!feedbackMessage.trim()) return;
        setIsSubmittingFeedback(true);
        setError(null);
        try {
            const response = await api.post(`/tasks/${task.id}/feedback`, { message: feedbackMessage.trim() });
            setFeedbackEntries((current) => [...current, response.data.data]);
            setFeedbackMessage('');
            await onUpdate();
        } catch (err: any) {
            setError(err.response?.data?.message || 'Failed to add feedback');
        } finally {
            setIsSubmittingFeedback(false);
        }
    };

    const handleHold = async () => {
        if (!managementReason.trim()) {
            setError('Hold reason is required');
            return;
        }
        setIsManagingTask(true);
        setError(null);
        try {
            await api.patch(`/tasks/${task.id}/status`, { status: 'ON_HOLD', holdReason: managementReason.trim() });
            setManagementReason('');
            await onUpdate();
        } catch (err: any) {
            setError(err.response?.data?.message || 'Failed to place task on hold');
        } finally {
            setIsManagingTask(false);
        }
    };

    const handleReopen = async () => {
        if (!managementReason.trim()) {
            setError('Reopen reason is required');
            return;
        }
        setIsManagingTask(true);
        setError(null);
        try {
            await api.post(`/tasks/${task.id}/reopen`, {
                reason: managementReason.trim(),
                assignedTo: reassignAssignee || null,
                reviewerId: reassignReviewer || null,
            });
            setManagementReason('');
            await onUpdate();
        } catch (err: any) {
            setError(err.response?.data?.message || 'Failed to reopen task');
        } finally {
            setIsManagingTask(false);
        }
    };

    const handleReassign = async () => {
        if (!reassignAssignee) {
            setError('Select a new assignee');
            return;
        }
        if (!managementReason.trim()) {
            setError('Reassignment reason is required');
            return;
        }
        setIsManagingTask(true);
        setError(null);
        try {
            await api.post(`/tasks/${task.id}/reassign`, {
                assignedTo: reassignAssignee,
                reviewerId: reassignReviewer || null,
                reason: managementReason.trim(),
            });
            setManagementReason('');
            await onUpdate();
        } catch (err: any) {
            setError(err.response?.data?.message || 'Failed to reassign task');
        } finally {
            setIsManagingTask(false);
        }
    };

    const handleCancelTask = async () => {
        if (!managementReason.trim()) {
            setError('Cancellation reason is required');
            return;
        }
        setIsManagingTask(true);
        setError(null);
        try {
            await api.patch(`/tasks/${task.id}/status`, {
                status: 'CANCELLED',
                narration: managementReason.trim(),
            });
            setManagementReason('');
            await onUpdate();
        } catch (err: any) {
            setError(err.response?.data?.message || 'Failed to cancel task');
        } finally {
            setIsManagingTask(false);
        }
    };

    const handleRedactTask = async () => {
        setIsRedacting(true);
        setError(null);
        try {
            await api.delete(`/tasks/${task.id}`);
            setShowRedactConfirm(false);
            onClose();
            await onUpdate();
        } catch (err: any) {
            setError(err.response?.data?.message || 'Failed to redact task');
            setShowRedactConfirm(false);
        } finally {
            setIsRedacting(false);
        }
    };

    const handleMarkStale = async () => {
        if (!managementReason.trim()) {
            setError('Stale suppression reason is required');
            return;
        }
        setIsMarkingStale(true);
        setError(null);
        try {
            await api.post(`/tasks/${task.id}/stale`, { reason: managementReason.trim() });
            setManagementReason('');
            setShowStaleConfirm(false);
            onClose();
            await onUpdate();
        } catch (err: any) {
            setError(err.response?.data?.message || 'Failed to mark task stale');
        } finally {
            setIsMarkingStale(false);
        }
    };

    return {
        managementReason,
        setManagementReason,
        reassignAssignee,
        setReassignAssignee,
        reassignReviewer,
        setReassignReviewer,
        isManagingTask,
        showRedactConfirm,
        setShowRedactConfirm,
        isRedacting,
        showStaleConfirm,
        setShowStaleConfirm,
        isMarkingStale,
        clientRating,
        setClientRating,
        ratingFeedback,
        setRatingFeedback,
        ratingHover,
        setRatingHover,
        isRatingSubmitting,
        ratingSubmitted,
        setRatingSubmitted,
        feedbackEntries,
        setFeedbackEntries,
        feedbackMessage,
        setFeedbackMessage,
        isSubmittingFeedback,
        handleRate,
        handleAddFeedback,
        handleHold,
        handleReopen,
        handleReassign,
        handleCancelTask,
        handleRedactTask,
        handleMarkStale,
    };
}
