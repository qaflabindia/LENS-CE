export type GrcRequestState = 'OPEN' | 'SUBMITTED' | 'CHANGES_REQUESTED' | 'ACCEPTED';

/**
 * PBC state is a projection of the fulfilment task's lifecycle — one source of
 * truth, never stored twice (adaptation plan §2): ASSIGNEE_QUEUE → IN_REVIEW →
 * REWORK → COMPLETED ≙ open → submitted → changes requested → accepted.
 */
export function projectRequestState(task: { status: string; queueState: string } | null): GrcRequestState {
    if (!task) return 'OPEN';
    if (task.status === 'COMPLETED' || task.queueState === 'COMPLETED') return 'ACCEPTED';
    if (task.queueState === 'REWORK') return 'CHANGES_REQUESTED';
    if (task.queueState === 'IN_REVIEW' || task.status === 'PENDING_REVIEW' || task.status === 'REVIEW') {
        return 'SUBMITTED';
    }
    return 'OPEN';
}

export type AuditorAccessVerdict =
    | { ok: true }
    | { ok: false; reason: string };

/**
 * The auditor seat is an engagement binding, not a platform role: one account
 * per engagement (review decision), access expiring with the engagement. This
 * keeps the UserRole enum untouched — the zero-migration guarantee holds.
 */
export function evaluateAuditorAccess(input: {
    callerId:        string;
    auditorUserId:   string | null;
    phase:           string;
    accessExpiresAt: Date | null;
    now:             Date;
}): AuditorAccessVerdict {
    if (!input.auditorUserId) return { ok: false, reason: 'No auditor is bound to this engagement' };
    if (input.callerId !== input.auditorUserId) {
        return { ok: false, reason: 'Caller is not the auditor bound to this engagement' };
    }
    if (input.phase === 'CLOSED') return { ok: false, reason: 'Engagement is closed' };
    if (input.accessExpiresAt && input.now.getTime() >= input.accessExpiresAt.getTime()) {
        return { ok: false, reason: 'Auditor access for this engagement has expired' };
    }
    return { ok: true };
}
