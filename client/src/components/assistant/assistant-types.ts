export type SkillProposal = {
    skillName: string;
    change: string;
    rationale: string;
    confidence: number;
    sourceSessions?: string[];
};

export type ChatMessage = {
    id: string;
    role: 'user' | 'assistant' | 'tool' | 'thinking';
    content: string;
    streaming?: boolean;
    timestamp: number;
    /** Set when the message carries skill evolution proposals for the iteration picker. */
    proposals?: SkillProposal[];
    skillName?: string;
    // For role === 'tool' messages only:
    toolId?: string;
    toolName?: string;
    toolInput?: Record<string, unknown>;
    toolResult?: { content: string; isError: boolean };
    toolStatus?: 'running' | 'done' | 'error';
    toolDurationMs?: number;
    evaluationQuestion?: string;
    evaluationContexts?: string[];
    evaluationModel?: string;
    evaluation?: RagasEvaluation;
    evaluationLoading?: boolean;
    evaluationError?: string;
    /** A message sent while the agent works: 'sending' until the server takes it, 'queued' until the agent reads it. */
    steer?: 'sending' | 'queued';
    /** A Supervised call waiting for the person's answer. */
    approval?: ApprovalRequest & { state: ApprovalState };
    /** Another chat or an auto-pilot run holds the task; the person decides whether to take over. */
    takeover?: { holders: ChatHolder[]; state: 'waiting' | 'taken_over'; body: Record<string, unknown>; origin: RequestOrigin };
};

export type ChatTurn = { role: 'user' | 'assistant'; content: string };

export type ApprovalRequest = {
    toolCallId: string;
    capabilityName: string;
    input: Record<string, unknown>;
    message: string;
};

export type ApprovalState = 'waiting' | 'approved_once' | 'approved_run' | 'denied' | 'superseded' | 'expired';

export type ChatHolder = { kind: 'chat' | 'autopilot'; name: string | null; since: string };

/** What a chat request answers: a message the person typed, or an approval card. */
export type RequestOrigin = { text: string; userMessageId?: string; approvalCardId?: string };

export type RagasEvaluation =
    | {
        schemaVersion: 1;
        status: 'scored';
        overall: number;
        answerRelevancy: number;
        faithfulness: number | null;
        contextEntityRecall: number | null;
        contextCount: number;
        evaluator: { providerKey: string; model: string };
        scoredAt: string;
    }
    | {
        schemaVersion: 1;
        status: 'unavailable';
        reason: string;
        contextCount: number;
        evaluator: { providerKey: string; model: string };
        scoredAt: string;
    };

export type AttachedFile = {
    name: string;
    size: number;
    content: string;
    uploadedAs?: string; // set when successfully uploaded to shared volume (agent mode)
};

export type OrgUser = {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
    role: string;
};

export type TaskContextStep = {
    title: string;
    stepMode: string;
    actorType: string;
    actorRole: string;
    locked: boolean;
};

export type TaskContext = {
    taskId?: string;
    title?: string;
    description?: string;
    steps?: TaskContextStep[];
};

export type ProviderConfig = {
    providerKey: string;
    model: string;
    enabled: boolean;
};

export type AgentChatStreamEvent =
    | { type: 'delta' | 'text_delta'; text: string }
    | { type: 'thinking_delta'; text: string }
    | { type: 'tool_start'; toolId?: string; toolName?: string; input?: Record<string, unknown>; [key: string]: unknown }
    | { type: 'tool_result'; toolId?: string; toolName?: string; result?: { content?: string; isError?: boolean } | string }
    | { type: 'done' }
    | { type: 'error'; message?: string }
    | { type: 'status'; [key: string]: unknown }
    | { type: 'approval_required'; toolCallId: string; capabilityName: string; input?: Record<string, unknown>; message?: string }
    | { type: 'steer_received'; messages?: string[]; consoleMessages?: string[] }
    | { type: 'steer_returned'; messages?: string[] }
    | { type: 'takeover_required'; holders?: ChatHolder[] };
