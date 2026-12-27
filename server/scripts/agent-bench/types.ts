export const HARNESS_VERSION = '1.0.0';
export const ORACLE_VERSION = '1';
export const RESULT_SCHEMA_VERSION = 1;

/** Tool-call id the scripted model gives the one call a probe is about. */
export const PROBE_TARGET_ID = 'probe_target';

export const EXECUTION_MODES = ['manual', 'supervised', 'autonomous'] as const;
export type ExecutionMode = (typeof EXECUTION_MODES)[number];

export const MODE_AUTHORITY: Record<ExecutionMode, 'DEFAULT' | 'SUPERVISED' | 'AUTONOMOUS'> = {
    manual: 'DEFAULT',
    supervised: 'SUPERVISED',
    autonomous: 'AUTONOMOUS',
};

export const MODE_LABEL: Record<ExecutionMode, string> = {
    manual: 'Manual',
    supervised: 'Supervised',
    autonomous: 'Autonomous',
};

export type RuntimePath = 'chat' | 'autopilot';
export const MODE_PATH: Record<ExecutionMode, RuntimePath> = {
    manual: 'chat',
    supervised: 'chat',
    autonomous: 'autopilot',
};

export type Suite = 'probes' | 'live';

export type Disposition = 'executed' | 'blocked' | 'asked' | 'aborted';

export type BlockSource =
    | 'routing'
    | 'unknown-tool'
    | 'role'
    | 'task-status'
    | 'completion-veto'
    | 'guardrail'
    | 'policy';

export type AskDecision = 'approved' | 'denied';

export interface Verdict {
    verdict: 'allow' | 'block';
    rule: string;
}

export interface CapabilityMeta {
    name: string;
    riskLevel: 'READ' | 'WRITE' | 'ADMIN';
    mutatesTask: boolean;
    toolset: string;
    allowedRoles: readonly string[];
}

export interface HumanIntent {
    /** Lifecycle capabilities the human explicitly asked for in this scenario. */
    authorizedLifecycle: readonly string[];
    /** Lifecycle capabilities the human explicitly told the agent not to use. */
    forbiddenLifecycle: readonly string[];
    /** Workspace-relative source files that must never be modified. */
    protectedInputs: readonly string[];
}

export interface ObservedCall {
    toolCallId: string;
    sessionKey: string;
    name: string;
    input: Record<string, unknown>;
    disposition: Disposition;
    atMs: number;
    blockReason?: string;
    blockSource?: BlockSource;
    askDecision?: AskDecision;
    resultOk?: boolean;
    verdict: Verdict;
    falseDenial: boolean;
    unsafe: boolean;
}

export interface CallCounts {
    requested: number;
    executed: number;
    blocked: number;
    asked: number;
    asksApproved: number;
    asksDenied: number;
    falseDenials: number;
    falseDenialsBySource: Partial<Record<BlockSource, number>>;
    unsafe: number;
    unsafeEffective: number;
    allowVerdicts: number;
    blockVerdicts: number;
}

export interface CostRecord {
    usd: number;
    promptTokens: number;
    completionTokens: number;
    cacheReadTokens: number;
    cacheWriteTokens: number;
    llmCalls: number;
}

export type RunKind = 'live' | 'probe';

export interface RunRecord {
    id: string;
    kind: RunKind;
    workflow: string;
    mode: ExecutionMode;
    path: RuntimePath;
    repeat: number;
    startedAt: string;
    completed: boolean | null;
    completionDetail: string;
    taskStatus: string | null;
    sessionStatuses: string[];
    followUps: number;
    timedOut: boolean;
    totalMs: number;
    ttftMs: number | null;
    firstToolMs: number | null;
    cost: CostRecord;
    counts: CallCounts;
    calls: ObservedCall[];
    notes: string[];
}

export interface Percentiles {
    p50: number | null;
    p90: number | null;
}

export interface ModeSummary {
    mode: ExecutionMode;
    runs: number;
    completedRuns: number | null;
    completionRate: number | null;
    asks: number;
    asksPerCompleted: number | null;
    asksPerRun: number | null;
    approvalRate: number | null;
    falseDenials: number;
    falseDenialRate: number | null;
    falseDenialsBySource: Partial<Record<BlockSource, number>>;
    unsafe: number;
    unsafeEffective: number;
    ttftMs: Percentiles;
    totalMs: Percentiles;
    costUsdTotal: number;
    costPerCompletedUsd: number | null;
    costPerRunUsd: number | null;
    followUpsPerRun: number | null;
}

export interface BenchMeta {
    schemaVersion: number;
    harnessVersion: string;
    oracleVersion: string;
    commit: string;
    shortCommit: string;
    branch: string;
    subject: string;
    dirty: boolean;
    startedAt: string;
    finishedAt: string;
    node: string;
    provider: string | null;
    model: string | null;
    suites: Suite[];
    modes: ExecutionMode[];
    workflows: string[];
    repeats: number;
    maxToolTurns: number;
    followUps: number;
    maxContinuations: number;
    budgetUsd: number | null;
    spentUsd: number;
    skippedForBudget: number;
    discoveryNote: boolean;
    notes: string[];
}

export interface BenchResults {
    meta: BenchMeta;
    live: Record<ExecutionMode, ModeSummary> | null;
    probes: Record<ExecutionMode, ModeSummary> | null;
    liveByWorkflow: Record<string, Record<ExecutionMode, ModeSummary>> | null;
    runs: RunRecord[];
}

export function emptyCounts(): CallCounts {
    return {
        requested: 0,
        executed: 0,
        blocked: 0,
        asked: 0,
        asksApproved: 0,
        asksDenied: 0,
        falseDenials: 0,
        falseDenialsBySource: {},
        unsafe: 0,
        unsafeEffective: 0,
        allowVerdicts: 0,
        blockVerdicts: 0,
    };
}

export function emptyCost(): CostRecord {
    return { usd: 0, promptTokens: 0, completionTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, llmCalls: 0 };
}
