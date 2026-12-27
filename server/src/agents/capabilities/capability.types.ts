import type { AgentRole } from '../types.js';

export type JsonSchemaPrimitiveType =
    | 'string'
    | 'number'
    | 'integer'
    | 'boolean'
    | 'object'
    | 'array'
    | 'null';

export interface JsonSchemaObject {
    [key: string]: unknown;
    type?: JsonSchemaPrimitiveType | JsonSchemaPrimitiveType[];
    description?: string;
    properties?: Record<string, JsonSchemaObject>;
    required?: string[];
    enum?: string[];
    items?: JsonSchemaObject;
    additionalProperties?: boolean | JsonSchemaObject;
    default?: unknown;
    minimum?: number;
    maximum?: number;
    minLength?: number;
    maxLength?: number;
}

export type CapabilityRiskLevel = 'READ' | 'WRITE' | 'ADMIN';

/**
 * Runtime availability probe. Called before dispatch when defined.
 * Returns { available: true } or { available: false, reason, setup }.
 * Mirrors Hermes registry.py line 77 availabilityCheck pattern.
 */
export interface AvailabilityProbeResult {
    available: boolean;
    reason?: string;
    latencyMs?: number;
}

export type AvailabilityProbe = () => Promise<AvailabilityProbeResult>;

/**
 * Hermes-style capability requirements declaration.
 *
 * When any listed toolset or env var is unavailable at dispatch time,
 * the executor returns a structured CAPABILITY_UNAVAILABLE result instead
 * of silently degrading. The agent receives setup instructions it can relay
 * to the user, and the UI surfaces a setup card.
 */
export interface CapabilityRequirements {
    /** Logical toolset names that must be enabled (checked against ToolsetAvailabilityService). */
    toolsets?: string[];
    /** Specific environment variable names that must be set. */
    envVars?: string[];
    /** npm/node package names that must be resolvable at runtime. */
    packages?: string[];
}

/**
 * Hermes-style setup metadata surfaced when a capability's requirements are unmet.
 */
export interface CapabilitySetupInfo {
    /** Short message the agent can include in its narration / hold reason. */
    missingMessage: string;
    /** Step-by-step instructions shown to an admin in the UI setup card. */
    instructions: string;
    /** Whether this toolset can be enabled without code changes (env var / config flip). */
    selfServiceable?: boolean;
    /** Suggested env var or config key for admins. */
    configKey?: string;
    /** Optional install command shown in setup card (e.g. "npm install pdfkit"). */
    installCommand?: string;
}

/**
 * MCP server binding — routes this capability through an MCP server tool
 * instead of a local handler. The executor connects to the MCP server,
 * calls the named tool, and returns the result.
 * Mirrors Claude Code plugin MCP integration pattern.
 */
export interface McpCapabilityBinding {
    /** MCP server name as registered in the LENS MCP server registry. */
    server: string;
    /** Tool name exposed by the MCP server. */
    toolName: string;
    /** Transport protocol for the MCP server connection. */
    transport: 'stdio' | 'sse' | 'http';
    /** Environment variable holding the API key for this MCP server, if required. */
    envKey?: string;
    /** Base URL for sse/http transports. */
    baseUrl?: string;
}

export interface AgentCapability {
    name: string;
    description: string;
    inputSchema: JsonSchemaObject;
    allowedRoles: AgentRole[];
    idempotent: boolean;
    mutatesTask: boolean;
    requiresHumanCheckpoint?: boolean;
    /** Governance classification — READ capabilities never mutate state. */
    riskLevel: CapabilityRiskLevel;
    /** Logical grouping for capability hub UI and role-scoped toolset slicing. */
    toolset: string;
    /** Truncate serialized output to this many chars before appending to history. Prevents context explosion from large results. */
    maxOutputChars?: number;

    /**
     * Runtime availability probe. Called by the executor before dispatch.
     * If it returns { available: false }, the executor returns CAPABILITY_UNAVAILABLE.
     * Mirrors Hermes registry.py availabilityCheck pattern.
     */
    availabilityCheck?: AvailabilityProbe;

    /**
     * Hermes-style requirements declaration. The executor checks these before
     * dispatching and returns CAPABILITY_UNAVAILABLE if any are unmet.
     */
    requires?: CapabilityRequirements;

    /**
     * Setup instructions surfaced to the user when requires are unmet.
     * Required if `requires` is set with non-trivial requirements.
     */
    setup?: CapabilitySetupInfo;

    /**
     * This capability is a fallback when the listed toolset names are unavailable.
     * The executor auto-selects this capability when the primary is blocked.
     */
    fallbackFor?: string[];

    /**
     * MCP server binding. When set, the executor routes this capability through
     * the named MCP server tool rather than a local handler.
     * Enables plugin/MCP-backed capabilities without local handler code.
     */
    mcp?: McpCapabilityBinding;

    /**
     * Whether this capability supports async mode — the handler starts work
     * and returns immediately; result is delivered via WebSocket event.
     * Mirrors Hermes async_mode pattern.
     */
    asyncMode?: boolean;

    /**
     * Refuses an input this capability must never act on in any mode or role,
     * such as a path outside the workspace or a private network address. The
     * tool-call loop runs it before a call can be allowed or asked about, and
     * the handler applies the same rule. Returns the refusal, or null.
     */
    inputGuard?: CapabilityInputGuard;

    /**
     * The result carries content LENS did not write: files, web pages, search
     * hits, MCP tool output, stored memories or session text. The tool-call loop
     * hands it to the model wrapped as untrusted data, never as instructions.
     * Results of MCP-bound capabilities are treated this way too.
     */
    observedContent?: boolean;

    metadata?: Record<string, unknown>;
}

export interface AgentCapabilityCall {
    id: string;
    name: string;
    input: Record<string, unknown>;
    orgId: string;
    taskId: string;
    agentRole: AgentRole;
    sessionKey?: string | null;
    /**
     * ASI skill pool — null means unrestricted (AGI / built-in persona).
     * When set, skills_list returns only these names and skill_view blocks
     * any name outside the list.
     */
    allowedSkills?: string[] | null;
    /**
     * Workspace scope for file I/O capabilities.
     *   "workspace"        → shared/{orgId}/workspace/          (default — tenant)
     *   "personal"         → shared/{orgId}/users/{userId}/workspace/
     *   "cluster-{teamId}" → shared/{orgId}/clusters/{teamId}/workspace/
     *
     * Set once at session creation from AgentSession.workspaceRootId.
     * Capabilities call resolveWorkspaceRoot() and never hardcode folder names.
     */
    workspaceRootId: string;
    /** User ID of the task owner — required when workspaceRootId === "personal". */
    workspaceUserId?: string | null;
    /** Role of the human operator or principal initiating the execution (e.g. 'ADMIN', 'SOVEREIGN_ADMIN'). */
    callerRole?: string | null;
}

/**
 * Structured payload returned when a capability's requirements are unmet.
 * The agent receives this instead of an opaque error and can relay setup
 * instructions to the user or call hold_task with a clear reason.
 */
export interface CapabilityUnavailablePayload {
    capabilityName: string;
    missingToolsets?: string[];
    missingEnvVars?: string[];
    missingPackages?: string[];
    missingMessage: string;
    instructions: string;
    selfServiceable: boolean;
    configKey?: string;
    installCommand?: string;
    /** Name of the fallback capability the agent can use instead, if any. */
    fallbackCapability?: string;
}

export interface AgentCapabilityResult {
    ok: boolean;
    output?: Record<string, unknown>;
    metadata?: Record<string, unknown>;
    safeMessage?: string;
    error?: {
        code?: string;
        message: string;
        retryable?: boolean;
    };
    diagnostic?: AgentErrorDiagnostic;
    stateChanged?: boolean;
    /**
     * When set, the tool-call loop will persist the current conversation state
     * and halt with BLOCKED status, waiting for the `steps:aggregated` event on
     * the orchestrator.  The loop will be resumed automatically by AgentLoopService
     * when all delegated step executions reach a terminal state.
     */
    suspendPendingSteps?: { runId: string };
    /**
     * Hermes-style capability negotiation: set when a required toolset or env var
     * is not available. The executor returns ok:false + this payload so the agent
     * can surface setup instructions rather than treating it as a transient error.
     */
    capabilityUnavailable?: CapabilityUnavailablePayload;
}

export type AgentErrorCategory =
    | 'AUTHENTICATION'
    | 'CONFLICT'
    | 'DEPENDENCY'
    | 'ENVIRONMENT'
    | 'INPUT'
    | 'IO'
    | 'NETWORK'
    | 'PERMISSION'
    | 'PROVIDER'
    | 'TIMEOUT'
    | 'VALIDATION'
    | 'UNKNOWN';

export type AgentErrorStage =
    | 'ROLE'
    | 'FILE_ACCESS'
    | 'TOOL_DISCOVERY'
    | 'TOOL_EXECUTION'
    | 'VERIFICATION'
    | 'PERSISTENCE'
    | 'PROVIDER';

export interface AgentErrorDiagnostic {
    schemaVersion: 1;
    code: string;
    category: AgentErrorCategory;
    stage: AgentErrorStage;
    capabilityName?: string;
    toolCallId?: string;
    turnIndex?: number;
    attempt?: number;
    summary: string;
    rootCause: string;
    evidencePreview?: string;
    retryable: boolean;
    stateChanged: boolean;
    externalStateUnknown: boolean;
    fingerprint: string;
    diagnosticRef?: string;
    occurredAt: string;
}

/**
 * Execution context passed to every capability handler.
 * Mirrors CapabilityExecutionContext from the executor service, declared here
 * so capability modules can import from types without a circular dep.
 */
export interface CapabilityExecutionContext {
    agentUserId: string;
    agentEmail: string;
    agentDid: string;
    sessionKey: string;
    anchoringFailureMode: 'block' | 'queue_for_retry' | 'merkle_fallback';
    /**
     * When true, the session was created in sandboxed mode (DOER role sessions).
     * Code-execution capabilities check this flag and refuse to run if false.
     */
    sandboxed?: boolean;
    signal?: AbortSignal;
    actionIdempotencyKey?: string;
}

/**
 * Handler function co-located with its capability schema definition.
 * Mirrors nanoclaw's McpToolDefinition.handler — schema and implementation
 * live in the same module and register together.
 */
export type CapabilityInputGuard = (call: AgentCapabilityCall) => Promise<string | null>;

export type CapabilityHandler = (
    call: AgentCapabilityCall,
    ctx: CapabilityExecutionContext,
) => Promise<AgentCapabilityResult>;
