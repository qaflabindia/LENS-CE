const MARKER_REGEX = /^\[([A-Z_]+)\]\s*/;

type NotificationLike = {
    type?: string | null;
    message?: string | null;
    marker?: string | null;
    messageClean?: string | null;
    intelligence?: {
        severity?: string | null;
        intent?: string | null;
        score?: number | null;
        actionUrl?: string | null;
    } | null;
    taskId?: string | null;
};

export const parseNotificationMarker = (message: string) => {
    if (!message) return { marker: null as string | null, clean: '' };
    const markerMatch = message.match(MARKER_REGEX);
    if (!markerMatch) {
        return { marker: null as string | null, clean: message };
    }
    return {
        marker: markerMatch[1],
        clean: message.replace(MARKER_REGEX, '').trim(),
    };
};

export const deriveNotificationIntent = (type: string, marker: string | null) => {
    if (type === 'TASK_OVERDUE' || type === 'SLA_BREACH') return 'critical-risk';
    if (type === 'TASK_DUE') return 'deadline-watch';
    if (type === 'TASK_HEARTBEAT') return 'task-heartbeat';
    if (type === 'REVIEW_REQUESTED') return 'review-action';
    if (type === 'TASK_REASSIGNED' || type === 'TASK_REOPENED') return 'workflow-change';
    if (marker === 'FIRST_ASSIGNMENT' || marker === 'QUEUE_ENTERED') return 'assignment-action';
    if (marker === 'SEQUENCE_REQUIRED') return 'sequence-required';
    if (marker === 'PICKED_UP') return 'pickup-info';
    if (type === 'TASK_FEEDBACK') return 'feedback-loop';
    if (type === 'TASK_COMPLETED') return 'completion';
    return 'general';
};

export const deriveNotificationSeverity = (type: string, marker: string | null) => {
    if (type === 'TASK_OVERDUE' || type === 'SLA_BREACH') return 'critical';
    if (type === 'TASK_DUE' || type === 'TASK_REASSIGNED' || type === 'TASK_REOPENED') return 'high';
    if (type === 'TASK_HEARTBEAT') return 'medium';
    if (type === 'REVIEW_REQUESTED' || marker === 'SEQUENCE_REQUIRED') return 'medium';
    return 'low';
};

export const resolveNotificationMarker = (notification: NotificationLike) => {
    if (notification?.marker) {
        return notification.marker;
    }
    return parseNotificationMarker(String(notification?.message || '')).marker;
};

export const resolveNotificationMessage = (notification: NotificationLike) => {
    return notification?.messageClean
        || parseNotificationMarker(String(notification?.message || '')).clean
        || String(notification?.message || '');
};

export const resolveNotificationSeverity = (notification: NotificationLike) => {
    const severity = String(
        notification?.intelligence?.severity
        || deriveNotificationSeverity(
            String(notification?.type || ''),
            resolveNotificationMarker(notification),
        ),
    ).toLowerCase();

    if (severity === 'critical' || severity === 'high' || severity === 'medium' || severity === 'low') {
        return severity;
    }
    return 'low';
};

export const resolveNotificationQueueTag = (notification: NotificationLike) => {
    const marker = resolveNotificationMarker(notification);
    if (marker === 'QUEUE_ENTERED') {
        return { label: 'Assignee Queue', className: 'bg-primary/10 text-primary border border-primary/20' };
    }
    if (marker === 'SEQUENCE_REQUIRED') {
        return { label: 'Flow Required', className: 'bg-amber-500/10 text-amber-300 border border-amber-500/20' };
    }
    if (marker === 'PICKED_UP') {
        return { label: 'Picked Up', className: 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/20' };
    }
    if (marker === 'FIRST_ASSIGNMENT') {
        return { label: 'Assigned', className: 'bg-primary/10 text-primary border border-primary/20' };
    }
    return null;
};

export const resolveNotificationSeverityTag = (notification: NotificationLike) => {
    const severity = resolveNotificationSeverity(notification);
    if (severity === 'critical') {
        return { label: 'Critical', className: 'bg-rose-500/10 text-rose-300 border border-rose-500/20' };
    }
    if (severity === 'high') {
        return { label: 'High Priority', className: 'bg-amber-500/10 text-amber-300 border border-amber-500/20' };
    }
    return null;
};

export const buildNotificationKey = (notification: NotificationLike) => {
    const marker = resolveNotificationMarker(notification);
    const intent = deriveNotificationIntent(String(notification?.type || ''), marker);
    return `${notification?.taskId || 'global'}:${intent}:${notification?.type || 'UNKNOWN'}`;
};
