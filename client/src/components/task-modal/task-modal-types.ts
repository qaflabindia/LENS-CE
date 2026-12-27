export interface TaskModalProps {
    isOpen: boolean;
    task: any;
    onClose: () => void;
    onUpdate: () => void | Promise<void>;
    initialOpenChat?: boolean;
}

export type DelegableCandidateKind = 'AI_AGENT' | 'CUSTOM_COMPATIBLE' | 'EXTERNAL';
export type AgentAuthorityMode = 'SUPERVISED' | 'DEFAULT' | 'AUTONOMOUS';

export const toDateTimeLocalValue = (value?: string | null) => {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
    return localDate.toISOString().slice(0, 16);
};

export const fromDateTimeLocalValue = (value: string) => {
    if (!value) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

export interface TaskDelegation {
    id: string;
    targetAgentRole: 'DOER' | 'REVIEWER';
    stepExecutionId?: string | null;
    candidateKind: DelegableCandidateKind;
    candidateLabel?: string | null;
    status: string;
    effectiveStatus?: string;
    outputSummary?: string | null;
    recentEvents?: Array<{
        id: string;
        eventType: string;
        payload?: Record<string, any> | null;
        timestamp: string;
    }>;
    agentProviderConfigId?: string | null;
    metadata?: Record<string, any>;
    linkedAgentSession?: {
        status: string;
        blockedCategory?: string | null;
        blockedReason?: string | null;
    } | null;
}

export interface DelegationRuntimeState {
    delegationId: string;
    candidateKind: string;
    dispatch: {
        agentId?: string | number;
        runId?: string | number;
        status?: string;
    } | null;
    runs: Array<{
        id?: string | number;
        status?: string;
        [key: string]: any;
    }>;
}

export interface TaskAgentOptions {
    agentOptions: {
        agentConfigs: Array<{
            id: string;
            name: string;
            healthStatus?: string | null;
            provider?: {
                kind?: string | null;
                model?: string | null;
            } | null;
        }>;
    };
}

export interface TaskFeedbackEntry {
    id: string;
    message: string;
    createdAt: string;
    author?: {
        id: string;
        firstName?: string | null;
        lastName?: string | null;
        email?: string;
        role?: string;
    } | null;
}

export type SipocPartyType = 'user' | 'system' | 'team' | 'process_step';

export type SipocParty = {
    type: SipocPartyType;
    label: string;
    stepRef?: string | null;
};

export type StepSipoc = {
    supplier: SipocParty;
    inputs: string[];
    outputs: string[];
    customer: SipocParty;
};

export type EditableSequenceStep = {
    localId: string;
    title: string;
    description?: string;
    actorType: 'HUMAN' | 'AGENT' | 'MIXED';
    actorRole: 'DOER' | 'REVIEWER';
    candidateKind: DelegableCandidateKind | '';
    stepMode: 'EXECUTE' | 'REVIEW' | 'APPROVAL' | 'HANDOFF';
    plannedUserId?: string;
    selectedPersonaId?: string;
    metadata?: Record<string, unknown>;
    sipoc?: StepSipoc | null;
};

export type SequenceDraftPayload = {
    sequenceTitle?: string;
    sequenceDescription?: string;
    processNarration?: string;
    asIsProcess?: string;
    llmPromptInput?: string;
    llmInstructionPrompt?: string;
    steps?: any[];
};

export const AGENT_AUTHORITY_MODE_OPTIONS: Array<{
    value: AgentAuthorityMode;
    label: string;
    description: string;
}> = [
    {
        value: 'SUPERVISED',
        label: 'Supervised',
        description: 'Surface every task mutation while the agent continues in the live session.',
    },
    {
        value: 'DEFAULT',
        label: 'Manual',
        description: 'The Doer completes all steps personally. No AI agent involvement.',
    },
    {
        value: 'AUTONOMOUS',
        label: 'Autonomous',
        description: 'Run without interruption and keep the full execution audit trail.',
    },
];

export const normalizeActorType = (value: unknown): EditableSequenceStep['actorType'] => {
    const token = String(value || '').trim().toUpperCase();
    if (token === 'HUMAN' || token === 'AGENT' || token === 'MIXED') {
        return token as EditableSequenceStep['actorType'];
    }
    if (token.includes('HUMAN')) return 'HUMAN';
    if (token.includes('AGENT')) return 'AGENT';
    return 'MIXED';
};

export const normalizeActorRole = (value: unknown): EditableSequenceStep['actorRole'] => {
    const token = String(value || '').trim().toUpperCase();
    if (token === 'REVIEWER') return 'REVIEWER';
    return 'DOER';
};

export const normalizeStepMode = (value: unknown): EditableSequenceStep['stepMode'] => {
    const token = String(value || '').trim().toUpperCase();
    if (token === 'EXECUTE' || token === 'REVIEW' || token === 'APPROVAL' || token === 'HANDOFF') {
        return token as EditableSequenceStep['stepMode'];
    }
    if (token === 'APPROVE' || token === 'VALIDATE') return 'APPROVAL';
    if (token === 'VERIFY') return 'REVIEW';
    if (token === 'RUN') return 'EXECUTE';
    return 'EXECUTE';
};

export const normalizeCandidateKind = (value: unknown): EditableSequenceStep['candidateKind'] => {
    const token = String(value || '').trim().toUpperCase().replace(/[\s-]+/g, '_');
    if (token === 'AI_AGENT' || token === 'CUSTOM_COMPATIBLE' || token === 'EXTERNAL') {
        return token as EditableSequenceStep['candidateKind'];
    }
    if (token === 'AGENT' || token === 'AGENT_DOER' || token === 'AGENT_REVIEWER' || token === 'DOER_AGENT' || token === 'REVIEWER_AGENT') return 'AI_AGENT';
    if (token === 'DIRECT' || token === 'SDK' || token === 'DIRECT_SDK' || token === 'ANTHROPIC_SDK') return 'AI_AGENT';
    if (token === 'CUSTOM') return 'CUSTOM_COMPATIBLE';
    return '';
};

export const toEditableSequenceStep = (step: any): EditableSequenceStep => ({
    localId: step.id,
    title: step.title,
    description: step.description || '',
    actorType: normalizeActorType(step.actorType),
    actorRole: normalizeActorRole(step.actorRole),
    candidateKind: normalizeActorType(step.actorType) === 'HUMAN' ? '' : normalizeCandidateKind(step.candidateKind || 'AI_AGENT'),
    stepMode: normalizeStepMode(step.stepMode),
    plannedUserId: step.metadata?.plannedUserId || '',
    selectedPersonaId: step.metadata?.selectedPersonaId || '',
    metadata: step.metadata || {},
    sipoc: step.sipoc ?? null,
});

export const DEFAULT_SEQUENCE_LLM_PROMPT = `You are a senior enterprise operating model architect, AI systems designer, and governance analyst.

Your job is to redesign a business workflow into an AI-native, operationally controlled, auditable, legally aware, data-provenant, implementation-ready system.

Important for LENS sequence drafting:
- Provide a practical "TO BE" execution design.
- Include step-level delegation nuances (sequential vs parallel lanes) where useful.
- End in structured JSON only.`;

export const isHumanOperationalUser = (entry: any, lane: 'DOER' | 'REVIEWER') => {
    const email = String(entry?.email || '').toLowerCase();
    if (lane === 'DOER') {
        return entry?.role === 'DOER' && !email.startsWith('agent-doer@');
    }
    return entry?.role === 'REVIEWER' && !email.startsWith('agent-reviewer@');
};

export const getDelegationRunState = (delegation: TaskDelegation, delegationSession: Record<string, DelegationRuntimeState>) => {
    const sessionState = delegationSession[delegation.id];
    return sessionState?.runs?.[0]?.status
        || sessionState?.dispatch?.status
        || delegation.effectiveStatus
        || delegation.metadata?.dispatch?.status
        || delegation.status;
};

export const describeAgentEvent = (event: NonNullable<TaskDelegation['recentEvents']>[number]) => {
    const payload = event.payload || {};
    const message = payload.message || payload.safeMessage || payload.text || payload.summary;
    if (message) return String(message);
    if (payload.capabilityName) {
        const state = payload.ok === false ? 'failed' : event.eventType === 'TOOL_REQUESTED' ? 'called' : 'completed';
        return `${payload.capabilityName} ${state}`;
    }
    if (payload.status) return String(payload.status);
    return event.eventType.replace(/_/g, ' ').toLowerCase();
};

export const describeAgentEventLabel = (event: NonNullable<TaskDelegation['recentEvents']>[number]) => {
    const payload = event.payload || {};
    if (payload.kind === 'autonomous_continuation') return 'Continuation checkpoint';
    if (payload.capabilityName) return String(payload.capabilityName).replace(/_/g, ' ');
    return event.eventType.replace(/_/g, ' ').toLowerCase();
};
