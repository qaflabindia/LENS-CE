/**
 * ProgressStateMachine
 *
 * Owns the AgentLoopProgressState FSM: initialisation, normalisation,
 * phase transitions, and the runtime-state messages injected for session
 * continuity.
 *
 * Design principle: this class tracks FACTS about what has happened
 * (which capabilities ran, what phase the session is in, what the agent
 * wrote to working memory). It does NOT author the agent's next action,
 * plan, or recovery strategy. Those belong to the LLM.
 *
 * Removed deliberately:
 *   - syntheticResultForRedundantCall   (intercepted real capability calls)
 *   - missingFileHoldNeedsWorkspaceDiscovery  (keyword-matched the agent's own reasoning)
 *   - pendingAction strings              (code-authored next-step instructions)
 *   - hardcoded plan                    (code-authored task sequence)
 *   - Runtime rules injection           (re-injected system-prompt content on every turn)
 */

import type {
    AgentLoopProgressState,
    ConversationContentPart,
    ConversationMessage,
    NormalizedToolCall,
    PendingToolApproval,
    ToolResultBlock,
} from '../types.js';
import type { AgentErrorDiagnostic } from '../capabilities/capability.types.js';
import { CAPABILITY_NAMES } from '../constants.js';

const MAX_PROGRESS_ITEMS = 12;
const MAX_FAILURE_ITEMS = 8;
const MAX_WORKING_MEMORY_CHARS = 2_000;
const MAX_FILE_MANIFEST_PATHS = 300;
const MAX_FILE_MANIFEST_PROMPT_CHARS = 2_500;
const MAX_ACTIVE_ERRORS = 4;
const RECENT_COMPLETED_SHOWN = 6;
const MAX_FULFILLMENT_CAPSULES = 12;
const MAX_FULFILLMENT_FIELD_CHARS = 2_000;

export type ToolResultLike = {
    ok: boolean;
    output?: Record<string, unknown>;
    safeMessage?: string;
    error?: { code?: string; message: string };
    diagnostic?: AgentErrorDiagnostic;
};

export class ProgressStateMachine {

    initialProgressState(): AgentLoopProgressState {
        return {
            schemaVersion: 1,
            phase: 'BOOTSTRAP',
            claimedTask: false,
            capabilityDiscovery: 'pending',
            skillDiscovery: 'pending',
            loadedSkills: [],
            selectedSkillNames: null,
            repeatedFailureCounts: {},
            completedCapabilities: [],
            completedSteps: [],
            blockers: [],
            recentFailures: [],
            activeErrors: [],
            fileManifest: null,
            activeInputPaths: [],
            recentOutputPaths: [],
            lastWrittenScriptPath: null,
            workflowObjective: null,
            pauseAfterEachStep: false,
            lastIntentClassification: null,
            pendingApproval: null,
            runApprovals: null,
            activeWorkflowStep: null,
            remainingWorkflowSteps: [],
            workflowStepStatuses: [],
            fulfillmentCapsules: [],
            workingMemory: null,
            continuationCount: 0,
            updatedAt: new Date().toISOString(),
        };
    }

    normalizeProgressState(value: unknown): AgentLoopProgressState {
        if (!value || typeof value !== 'object' || Array.isArray(value)) {
            return this.initialProgressState();
        }
        const raw = value as Partial<AgentLoopProgressState> & { pendingAction?: unknown; plan?: unknown };
        const fallback = this.initialProgressState();
        return {
            schemaVersion: 1,
            phase: raw.phase ?? fallback.phase,
            claimedTask: Boolean(raw.claimedTask),
            capabilityDiscovery: raw.capabilityDiscovery ?? fallback.capabilityDiscovery,
            skillDiscovery: raw.skillDiscovery ?? fallback.skillDiscovery,
            loadedSkills: this.stringList(raw.loadedSkills),
            selectedSkillNames: Array.isArray(raw.selectedSkillNames)
                ? this.stringList(raw.selectedSkillNames)
                : null,
            repeatedFailureCounts: this.numberRecord(raw.repeatedFailureCounts),
            completedCapabilities: this.stringList(raw.completedCapabilities),
            completedSteps: this.stringList(raw.completedSteps),
            blockers: this.stringList(raw.blockers),
            recentFailures: Array.isArray(raw.recentFailures)
                ? raw.recentFailures.slice(-MAX_FAILURE_ITEMS).map((failure) => ({
                    capabilityName: String(failure.capabilityName || 'unknown'),
                    code: failure.code ?? null,
                    message: String(failure.message || 'Capability failed.'),
                    rootCause: typeof failure.rootCause === 'string' ? failure.rootCause : undefined,
                    fingerprint: typeof failure.fingerprint === 'string' ? failure.fingerprint : undefined,
                    diagnosticRef: typeof failure.diagnosticRef === 'string' ? failure.diagnosticRef : null,
                    at: String(failure.at || new Date().toISOString()),
                }))
                : [],
            activeErrors: this.normalizeActiveErrors(raw.activeErrors),
            fileManifest: this.normalizeFileManifest(raw.fileManifest),
            activeInputPaths: Array.isArray(raw.activeInputPaths)
                ? raw.activeInputPaths.filter((item): item is string => typeof item === 'string').slice(0, 20)
                : [],
            recentOutputPaths: Array.isArray(raw.recentOutputPaths)
                ? raw.recentOutputPaths.filter((item): item is string => typeof item === 'string').slice(-20)
                : [],
            lastWrittenScriptPath: typeof raw.lastWrittenScriptPath === 'string'
                ? raw.lastWrittenScriptPath
                : null,
            workflowObjective: typeof raw.workflowObjective === 'string'
                ? raw.workflowObjective.slice(0, MAX_WORKING_MEMORY_CHARS)
                : null,
            pauseAfterEachStep: Boolean(raw.pauseAfterEachStep),
            lastIntentClassification: raw.lastIntentClassification
                && typeof raw.lastIntentClassification === 'object'
                && !Array.isArray(raw.lastIntentClassification)
                ? {
                    request: typeof (raw.lastIntentClassification as Record<string, unknown>).request === 'string'
                        ? String((raw.lastIntentClassification as Record<string, unknown>).request).slice(0, MAX_WORKING_MEMORY_CHARS)
                        : '',
                    scope: (raw.lastIntentClassification as Record<string, unknown>).scope === 'workflow'
                        ? 'workflow'
                        : 'bounded',
                    isContinuation: Boolean((raw.lastIntentClassification as Record<string, unknown>).isContinuation),
                    cadence: ['PAUSE_AFTER_EACH_STEP', 'CONTINUOUS', 'INHERIT'].includes(
                        String((raw.lastIntentClassification as Record<string, unknown>).cadence),
                    )
                        ? (raw.lastIntentClassification as AgentLoopProgressState['lastIntentClassification'])!.cadence
                        : 'INHERIT',
                    rootRequest: typeof (raw.lastIntentClassification as Record<string, unknown>).rootRequest === 'string'
                        ? String((raw.lastIntentClassification as Record<string, unknown>).rootRequest).slice(0, MAX_WORKING_MEMORY_CHARS)
                        : '',
                    reasoningSummary: typeof (raw.lastIntentClassification as Record<string, unknown>).reasoningSummary === 'string'
                        ? String((raw.lastIntentClassification as Record<string, unknown>).reasoningSummary).slice(0, MAX_WORKING_MEMORY_CHARS)
                        : '',
                    classifiedAt: typeof (raw.lastIntentClassification as Record<string, unknown>).classifiedAt === 'string'
                        ? String((raw.lastIntentClassification as Record<string, unknown>).classifiedAt)
                        : new Date().toISOString(),
                }
                : null,
            pendingApproval: this.normalizePendingApproval(raw.pendingApproval),
            runApprovals: this.normalizeRunApprovals(raw.runApprovals),
            activeWorkflowStep: typeof raw.activeWorkflowStep === 'string'
                ? raw.activeWorkflowStep.slice(0, 300)
                : null,
            remainingWorkflowSteps: this.stringList(raw.remainingWorkflowSteps),
            workflowStepStatuses: this.normalizeWorkflowStepStatuses(raw.workflowStepStatuses),
            fulfillmentCapsules: this.normalizeFulfillmentCapsules(raw.fulfillmentCapsules),
            workingMemory: typeof raw.workingMemory === 'string'
                ? raw.workingMemory.slice(0, MAX_WORKING_MEMORY_CHARS)
                : null,
            continuationCount: Number.isFinite(raw.continuationCount) ? Number(raw.continuationCount) : 0,
            updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : fallback.updatedAt,
        };
    }

    /**
     * Update factual progress state after a tool call completes.
     * Only records what happened — does not author what the agent should do next.
     */
    updateProgressState(
        progress: AgentLoopProgressState,
        toolCall: NormalizedToolCall,
        result: ToolResultLike,
    ): void {
        progress.updatedAt = new Date().toISOString();
        progress.completedCapabilities = this.appendUnique(progress.completedCapabilities, toolCall.name);
        this.captureActiveInputPaths(progress, toolCall.input);

        if (!result.ok) {
            if (toolCall.name === CAPABILITY_NAMES.CODE_WRITE_FILE) {
                progress.lastWrittenScriptPath = null;
            }
            progress.phase = 'RECOVERY';
            const diagnostic = result.diagnostic;
            progress.recentFailures = [
                ...progress.recentFailures,
                {
                    capabilityName: toolCall.name,
                    code: diagnostic?.code ?? result.error?.code ?? null,
                    message: result.safeMessage ?? result.error?.message ?? 'Capability failed.',
                    rootCause: diagnostic?.rootCause,
                    fingerprint: diagnostic?.fingerprint,
                    diagnosticRef: diagnostic?.diagnosticRef ?? null,
                    at: progress.updatedAt,
                },
            ].slice(-MAX_FAILURE_ITEMS);
            if (diagnostic) this.upsertActiveError(progress, diagnostic, toolCall.name);
            return;
        }

        progress.activeErrors = (progress.activeErrors ?? [])
            .filter((error) => error.capabilityName !== toolCall.name);
        this.captureOutputPaths(progress, toolCall, result.output);

        switch (toolCall.name) {
            case CAPABILITY_NAMES.CLAIM_TASK:
                if (result.output?.executionMode === 'RESTART' && result.output?.reopened === true) {
                    const startingStep = typeof result.output?.startingStep === 'string'
                        ? result.output.startingStep
                        : null;
                    progress.completedCapabilities = [CAPABILITY_NAMES.CLAIM_TASK];
                    progress.completedSteps = [];
                    progress.blockers = [];
                    progress.recentFailures = [];
                    progress.activeErrors = [];
                    progress.repeatedFailureCounts = {};
                    progress.fileManifest = null;
                    progress.activeInputPaths = [];
                    progress.recentOutputPaths = [];
                    progress.lastWrittenScriptPath = null;
                    progress.fulfillmentCapsules = [];
                    progress.runApprovals = null;
                    progress.workingMemory = null;
                    progress.activeWorkflowStep = startingStep;
                    progress.remainingWorkflowSteps = (progress.workflowStepStatuses ?? [])
                        .filter((step) => step.actorRole === 'DOER')
                        .map((step) => step.title);
                    progress.workflowStepStatuses = (progress.workflowStepStatuses ?? []).map((step) => ({
                        ...step,
                        status: step.title === startingStep ? 'READY' : 'BLOCKED',
                    }));
                }
                progress.claimedTask = true;
                progress.phase = 'DISCOVERY';
                break;
            case CAPABILITY_NAMES.DISCOVER_CAPABILITIES:
                progress.capabilityDiscovery = 'done';
                progress.phase = 'DISCOVERY';
                break;
            case CAPABILITY_NAMES.SKILLS_LIST:
                progress.skillDiscovery = 'done';
                progress.phase = 'DISCOVERY';
                break;
            case CAPABILITY_NAMES.SKILL_VIEW: {
                const skillName = typeof toolCall.input.name === 'string' ? toolCall.input.name : null;
                if (skillName) {
                    progress.loadedSkills = this.appendUnique(progress.loadedSkills, skillName);
                }
                progress.phase = 'EXECUTION';
                break;
            }
            case CAPABILITY_NAMES.LIST_SHARED_FILES: {
                const entries = Array.isArray(result.output?.entries) ? result.output.entries : [];
                const paths = entries.flatMap((entry) => {
                    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return [];
                    const entryPath = (entry as Record<string, unknown>).path;
                    return typeof entryPath === 'string' ? [entryPath] : [];
                }).slice(0, MAX_FILE_MANIFEST_PATHS);
                progress.fileManifest = {
                    workspaceRootId: typeof result.output?.workspaceRootId === 'string'
                        ? result.output.workspaceRootId
                        : 'workspace',
                    folder: typeof result.output?.folder === 'string' ? result.output.folder : '.',
                    paths,
                    capturedAt: progress.updatedAt,
                };
                progress.activeInputPaths = [];
                progress.phase = 'DISCOVERY';
                break;
            }
            case CAPABILITY_NAMES.COMPLETE_STEP: {
                const completedStep = typeof result.output?.completedStep === 'string'
                    ? result.output.completedStep
                    : progress.activeWorkflowStep;
                if (completedStep) {
                    progress.completedSteps = this.appendUnique(progress.completedSteps, completedStep);
                    progress.remainingWorkflowSteps = (progress.remainingWorkflowSteps ?? [])
                        .filter((step) => step !== completedStep);
                    progress.workflowStepStatuses = (progress.workflowStepStatuses ?? []).map((step) => (
                        step.title === completedStep ? { ...step, status: 'COMPLETED' } : step
                    ));
                }
                const nextStep = result.output?.nextStep;
                const nextStepRecord = nextStep && typeof nextStep === 'object' && !Array.isArray(nextStep)
                    ? nextStep as Record<string, unknown>
                    : null;
                const nextStepTitle = typeof nextStepRecord?.title === 'string'
                    ? nextStepRecord.title
                    : null;
                const nextActorRole = typeof nextStepRecord?.actorRole === 'string'
                    ? nextStepRecord.actorRole
                    : null;
                progress.activeWorkflowStep = nextStepTitle && nextActorRole !== 'REVIEWER'
                    ? nextStepTitle
                    : null;
                if (nextStepTitle && nextActorRole !== 'REVIEWER') {
                    progress.remainingWorkflowSteps = this.appendUnique(
                        progress.remainingWorkflowSteps ?? [],
                        nextStepTitle,
                    );
                }
                progress.phase = 'EXECUTION';
                break;
            }
            case CAPABILITY_NAMES.SUBMIT_TASK:
            case CAPABILITY_NAMES.APPROVE_TASK:
                progress.phase = 'DONE';
                break;
            case CAPABILITY_NAMES.HOLD_TASK:
                progress.phase = 'BLOCKED';
                progress.blockers = this.appendUnique(
                    progress.blockers,
                    result.safeMessage ?? String(result.output?.reason ?? result.output?.message ?? 'hold_task requested'),
                );
                break;
            case CAPABILITY_NAMES.REQUEST_CAPABILITY_SETUP:
                // Informational only — the agent logged a toolset need and received availability status.
                // The agent decides its own next step; the session is not blocked.
                progress.phase = 'EXECUTION';
                break;
            case CAPABILITY_NAMES.HEARTBEAT: {
                const workingMemory = result.output?.workingMemory;
                if (typeof workingMemory === 'string') {
                    progress.workingMemory = workingMemory.slice(0, MAX_WORKING_MEMORY_CHARS);
                }
                progress.phase = 'EXECUTION';
                break;
            }
            default:
                progress.phase = 'EXECUTION';
                break;
        }
    }

    /**
     * Build the runtime state message injected at the start of each turn.
     *
     * Contains factual session state only — what has been done, what the agent
     * wrote to its own working memory, and what blockers are known. Does NOT
     * tell the agent what to do next; that is the agent's own reasoning.
     */
    buildRuntimeStateMessage(progress: AgentLoopProgressState, isContinuation: boolean): ConversationMessage {
        // Show only the most recent completed capabilities to limit token cost.
        // Full history is visible in the conversation itself.
        const recentCompleted = progress.completedCapabilities.slice(-RECENT_COMPLETED_SHOWN);
        const completedStr = recentCompleted.length > 0
            ? recentCompleted.join(', ') + (progress.completedCapabilities.length > RECENT_COMPLETED_SHOWN ? ' (+ earlier)' : '')
            : 'none';
        const blockers = progress.blockers.length > 0 ? progress.blockers.join(' | ') : 'none';

        const parts = [
            // Reinforced at the injection point, not just in the system prompt: this
            // whole block is engineering-facing bookkeeping the model must reason over
            // silently. It must never surface field names, brackets, or this phrasing
            // in a reply — that reads as a system log to the person on the other end.
            '[Silent internal state below — use it to decide the next action only; ' +
            'the user never sees this block and it must not be echoed, quoted, or paraphrased to them.]',
            `[Runtime phase: ${progress.phase}${isContinuation ? ', continuation' : ''}]`,
            `Recent tools: ${completedStr}`,
        ];
        if (blockers !== 'none') parts.push(`Blockers: ${blockers}`);
        const activeErrors = progress.activeErrors ?? [];
        if (activeErrors.length > 0) {
            parts.push('Active errors: ' + activeErrors.map((error) => [
                `${error.capabilityName}/${error.code}`,
                `cause=${error.rootCause}`,
                `attempts=${error.attemptCount}`,
                `retryable=${error.retryable ? 'yes' : 'no'}`,
                `stateUnknown=${error.externalStateUnknown ? 'yes' : 'no'}`,
                `fingerprint=${error.fingerprint}`,
                error.diagnosticRef ? `diagnostic=ccr:${error.diagnosticRef}` : null,
            ].filter(Boolean).join(' ')).join(' | '));
        }
        const manifest = progress.fileManifest;
        if (manifest && manifest.paths.length > 0) {
            const groundedPaths = progress.activeInputPaths?.length
                ? progress.activeInputPaths
                : manifest.paths;
            const visiblePaths: string[] = [];
            let promptChars = 0;
            for (const manifestPath of groundedPaths) {
                if (promptChars + manifestPath.length > MAX_FILE_MANIFEST_PROMPT_CHARS) break;
                visiblePaths.push(manifestPath);
                promptChars += manifestPath.length;
            }
            const omitted = groundedPaths.length - visiblePaths.length;
            parts.push(
                `File manifest (workspaceRootId=${manifest.workspaceRootId}, folder=${manifest.folder}): ${JSON.stringify(visiblePaths)}`
                + (omitted > 0 ? ` (${omitted} additional paths remain in the durable checkpoint)` : ''),
            );
        }
        if (progress.recentOutputPaths?.length) {
            parts.push(`Recent output paths: ${JSON.stringify(progress.recentOutputPaths.slice(-8))}`);
        }
        if (progress.lastWrittenScriptPath) {
            parts.push(`Last written script: ${progress.lastWrittenScriptPath}`);
        }
        if (progress.workflowObjective) {
            parts.push(`Durable workflow objective: ${progress.workflowObjective}`);
        }
        if (progress.pauseAfterEachStep) {
            parts.push('Execution cadence: halt after the next successful complete_step, report the step result, and wait for a new user message before starting another step.');
        }
        if (progress.lastIntentClassification) {
            parts.push(`Last LLM intent entities: ${JSON.stringify(progress.lastIntentClassification)}`);
        }
        if (progress.activeWorkflowStep) {
            parts.push(`Active workflow step: ${progress.activeWorkflowStep}`);
        }
        if (progress.remainingWorkflowSteps?.length) {
            parts.push(`Remaining workflow steps: ${JSON.stringify(progress.remainingWorkflowSteps)}`);
        }
        if (progress.workflowStepStatuses?.length) {
            parts.push(
                'Workflow status: ' + progress.workflowStepStatuses
                    .map((step) => `${step.title}=${step.status}/${step.actorRole}`)
                    .join(' | '),
            );
        }
        if (progress.fulfillmentCapsules?.length) {
            parts.push(
                'Durable step fulfilments: ' + JSON.stringify(
                    progress.fulfillmentCapsules.slice(-4).map((capsule) => ({
                        step: capsule.step,
                        status: capsule.status,
                        result: capsule.toolResultsSummary,
                        struggle: capsule.struggle,
                        resolution: capsule.resolution,
                        evidence: capsule.evidenceSummary,
                        remaining: capsule.remainingWork,
                        nextStep: capsule.nextStep,
                        contextReach: capsule.contextReach,
                        contextNotes: capsule.contextNotes,
                    })),
                ),
            );
        }
        if (progress.workingMemory?.trim()) parts.push(`Memory: ${progress.workingMemory.trim()}`);

        return {
            role: 'user',
            content: [{ type: 'text', text: parts.join(' · ') }],
        };
    }

    /**
     * Factual notice injected when the turn budget is exhausted.
     * Does not prescribe what the agent should do with the final turn.
     */
    buildBudgetGraceMessage(maxTurns: number): ConversationMessage {
        return {
            role: 'user',
            content: [{
                type: 'text',
                text: `Tool turn budget (${maxTurns}) reached. This is the final turn before this session checkpoints.`,
            }],
        };
    }

    /**
     * Explicit phase transition for loop-level events that the tool-call FSM
     * doesn't cover (budget exhaustion, provider error, external blocks).
     * Centralises all phase mutations so they stay auditable and testable.
     */
    transitionPhase(progress: AgentLoopProgressState, phase: AgentLoopProgressState['phase']): void {
        progress.phase = phase;
        progress.updatedAt = new Date().toISOString();
    }

    // ── Helpers (package-private — used by ToolCallLoopRunner for state mutations) ──

    stringList(value: unknown): string[] {
        return Array.isArray(value)
            ? value.filter((item): item is string => typeof item === 'string').slice(-MAX_PROGRESS_ITEMS)
            : [];
    }

    private normalizePendingApproval(value: unknown): PendingToolApproval | null {
        if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
        const raw = value as Record<string, unknown>;
        if (typeof raw.toolCallId !== 'string' || typeof raw.capabilityName !== 'string') return null;
        if (!Array.isArray(raw.assistantContent)) return null;
        const assistantContent = raw.assistantContent as ConversationContentPart[];
        const holdsWaitingCall = assistantContent.some(
            (part) => part?.type === 'tool_use' && part.toolCallId === raw.toolCallId,
        );
        if (!holdsWaitingCall) return null;
        return {
            toolCallId: raw.toolCallId,
            capabilityName: raw.capabilityName,
            input: raw.input && typeof raw.input === 'object' && !Array.isArray(raw.input)
                ? raw.input as Record<string, unknown>
                : {},
            message: typeof raw.message === 'string' ? raw.message : '',
            assistantContent,
            completedResults: Array.isArray(raw.completedResults)
                ? (raw.completedResults as ToolResultBlock[]).filter((part) => part?.type === 'tool_result')
                : [],
            requestedAt: typeof raw.requestedAt === 'string' ? raw.requestedAt : new Date().toISOString(),
        };
    }

    private normalizeRunApprovals(value: unknown): AgentLoopProgressState['runApprovals'] {
        if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
        const raw = value as Record<string, unknown>;
        if (typeof raw.sessionKey !== 'string') return null;
        return { sessionKey: raw.sessionKey, capabilities: this.stringList(raw.capabilities) };
    }

    numberRecord(value: unknown): Record<string, number> {
        if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
        const result: Record<string, number> = {};
        for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
            if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) result[key] = raw;
        }
        return result;
    }

    appendUnique(list: string[], value: string): string[] {
        return [...new Set([...list, value])].slice(-MAX_PROGRESS_ITEMS);
    }

    appendFulfillmentCapsule(
        progress: AgentLoopProgressState,
        capsule: NonNullable<AgentLoopProgressState['fulfillmentCapsules']>[number],
    ): void {
        progress.fulfillmentCapsules = [
            ...(progress.fulfillmentCapsules ?? []),
            capsule,
        ].slice(-MAX_FULFILLMENT_CAPSULES);
        progress.updatedAt = new Date().toISOString();
    }

    resolveToolInput(
        progress: AgentLoopProgressState,
        toolCall: NormalizedToolCall,
    ): Record<string, unknown> {
        if (
            toolCall.name === CAPABILITY_NAMES.CODE_RUN_SCRIPT
            && toolCall.input.filePath === undefined
            && !['path', 'file_path', 'filename', 'fileName', 'scriptPath', 'script_path']
                .some((key) => typeof toolCall.input[key] === 'string')
            && progress.lastWrittenScriptPath
        ) {
            return { ...toolCall.input, filePath: progress.lastWrittenScriptPath };
        }
        return toolCall.input;
    }

    private normalizeFileManifest(value: unknown): AgentLoopProgressState['fileManifest'] {
        if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
        const manifest = value as Record<string, unknown>;
        return {
            workspaceRootId: typeof manifest.workspaceRootId === 'string' ? manifest.workspaceRootId : 'workspace',
            folder: typeof manifest.folder === 'string' ? manifest.folder : '.',
            paths: Array.isArray(manifest.paths)
                ? manifest.paths
                    .filter((item): item is string => typeof item === 'string')
                    .slice(0, MAX_FILE_MANIFEST_PATHS)
                : [],
            capturedAt: typeof manifest.capturedAt === 'string' ? manifest.capturedAt : new Date().toISOString(),
        };
    }

    private normalizeActiveErrors(value: unknown): NonNullable<AgentLoopProgressState['activeErrors']> {
        if (!Array.isArray(value)) return [];
        return value.flatMap((entry) => {
            if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return [];
            const error = entry as Record<string, unknown>;
            if (
                typeof error.capabilityName !== 'string'
                || typeof error.code !== 'string'
                || typeof error.rootCause !== 'string'
                || typeof error.fingerprint !== 'string'
            ) return [];
            return [{
                capabilityName: error.capabilityName,
                code: error.code,
                rootCause: error.rootCause,
                fingerprint: error.fingerprint,
                diagnosticRef: typeof error.diagnosticRef === 'string' ? error.diagnosticRef : null,
                attemptCount: typeof error.attemptCount === 'number' ? error.attemptCount : 1,
                retryable: Boolean(error.retryable),
                externalStateUnknown: Boolean(error.externalStateUnknown),
                lastObservedAt: typeof error.lastObservedAt === 'string'
                    ? error.lastObservedAt
                    : new Date().toISOString(),
            }];
        }).slice(-MAX_ACTIVE_ERRORS);
    }

    private normalizeWorkflowStepStatuses(
        value: unknown,
    ): NonNullable<AgentLoopProgressState['workflowStepStatuses']> {
        if (!Array.isArray(value)) return [];
        return value.flatMap((entry) => {
            if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return [];
            const step = entry as Record<string, unknown>;
            if (
                typeof step.title !== 'string'
                || typeof step.status !== 'string'
                || typeof step.actorRole !== 'string'
            ) return [];
            return [{
                title: step.title.slice(0, 300),
                status: step.status.slice(0, 100),
                actorRole: step.actorRole.slice(0, 100),
            }];
        }).slice(-MAX_PROGRESS_ITEMS);
    }

    private normalizeFulfillmentCapsules(
        value: unknown,
    ): NonNullable<AgentLoopProgressState['fulfillmentCapsules']> {
        if (!Array.isArray(value)) return [];
        const text = (candidate: unknown): string => (
            typeof candidate === 'string'
                ? candidate.slice(0, MAX_FULFILLMENT_FIELD_CHARS)
                : ''
        );
        return value.flatMap((entry) => {
            if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return [];
            const capsule = entry as Record<string, unknown>;
            if (typeof capsule.step !== 'string' || typeof capsule.objective !== 'string') return [];
            const status = ['COMPLETED', 'PARTIAL', 'FAILED', 'BLOCKED'].includes(String(capsule.status))
                ? String(capsule.status) as 'COMPLETED' | 'PARTIAL' | 'FAILED' | 'BLOCKED'
                : 'PARTIAL';
            const contextReach = [
                'NOT_REACHED',
                'PARTIAL',
                'REACHED_WITH_IRRELEVANCE',
                'REACHED_RELEVANT',
            ].includes(String(capsule.contextReach))
                ? String(capsule.contextReach) as NonNullable<AgentLoopProgressState['fulfillmentCapsules']>[number]['contextReach']
                : 'PARTIAL';
            return [{
                step: text(capsule.step),
                objective: text(capsule.objective),
                status,
                actionsSummary: text(capsule.actionsSummary),
                toolResultsSummary: text(capsule.toolResultsSummary),
                struggle: text(capsule.struggle),
                resolution: text(capsule.resolution),
                evidenceSummary: text(capsule.evidenceSummary),
                remainingWork: text(capsule.remainingWork),
                nextStep: typeof capsule.nextStep === 'string' ? text(capsule.nextStep) : null,
                contextReach,
                contextNotes: text(capsule.contextNotes),
                userMessage: text(capsule.userMessage),
                createdAt: typeof capsule.createdAt === 'string'
                    ? capsule.createdAt
                    : new Date().toISOString(),
            }];
        }).slice(-MAX_FULFILLMENT_CAPSULES);
    }

    private upsertActiveError(
        progress: AgentLoopProgressState,
        diagnostic: AgentErrorDiagnostic,
        capabilityName: string,
    ): void {
        const existing = (progress.activeErrors ?? [])
            .find((error) => error.fingerprint === diagnostic.fingerprint);
        const next = (progress.activeErrors ?? [])
            .filter((error) => error.fingerprint !== diagnostic.fingerprint);
        next.push({
            capabilityName,
            code: diagnostic.code,
            rootCause: diagnostic.rootCause,
            fingerprint: diagnostic.fingerprint,
            diagnosticRef: diagnostic.diagnosticRef ?? null,
            attemptCount: Math.max(diagnostic.attempt ?? 1, (existing?.attemptCount ?? 0) + 1),
            retryable: diagnostic.retryable,
            externalStateUnknown: diagnostic.externalStateUnknown,
            lastObservedAt: diagnostic.occurredAt,
        });
        progress.activeErrors = next.slice(-MAX_ACTIVE_ERRORS);
    }

    private captureActiveInputPaths(progress: AgentLoopProgressState, input: Record<string, unknown>): void {
        const manifestPaths = new Set(progress.fileManifest?.paths ?? []);
        if (manifestPaths.size === 0) return;
        const candidates = this.collectStrings(input);
        const matched = candidates.filter((candidate) => manifestPaths.has(candidate));
        if (matched.length === 0) return;
        progress.activeInputPaths = [...new Set([...(progress.activeInputPaths ?? []), ...matched])].slice(-20);
    }

    private captureOutputPaths(
        progress: AgentLoopProgressState,
        toolCall: NormalizedToolCall,
        output: Record<string, unknown> | undefined,
    ): void {
        if (!output) return;
        const paths = Object.entries(output).flatMap(([key, value]) => (
            /path$/i.test(key)
            && typeof value === 'string'
            && value.length > 0
            && !value.startsWith('/')
                ? [value]
                : []
        ));
        if (paths.length > 0) {
            progress.recentOutputPaths = [...new Set([...(progress.recentOutputPaths ?? []), ...paths])].slice(-20);
        }
        const filePath = typeof output.filePath === 'string' ? output.filePath : null;
        if (
            toolCall.name === CAPABILITY_NAMES.CODE_WRITE_FILE
            && filePath
            && /\.(?:py|js|cjs|mjs)$/i.test(filePath)
        ) {
            progress.lastWrittenScriptPath = filePath;
        }
    }

    private collectStrings(value: unknown): string[] {
        if (typeof value === 'string') return [value];
        if (Array.isArray(value)) return value.flatMap((entry) => this.collectStrings(entry));
        if (!value || typeof value !== 'object') return [];
        return Object.values(value as Record<string, unknown>)
            .flatMap((entry) => this.collectStrings(entry));
    }
}
