import type {
    AgentCapability,
    AgentCapabilityResult,
} from './capabilities/capability.types.js';

export type AgentRole = 'RECEIVER' | 'DOER' | 'REVIEWER';

// ── Multi-turn conversation history ─────────────────────────────────────────
// Normalized content parts that are provider-agnostic.
// Providers translate these to their own wire format before each API call.
//
// INVARIANT (enforced structurally, not by convention):
//   A user message carries either TextBlock[] OR ToolResultBlock[] — never mixed.
//   Anthropic and all other providers reject mixed-type user messages with HTTP 400.
//   Always construct user messages via the `msg` builder below.

export type ConversationMessageRole = 'user' | 'assistant';

export type TextBlock       = { type: 'text';        text: string };
export type ToolUseBlock    = { type: 'tool_use';    toolCallId: string; name: string; input: Record<string, unknown> };
export type ToolResultBlock = {
    type: 'tool_result';
    toolCallId: string;
    content: string;
    isError?: boolean;
    ccrRef?: string;
    originalChars?: number;
    previewChars?: number;
};

export type ConversationContentPart = TextBlock | ToolUseBlock | ToolResultBlock;

export interface ConversationMessage {
    role: ConversationMessageRole;
    content: ConversationContentPart[];
}

// ── msg builder — the only correct way to construct ConversationMessages ─────
// Using these builders makes it structurally impossible to mix TextBlock and
// ToolResultBlock in the same user message.
export const msg = {
    userText: (text: string): ConversationMessage =>
        ({ role: 'user', content: [{ type: 'text', text }] }),

    userTextBlocks: (blocks: TextBlock[]): ConversationMessage =>
        ({ role: 'user', content: blocks }),

    toolResults: (results: ToolResultBlock[]): ConversationMessage =>
        ({ role: 'user', content: results }),

    assistant: (content: ConversationContentPart[]): ConversationMessage =>
        ({ role: 'assistant', content }),
} as const;
// ────────────────────────────────────────────────────────────────────────────

export type AgentRunStatus =
    | 'QUEUED'
    | 'RUNNING'
    | 'WAITING_FOR_TOOL'
    | 'COMPLETED'
    | 'BLOCKED'
    | 'FAILED'
    | 'CANCELLED';

export type AgentModelTier = 'HAIKU' | 'SONNET' | 'OPUS';

export interface AgentProviderConfig {
    providerKey: string;
    model: string;
    modelTier?: AgentModelTier;
    enabled?: boolean;
    secretReference?: string | null;
    settings?: Record<string, unknown>;
    providerConfigId?: string | null;
}

export interface NormalizedToolCall {
    id: string;
    name: string;
    input: Record<string, unknown>;
    providerName?: string | null;
    providerMetadata?: Record<string, unknown>;
}

export interface NormalizedProviderResponse {
    text?: string | null;
    toolCalls?: NormalizedToolCall[];
    finishReason?: string | null;
    usage?: Record<string, unknown> | null;
    providerMetadata?: Record<string, unknown>;
}

export interface AgentRunInput {
    runId: string;
    orgId: string;
    taskId: string;
    agentRole: AgentRole;
    sessionKey?: string | null;
    /** Initial user prompt — used to seed the first conversation turn. */
    prompt: string;
    systemPrompt?: string | null;
    capabilities: AgentCapability[];
    providerConfig: AgentProviderConfig;
    maxToolTurns?: number;
    signal?: AbortSignal;
    /**
     * Multi-turn conversation history. The ToolCallLoopRunner manages this
     * field between turns. Providers use it when present; on the first turn
     * it is seeded from `prompt`. Do not set this manually on initial calls.
     */
    messages?: ConversationMessage[];
    metadata?: Record<string, unknown>;
    /** Chat runtime: the person's answer to the call waiting in progressState.pendingApproval. */
    approval?: ToolApprovalAnswer;
}

/**
 * A tool call in a Supervised chat that waits for the person in the chat. The
 * paused assistant turn is kept here, not in the history, so the stored history
 * never holds a tool call without a result.
 */
export interface PendingToolApproval {
    toolCallId: string;
    capabilityName: string;
    input: Record<string, unknown>;
    /** What the agent said in the paused turn; shown on the approval card. */
    message: string;
    /** The paused assistant turn, up to and including the waiting call. */
    assistantContent: ConversationContentPart[];
    /** Results of the calls that ran earlier in the same turn. */
    completedResults: ToolResultBlock[];
    requestedAt: string;
}

export interface ToolApprovalAnswer {
    toolCallId: string;
    decision: 'approve' | 'deny';
    /** `run` approves the capability for the rest of this chat's task run. */
    scope: 'once' | 'run';
}

export type AgentRuntimePhase =
    | 'BOOTSTRAP'
    | 'DISCOVERY'
    | 'EXECUTION'
    | 'RECOVERY'
    | 'SUBMISSION'
    | 'BLOCKED'
    | 'DONE';

export type ContextReachStatus =
    | 'NOT_REACHED'
    | 'PARTIAL'
    | 'REACHED_WITH_IRRELEVANCE'
    | 'REACHED_RELEVANT';

export interface StepFulfillmentCapsule {
    step: string;
    objective: string;
    status: 'COMPLETED' | 'PARTIAL' | 'FAILED' | 'BLOCKED';
    actionsSummary: string;
    toolResultsSummary: string;
    struggle: string;
    resolution: string;
    evidenceSummary: string;
    remainingWork: string;
    nextStep: string | null;
    contextReach: ContextReachStatus;
    contextNotes: string;
    userMessage: string;
    createdAt: string;
}

export interface AgentLoopProgressState {
    schemaVersion: 1;
    phase: AgentRuntimePhase;
    claimedTask: boolean;
    capabilityDiscovery: 'pending' | 'done' | 'skipped';
    skillDiscovery: 'pending' | 'done' | 'skipped';
    loadedSkills: string[];
    /**
     * Skill names the LLM skill reasoner selected as relevant for this task,
     * cached durably so the reasoner (a full provider call reprocessing the
     * whole skill catalog) does not have to re-run on every chat message.
     * null = not yet selected this task; reset only when the workflow sequence
     * changes after the run started (taskContext.sequenceChangedAfterRunStarted).
     */
    selectedSkillNames: string[] | null;
    /**
     * Per-capability consecutive-failure counts from ToolLoopGuardrail, carried
     * across chat messages. The guardrail instance itself lives only for one
     * run() call, so without this a capability that fails on one message and
     * fails the same way again several messages later never accumulates toward
     * maxConsecutiveFailures — the same mistake can repeat indefinitely across a
     * task's lifetime without the strategy-evolution safety net ever firing.
     * A capability's own entry drops out the moment that capability succeeds;
     * the whole map is cleared on workflow restart.
     */
    repeatedFailureCounts: Record<string, number>;
    completedCapabilities: string[];
    completedSteps: string[];
    blockers: string[];
    recentFailures: Array<{
        capabilityName: string;
        code?: string | null;
        message: string;
        rootCause?: string;
        fingerprint?: string;
        diagnosticRef?: string | null;
        at: string;
    }>;
    activeErrors?: Array<{
        capabilityName: string;
        code: string;
        rootCause: string;
        fingerprint: string;
        diagnosticRef?: string | null;
        attemptCount: number;
        retryable: boolean;
        externalStateUnknown: boolean;
        lastObservedAt: string;
    }>;
    fileManifest?: {
        workspaceRootId: string;
        folder: string;
        paths: string[];
        capturedAt: string;
    } | null;
    activeInputPaths?: string[];
    recentOutputPaths?: string[];
    lastWrittenScriptPath?: string | null;
    workflowObjective?: string | null;
    pauseAfterEachStep?: boolean;
    lastIntentClassification?: {
        request: string;
        scope: 'bounded' | 'workflow';
        isContinuation: boolean;
        cadence: 'PAUSE_AFTER_EACH_STEP' | 'CONTINUOUS' | 'INHERIT';
        rootRequest: string;
        reasoningSummary: string;
        classifiedAt: string;
    } | null;
    pendingApproval?: PendingToolApproval | null;
    /** Capabilities approved "for this run", valid only for the chat session they were granted in. */
    runApprovals?: { sessionKey: string; capabilities: string[] } | null;
    activeWorkflowStep?: string | null;
    remainingWorkflowSteps?: string[];
    workflowStepStatuses?: Array<{
        title: string;
        status: string;
        actorRole: string;
    }>;
    fulfillmentCapsules?: StepFulfillmentCapsule[];
    workingMemory?: string | null;
    continuationCount: number;
    updatedAt: string;
}

export type AgentRunEvent =
    | {
        type: 'status';
        status: AgentRunStatus;
        message?: string;
        at: string;
    }
    | {
        type: 'text_delta';
        text: string;
        at: string;
    }
    | {
        type: 'thinking_delta';
        text: string;
        at: string;
    }
    | {
        type: 'tool_call';
        toolCall: NormalizedToolCall;
        at: string;
    }
    | {
        type: 'tool_result';
        toolCallId: string;
        capabilityName: string;
        result: AgentCapabilityResult;
        at: string;
    }
    | {
        type: 'done';
        response?: NormalizedProviderResponse;
        at: string;
    }
    | {
        type: 'error';
        error: {
            message: string;
            code?: string;
            retryable?: boolean;
        };
        at: string;
    };

/**
 * The single governance decision for one tool call. `ask` waits for a person to
 * approve the call: inline in a chat, or as a checkpoint in a background run. A
 * denial is final for that call: the model is told not to retry it, and
 * `userHint` says what the person can do about it.
 */
export type ToolCallDecision =
    | { kind: 'allow' }
    | { kind: 'ask' }
    | { kind: 'deny'; reason: string; userHint: string };
