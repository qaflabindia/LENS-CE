import type {
    AgentRunInput,
    AgentRole,
    AgentLoopProgressState,
    AgentRunStatus,
    AgentRuntimePhase,
    NormalizedToolCall,
    ConversationMessage,
    ConversationContentPart,
    PendingToolApproval,
    ToolCallDecision,
} from '../../types.js';
import type { AgentProvider } from '../agent-provider.js';
import type { AgentCapabilityCall } from '../../capabilities/capability.types.js';
import type { LensCapabilityExecutorService } from '../../collaboration/lens-capability-executor.service.js';
import type { AgentEventPublisherService } from '../../collaboration/agent-event-publisher.service.js';
import type { AgentActionJournal } from '../agent-action-journal.service.js';
import type { ToolLoopGuardrailConfig } from '../../governance/tool-loop-guardrail.js';
import type { ToolInputMiddleware, ToolPolicyHook } from '../../governance/tool-policy-hooks.js';
import type { ContextCompressor } from '../../context/types.js';
import type { AnchoringFailureMode } from '../../governance/tenant-agent-policy.service.js';
import type { ChatSteeringQueue } from '../chat-steering.js';

export interface AgentTurnData {
    sessionKey: string;
    turnIndex: number;
    assistantText: string | null;
    toolCalls: NormalizedToolCall[] | null;
    toolResults: ConversationContentPart[] | null;
    inputTokens: number;
    outputTokens: number;
}

export interface AgentRuntimeCheckpointData {
    conversationHistory: ConversationMessage[];
    progressState: AgentLoopProgressState;
    runContext: {
        orgId: string;
        taskId: string;
        agentRole: string;
        agentUserId: string;
        sessionKey: string;
        prompt: string;
        systemPrompt?: string | null;
        providerKey?: string | null;
        requestedModel?: string | null;
        heartbeatRunId?: string | null;
    };
}

export interface TurnStore {
    persist(turn: AgentTurnData, checkpoint?: AgentRuntimeCheckpointData): Promise<void>;
    getStartingTurnIndex?(sessionKey: string): Promise<number>;
}

export interface ToolLoopBudgetSnapshot {
    dailyBudgetUsd: number;
    sessionBudgetUsd: number;
    dailySpendUsd: number;
    sessionSpendUsd: number;
    dailyRemainingUsd: number;
    sessionRemainingUsd: number;
    exceeded: boolean;
    nearLimit: boolean;
    reason?: string;
}

export interface ToolLoopBudgetGuard {
    getSnapshot(input: AgentRunInput, ctx: ToolCallLoopRunContext): Promise<ToolLoopBudgetSnapshot>;
}

export interface ToolCallLoopRunOutcome {
    status: AgentRunStatus;
    progressPhase: AgentRuntimePhase;
    errorMessage: string | null;
}

export interface PreRunCheckResult {
    allowed: boolean;
    reason?: string;
}

export interface SessionHealthResult {
    healthy: boolean;
    status?: string;
    reason?: string;
}

export interface ToolLoopGovernance {
    evaluateTool(call: AgentCapabilityCall): Promise<ToolCallDecision>;
    checkOnce?(sessionKey: string, taskId: string, orgId: string, agentRole: AgentRole): Promise<PreRunCheckResult>;
    checkSessionHealth?(sessionKey: string, orgId: string): Promise<SessionHealthResult>;
}

export interface ToolCallLoopConfig {
    provider: AgentProvider;
    executor: LensCapabilityExecutorService;
    publisher: AgentEventPublisherService;
    governance?: ToolLoopGovernance;
    maxToolTurns?: number;
    guardrail?: ToolLoopGuardrailConfig;
    policyHooks?: ToolPolicyHook[];
    inputMiddleware?: ToolInputMiddleware[];
    maxHistoryTokens?: number;
    maxToolResultChars?: number;
    contextCompressor?: ContextCompressor | null;
    turnStore?: TurnStore | null;
    actionJournal?: AgentActionJournal | null;
    capabilityTimeoutMs?: number;
    budgetGuard?: ToolLoopBudgetGuard | null;
    runtimeMode?: 'task' | 'chat';
    steering?: ChatSteeringQueue | null;
    lazyToolLoading?: boolean;
    crossPodPollInterval?: number;
    stateInjectionInterval?: number;
}

export interface ToolCallLoopRunContext {
    agentUserId: string;
    agentEmail: string;
    agentDid: string;
    orgId: string;
    taskId: string;
    agentRole: AgentRole;
    sessionKey: string;
    anchoringFailureMode: AnchoringFailureMode;
    heartbeatRunId?: string | null;
    sandboxed?: boolean;
    allowedSkills?: string[] | null;
    workspaceRootId?: string | null;
    callerRole?: string | null;
}

export interface ToolBatchExecutionContext {
    toolCallsThisTurn: NormalizedToolCall[];
    replay: PendingToolApproval | null;
    input: AgentRunInput;
    ctx: ToolCallLoopRunContext;
    pubCtx: any;
    execCtx: any;
    runCtx: Record<string, unknown>;
    history: ConversationMessage[];
    progressState: AgentLoopProgressState;
    fsm: any;
    historyMgr: any;
    publisher: any;
    guardrail: any;
    governance?: ToolLoopGovernance;
    actionJournal?: AgentActionJournal | null;
    provider: AgentProvider;
    executor: LensCapabilityExecutorService;
    inputMiddleware: ToolInputMiddleware[];
    policyHooks: ToolPolicyHook[];
    idempotentTools: Set<string>;
    offeredCapabilityNames: Set<string>;
    lazilyHiddenCapabilityNames: Set<string>;
    capabilityCallAttempts: Map<string, number>;
    capabilityFailureAttempts: Map<string, number>;
    maxToolResultChars: number;
    capabilityTimeoutMs?: number;
    isTaskRuntime: boolean;
    isChatRuntime: boolean;
    durablePauseAfterEachStep: boolean;
    thisTurnIndex: number;
    evolutionCountRef: { value: number };
    realToolsUnlockedRef: { value: boolean };
    discoveredCapabilityNamesRef: { value: Set<string> | null };
}

export interface ToolBatchExecutionResult {
    toolResultParts: ConversationContentPart[];
    waitingCall: NormalizedToolCall | null;
    freshRunHistoryReset: {
        toolCall: NormalizedToolCall;
        runId: string | null;
        startingStep: string | null;
    } | null;
    stepFulfillmentOccurred: boolean;
    haltAfterCurrentStep: boolean;
    freshRunRestarted: boolean;
    forcedFinalResponseText: string | null;
    chatFinalResponseOnly: boolean;
    evolutionHandledHistory: boolean;
    loopDone: boolean;
}

export const DEFAULT_MAX_TOOL_TURNS = 3;
