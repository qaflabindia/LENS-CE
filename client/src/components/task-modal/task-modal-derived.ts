import {
    getDelegationRunState,
    isHumanOperationalUser,
    type AgentAuthorityMode,
    type DelegationRuntimeState,
    type TaskDelegation,
} from './task-modal-types';

interface ModalUser {
    id: string;
    role: string;
    hasAgenticAccess?: boolean;
}

const ACTIVE_RUN_STATES = ['ACTIVE', 'RUNNING', 'PENDING', 'QUEUED', 'BLOCKED'];
const TERMINAL_STEP_STATUSES = new Set(['COMPLETED', 'SKIPPED']);

export function sequenceContext(task: any) {
    const steps = Array.isArray(task?.sequence?.steps) ? task.sequence.steps : [];
    const activeRun = Array.isArray(task?.runs) ? task.runs[0] : null;
    const executions = Array.isArray(activeRun?.stepExecutions) ? activeRun.stepExecutions : [];
    return { sequenceStepsForContext: steps, stepExecutionsForContext: executions };
}

/** What the current user may do on this task. Safe to call while the task is still null. */
export function deriveTaskPermissions(task: any, user: ModalUser | null | undefined) {
    const isAdmin = user?.role === 'ADMIN';
    const isAssignedDoer = Boolean(user && user.role === 'DOER' && task?.assignedTo === user.id);
    const isAssignedReviewer = Boolean(user && user.role === 'REVIEWER' && task?.reviewerId === user.id);
    const isCreatorClient = Boolean(user && user.role === 'CLIENT' && task?.createdById === user.id);
    const status = task?.status;

    const canConfigureSequence = Boolean(user && (isAdmin || isAssignedDoer));
    const canManageTaskFlow = Boolean(user && (isAdmin || isCreatorClient || isAssignedReviewer));

    return {
        canEditAuthorityMode: Boolean(user && (isAdmin || task?.assignedTo === user.id)),
        canDelegateDoerLane: Boolean(user && (isAdmin || isAssignedDoer)),
        canDelegateReviewerLane: Boolean(user && (isAdmin || isAssignedReviewer)),
        canConfigureSequenceNow: Boolean(canConfigureSequence && status !== 'CANCELLED'),
        canEditSteps: Boolean(canConfigureSequence && !['COMPLETED', 'CANCELLED', 'PENDING_REVIEW'].includes(status)),
        canStartTaskNow: Boolean(user?.role === 'DOER' && status === 'PENDING'),
        canManageTaskFlow,
        canReopenTaskNow: Boolean(canManageTaskFlow && ['COMPLETED', 'CANCELLED', 'ON_HOLD'].includes(status)),
        canHoldTaskNow: Boolean(canManageTaskFlow && ['PENDING', 'IN_PROGRESS', 'PENDING_REVIEW'].includes(status)),
        canReassignTaskNow: Boolean(canManageTaskFlow && status !== 'CANCELLED'),
        canCancelTaskNow: Boolean(canManageTaskFlow && !['COMPLETED', 'CANCELLED'].includes(status)),
        canMarkTaskStale: Boolean(isAdmin && !task?.staleAt),
        canRedactTask: Boolean(isCreatorClient && status !== 'COMPLETED'),
        hasAgenticAccess: Boolean(user?.hasAgenticAccess),
    };
}

/** Agent lanes: which delegations are live and their recent events. */
export function deriveDelegationState(
    delegations: TaskDelegation[],
    delegationSession: Record<string, DelegationRuntimeState>,
) {
    const publishedDelegations = delegations.filter((delegation) => delegation.status !== 'REVOKED');
    const backendStepEvents = publishedDelegations
        .flatMap((delegation) => (delegation.recentEvents || []).map((event) => ({
            ...event,
            delegationLabel: delegation.candidateLabel || delegation.targetAgentRole,
        })))
        .filter((event) => (event.payload as any)?.kind !== 'budget_check')
        .sort((left, right) => new Date(left.timestamp).getTime() - new Date(right.timestamp).getTime())
        .slice(-10);

    const isActive = (delegation: TaskDelegation) =>
        ACTIVE_RUN_STATES.includes(String(getDelegationRunState(delegation, delegationSession)));

    return {
        publishedDelegations,
        backendStepEvents,
        hasActiveAgentLane: publishedDelegations.some(isActive),
        agentIsExecutingDoerLane: publishedDelegations.some((d) => d.targetAgentRole === 'DOER' && isActive(d)),
        agentIsExecutingReviewerLane: publishedDelegations.some((d) => d.targetAgentRole === 'REVIEWER' && isActive(d)),
    };
}

/** The saved workflow: whether it exists, is confirmed, how it mixes agents and humans, and whether it has finished. */
export function deriveSequenceState(
    task: any,
    sequenceSteps: any[],
    stepExecutions: any[],
    agentAuthorityMode: AgentAuthorityMode,
) {
    const hasConfiguredSequence = Boolean(task?.sequence?.id) && sequenceSteps.length > 0;

    let derivedExecutionMode: 'AUTOMATED' | 'MANUAL' | 'HYBRID' | null = null;
    if (hasConfiguredSequence) {
        const hasAgent = sequenceSteps.some((s: any) => s.actorType === 'AGENT');
        const hasHuman = sequenceSteps.some((s: any) => s.actorType === 'HUMAN' || s.actorType === 'MIXED');
        derivedExecutionMode = hasAgent && !hasHuman ? 'AUTOMATED' : !hasAgent ? 'MANUAL' : 'HYBRID';
    }

    const allWorkflowStepsTerminal = stepExecutions.length > 0
        && stepExecutions.every((stepExecution: any) => TERMINAL_STEP_STATUSES.has(stepExecution.status));

    return {
        hasConfiguredSequence,
        flowIsConfirmed: task?.sequence?.status === 'PUBLISHED' || task?.sequence?.status === 'ACTIVE',
        isAutonomousMode: agentAuthorityMode === 'AUTONOMOUS',
        derivedExecutionMode,
        agenticLeadInSavedSequence: sequenceSteps.length > 0
            && (sequenceSteps[0]?.actorType === 'AGENT' || (sequenceSteps[0]?.candidateKind && sequenceSteps[0].candidateKind !== '')),
        reviewerStepIsAgentic: sequenceSteps.some((s: any) =>
            s.actorRole === 'REVIEWER' && s.actorType === 'AGENT' && s.candidateKind === 'AI_AGENT',
        ),
        canSubmitResults: hasConfiguredSequence && stepExecutions.length > 0 && allWorkflowStepsTerminal,
    };
}

export function deriveAssignees(directoryUsers: any[], agentPersonas: any[]) {
    const activePersonas = (role: string) =>
        agentPersonas.filter((persona: any) => persona.role === role && persona.status === 'ACTIVE');
    return {
        visibleDoers: directoryUsers.filter((entry) => isHumanOperationalUser(entry, 'DOER')),
        visibleReviewers: directoryUsers.filter((entry) => isHumanOperationalUser(entry, 'REVIEWER')),
        activeAgentDoerPersonas: activePersonas('DOER'),
        activeAgentReviewerPersonas: activePersonas('REVIEWER'),
    };
}
