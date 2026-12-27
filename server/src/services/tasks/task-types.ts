export type AgentContext = {
    userId: string;
    orgId: string;
    taskId: string;
    role: 'DOER' | 'REVIEWER';
    email: string;
    sessionKey: string;
};

export type AgentReviewPayload = {
    feedback?: string;
    confidence?: number;
};

export type TaskActor = {
    userId: string;
    role: string;
    name?: string;
};

export const TERMINAL_AGENT_SESSION_STATUSES = new Set(['COMPLETED', 'FAILED', 'CANCELLED', 'STALE']);
export const TERMINAL_STEP_STATUSES = new Set(['COMPLETED', 'FAILED', 'SKIPPED']);
export const AGENT_RECLAIMABLE_STATUSES = new Set(['PENDING_REVIEW', 'COMPLETED', 'CANCELLED', 'STALE', 'IN_PROGRESS']);

export function mapAgentSessionStatus(status?: string | null): string | null {
    switch (status) {
        case 'QUEUED':
            return 'PENDING';
        case 'RUNNING':
        case 'WAITING_FOR_TOOL':
            return 'RUNNING';
        case 'BLOCKED':
            return 'BLOCKED';
        case 'COMPLETED':
        case 'FAILED':
        case 'CANCELLED':
        case 'STALE':
            return status;
        default:
            return null;
    }
}

export function mapStepExecutionStatus(status?: string | null): string | null {
    switch (status) {
        case 'PENDING':
        case 'READY':
            return 'PENDING';
        case 'ACTIVE':
            return 'RUNNING';
        case 'BLOCKED':
        case 'COMPLETED':
        case 'FAILED':
        case 'SKIPPED':
            return status;
        default:
            return null;
    }
}

export function deriveDelegationEffectiveStatus(params: {
    delegationStatus?: string | null;
    stepStatus?: string | null;
    sessionStatus?: string | null;
    dispatchStatus?: string | null;
}): string {
    if (params.delegationStatus === 'REVOKED' || params.delegationStatus === 'REJECTED') {
        return params.delegationStatus;
    }

    const stepStatus = mapStepExecutionStatus(params.stepStatus);
    if (stepStatus && TERMINAL_STEP_STATUSES.has(stepStatus)) {
        return stepStatus;
    }

    const sessionStatus = mapAgentSessionStatus(params.sessionStatus);
    if (sessionStatus && TERMINAL_AGENT_SESSION_STATUSES.has(sessionStatus)) {
        return sessionStatus;
    }

    if (stepStatus) {
        return stepStatus;
    }

    if (sessionStatus) {
        return sessionStatus;
    }

    return params.dispatchStatus || params.delegationStatus || 'PENDING';
}
