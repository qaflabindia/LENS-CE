/**
 * ToolCallLoopRunner
 *
 * Orchestrates the provider-neutral agentic reasoning loop:
 *
 *   1. Seed conversation history from the initial prompt (turn 0).
 *   2. Call the provider with the current history. In chat, messages the person
 *      sent while the run works are added first, and read once more before it ends.
 *   3. Stream events:
 *      - text_delta  → forward to publisher for non-chat runs; buffer in chat
 *      - tool_call   → accumulate for this turn
 *      - done        → record assistant message; check for tool calls
 *      - error       → publish and halt
 *   4. For each accumulated tool call:
 *      a. Publish tool_requested
 *      b. One decision (if governance is wired): deny goes back to the model,
 *         ask waits for a person (inline in chat, a checkpoint otherwise)
 *      c. Execute via executor — publish tool_completed or tool_blocked
 *      d. Add normalized tool_result to history for the next turn
 *   5. Continue until:
 *      - Provider emits done with no tool calls  → publishDone, exit
 *      - Provider emits error                    → publishError, exit
 *      - maxToolTurns exceeded                   → publishError, exit
 */

import { createHash } from 'node:crypto';
import type {
    AgentRunInput,
    AgentLoopProgressState,
    ConversationMessage,
    ConversationContentPart,
    PendingToolApproval,
} from '../types.js';
import { ToolLoopGuardrail } from '../governance/tool-loop-guardrail.js';
import { ProgressStateMachine } from './progress-state-machine.js';
import { HistoryManager } from './history-manager.js';
import { filterFailedLoops } from './failed-loop-filter.js';
import { sanitizeConversationHistory } from '../context/conversation-history.js';

export * from './loop/loop-types.js';

import type {
    ToolCallLoopRunOutcome,
    ToolCallLoopConfig,
    ToolCallLoopRunContext,
    AgentRuntimeCheckpointData,
} from './loop/loop-types.js';
import { DEFAULT_MAX_TOOL_TURNS } from './loop/loop-types.js';
import { ROUTING_UNLOCK_CAPABILITY_NAMES } from './loop/tool-routing.js';
import { buildRunOutcome } from './loop/tool-loop-budget.js';
import { waitForApproval } from './loop/evolution-manager.js';
import { streamProviderTurn } from './loop/turn-provider-stream.js';
import { executeTurnToolBatch } from './loop/turn-tool-executor.js';
import {
    runSessionPreflight,
    buildLoopRunContexts,
    persistTurnSafely,
} from './loop/session-preflight.js';
import { runPreTurnChecks } from './loop/turn-pre-checks.js';
import { runTurnPostExecution } from './loop/turn-post-executor.js';
import {
    compactTurnHistory,
    resolveTurnCapabilities,
    handleSentinelTrigger,
} from './loop/turn-capabilities.js';

export class ToolCallLoopRunner {
    private readonly maxHistoryTokens: number;
    private readonly maxToolResultChars: number;
    private readonly runtimeMode: 'task' | 'chat';
    private readonly lazyToolLoading: boolean;
    private readonly crossPodPollInterval: number;
    private readonly stateInjectionInterval: number;

    private lastHistory: ConversationMessage[] = [];
    private lastProgressState: AgentLoopProgressState | null = null;
    private lastRunOutcome: ToolCallLoopRunOutcome | null = null;
    private readonly historyMgr: HistoryManager;
    private readonly fsm = new ProgressStateMachine();

    constructor(private readonly config: ToolCallLoopConfig) {
        this.maxHistoryTokens = config.maxHistoryTokens ?? 24_000;
        this.maxToolResultChars = config.maxToolResultChars ?? 30_000;
        this.runtimeMode = config.runtimeMode ?? 'task';
        this.lazyToolLoading = config.lazyToolLoading ?? (this.runtimeMode === 'chat');
        this.crossPodPollInterval = Math.max(1, config.crossPodPollInterval ?? 5);
        this.stateInjectionInterval = Math.max(1, config.stateInjectionInterval ?? 4);
        this.historyMgr = new HistoryManager(this.maxHistoryTokens);
    }

    async run(input: AgentRunInput, ctx: ToolCallLoopRunContext): Promise<ToolCallLoopRunOutcome> {
        const { pubCtx, execCtx, runContext } = buildLoopRunContexts(input, ctx, this.runtimeMode);

        const preflight = await runSessionPreflight(
            input,
            ctx,
            pubCtx,
            this.runtimeMode,
            this.config.publisher,
            this.fsm,
            this.historyMgr,
            this.config.governance,
        );

        if (preflight.earlyOutcome) {
            this.lastRunOutcome = preflight.earlyOutcome;
            return preflight.earlyOutcome;
        }

        const history = preflight.history;
        const progressState = preflight.progressState;
        this.lastProgressState = progressState;
        let approvedReplay = preflight.approvedReplay;
        let operatorMessageCursor = preflight.operatorMessageCursor;
        const consumedOperatorEventIds = preflight.consumedOperatorEventIds;

        const isTaskRuntime = this.runtimeMode === 'task';
        const isChatRuntime = this.runtimeMode === 'chat';
        const durablePauseAfterEachStep = Boolean(progressState.pauseAfterEachStep);

        const publishLoopThinking = async (text: string): Promise<void> => {
            if (!isChatRuntime) {
                await this.config.publisher.publishThinkingDelta(pubCtx, text);
            }
        };

        const guardrail = new ToolLoopGuardrail(this.config.guardrail);
        guardrail.seedConsecutiveFailures(progressState.repeatedFailureCounts ?? {});
        const idempotentTools = new Set(
            (input.capabilities ?? [])
                .filter((c) => c.idempotent && !c.mutatesTask)
                .map((c) => c.name),
        );

        const toolTurnsRef = { value: 0 };
        let loopDone = false;
        let budgetGraceUsed = false;
        let chatFinalResponseOnly = false;
        let forcedFinalResponseText: string | null = null;
        let freshRunRestarted = false;
        let awaitingApproval: PendingToolApproval | null = null;
        let cancellationMessage: string | null = null;
        let turnsSinceCrossPodPoll = this.crossPodPollInterval;
        let turnIndex = 0;
        const capabilityFailureAttempts = new Map<string, number>();
        const capabilityCallAttempts = new Map<string, number>();
        let emptyResponseRecoveryUsed = false;
        let lastTurnHadToolResults = false;
        const evolutionCountRef = { value: 0 };

        const hasUnlockPath = (input.capabilities ?? []).some(
            (capability) => ROUTING_UNLOCK_CAPABILITY_NAMES.has(capability.name),
        );
        const realToolsUnlockedRef = {
            value: !this.lazyToolLoading || !hasUnlockPath || progressState.capabilityDiscovery === 'done',
        };
        const discoveredCapabilityNamesRef: { value: Set<string> | null } = { value: null };

        let lastInjectedPhase: AgentLoopProgressState['phase'] | null = null;
        let lastInjectedTurnIndex = -1;

        if (this.config.turnStore?.getStartingTurnIndex) {
            try {
                turnIndex = await this.config.turnStore.getStartingTurnIndex(pubCtx.sessionKey);
            } catch (err) {
                console.warn(`[ToolCallLoopRunner] Failed to fetch starting turn index, defaulting to 0:`, err);
            }
        }

        const maxTurns = this.config.maxToolTurns ?? input.maxToolTurns ?? DEFAULT_MAX_TOOL_TURNS;

        const takeSteering = async (messages: string[]): Promise<void> => {
            for (const text of messages) {
                history.push({ role: 'user', content: [{ type: 'text', text }] });
            }
            toolTurnsRef.value = 0;
            budgetGraceUsed = false;
            emptyResponseRecoveryUsed = false;
            chatFinalResponseOnly = false;
            await this.config.publisher.publishSteeringReceived(pubCtx, messages);
        };
        const drainSteering = async (): Promise<string[]> => (
            isChatRuntime && this.config.steering && !freshRunRestarted ? this.config.steering.drain() : []
        );

        while (!loopDone) {
            const thisTurnIndex = turnIndex++;
            pubCtx.turnIndex = thisTurnIndex;
            delete pubCtx.toolCallIndex;
            delete pubCtx.attempt;
            forcedFinalResponseText = null;
            const replay = approvedReplay;
            approvedReplay = null;

            const preChecks = await runPreTurnChecks({
                thisTurnIndex,
                runtimeMode: this.runtimeMode,
                ctx,
                pubCtx,
                publisher: this.config.publisher,
                signal: input.signal,
                crossPodPollInterval: this.crossPodPollInterval,
                turnsSinceCrossPodPoll,
                replay,
                drainSteering,
                takeSteering,
                toolTurnsRef,
                maxTurns,
                budgetGraceUsed,
                progressState,
                fsm: this.fsm,
                history,
                historyMgr: this.historyMgr,
                runContext,
                budgetGuard: this.config.budgetGuard ?? null,
                input,
                operatorMessageCursor,
                consumedOperatorEventIds,
                publishLoopThinking,
            });

            turnsSinceCrossPodPoll = preChecks.turnsSinceCrossPodPoll;
            budgetGraceUsed = preChecks.budgetGraceUsed;
            if (preChecks.chatFinalResponseOnly) chatFinalResponseOnly = true;
            operatorMessageCursor = preChecks.operatorMessageCursor;
            if (preChecks.loopDone) {
                if (preChecks.cancellationMessage) cancellationMessage = preChecks.cancellationMessage;
                loopDone = true;
                break;
            }

            const cleanedHistory = filterFailedLoops(history);
            if (cleanedHistory.length !== history.length) {
                history.splice(0, history.length, ...cleanedHistory);
            }

            await compactTurnHistory(
                history,
                input.systemPrompt,
                ctx.orgId,
                ctx.sessionKey,
                this.maxHistoryTokens,
                this.config.contextCompressor ?? null,
                this.config.publisher,
                pubCtx,
            );
            this.historyMgr.repairDanglingToolUse(history);

            const {
                turnCapabilities,
                offeredCapabilityNames,
                lazilyHiddenCapabilityNames,
            } = await resolveTurnCapabilities(
                input.capabilities ?? [],
                chatFinalResponseOnly,
                realToolsUnlockedRef.value,
                discoveredCapabilityNamesRef.value,
                this.lazyToolLoading,
                this.config.governance,
                ctx.sessionKey,
                ctx.orgId,
            );

            const currentInput: AgentRunInput = { ...input, messages: history, capabilities: turnCapabilities };
            if (replay && input.capabilities?.some((capability) => capability.name === replay.capabilityName)) {
                offeredCapabilityNames.add(replay.capabilityName);
            }
            const offeredCapabilityHash = createHash('sha256')
                .update([...offeredCapabilityNames].sort().join('\n'))
                .digest('hex')
                .slice(0, 16);
            console.log(
                `[Loop] session=${ctx.sessionKey.slice(-12)} turn=${thisTurnIndex} ` +
                `phase=${progressState.phase} tools=${offeredCapabilityNames.size} ` +
                `tools_hash=${offeredCapabilityHash}`,
            );

            const streamResult = await streamProviderTurn({
                provider: this.config.provider,
                currentInput,
                pubCtx,
                publisher: this.config.publisher,
                isChatRuntime,
                replay,
                history,
                progressState,
                fsm: this.fsm,
                historyMgr: this.historyMgr,
                runCtx: runContext,
                emptyResponseRecoveryUsed,
                lastTurnHadToolResults,
                chatFinalResponseOnly,
                toolTurns: toolTurnsRef.value,
                sessionKey: ctx.sessionKey,
                publishLoopThinking,
                drainSteering,
                takeSteering,
            });

            emptyResponseRecoveryUsed = streamResult.emptyResponseRecoveryUsed;
            chatFinalResponseOnly = streamResult.chatFinalResponseOnly;
            const { toolCallsThisTurn, textPartsThisTurn, thisTurnInputTokens, thisTurnOutputTokens } = streamResult;

            const persistTurn = (toolResults: ConversationContentPart[], checkpoint?: AgentRuntimeCheckpointData) =>
                persistTurnSafely(
                    this.config.turnStore ?? null,
                    ctx.sessionKey,
                    thisTurnIndex,
                    textPartsThisTurn.length > 0 ? textPartsThisTurn.join('') : null,
                    toolCallsThisTurn.length > 0 ? toolCallsThisTurn : null,
                    toolResults.length > 0 ? toolResults : null,
                    thisTurnInputTokens,
                    thisTurnOutputTokens,
                    checkpoint,
                );

            if (streamResult.loopDone) {
                await persistTurn([]);
                break;
            }

            if (toolCallsThisTurn.length === 0) {
                await persistTurn([]);
                lastTurnHadToolResults = false;
                continue;
            }

            toolTurnsRef.value++;
            await publishLoopThinking(
                toolCallsThisTurn.length === 1
                    ? `Preparing to run ${toolCallsThisTurn[0].name}.`
                    : `Preparing to run ${toolCallsThisTurn.length} capability calls.`,
            );

            const sentinelResult = await handleSentinelTrigger(
                toolCallsThisTurn,
                realToolsUnlockedRef,
                input.capabilities ?? [],
                this.config.publisher,
                pubCtx,
                history,
                ctx.sessionKey,
            );
            if (sentinelResult.triggered) {
                await persistTurn(sentinelResult.sentinelParts);
                toolTurnsRef.value--;
                continue;
            }

            const batchResult = await executeTurnToolBatch({
                toolCallsThisTurn,
                replay,
                input,
                ctx,
                pubCtx,
                execCtx,
                runCtx: runContext,
                history,
                progressState,
                fsm: this.fsm,
                historyMgr: this.historyMgr,
                publisher: this.config.publisher,
                guardrail,
                governance: this.config.governance,
                actionJournal: this.config.actionJournal,
                provider: this.config.provider,
                executor: this.config.executor,
                inputMiddleware: this.config.inputMiddleware ?? [],
                policyHooks: this.config.policyHooks ?? [],
                idempotentTools,
                offeredCapabilityNames,
                lazilyHiddenCapabilityNames,
                capabilityCallAttempts,
                capabilityFailureAttempts,
                maxToolResultChars: this.maxToolResultChars,
                capabilityTimeoutMs: this.config.capabilityTimeoutMs,
                isTaskRuntime,
                isChatRuntime,
                durablePauseAfterEachStep,
                thisTurnIndex,
                evolutionCountRef,
                realToolsUnlockedRef,
                discoveredCapabilityNamesRef,
            });

            const {
                toolResultParts,
                waitingCall,
                stepFulfillmentOccurred,
                evolutionHandledHistory,
            } = batchResult;
            if (batchResult.chatFinalResponseOnly) chatFinalResponseOnly = true;
            if (batchResult.freshRunRestarted) freshRunRestarted = true;
            if (batchResult.forcedFinalResponseText) forcedFinalResponseText = batchResult.forcedFinalResponseText;
            if (batchResult.loopDone) loopDone = true;

            if (waitingCall) {
                awaitingApproval = await waitForApproval(this.config.publisher, history, waitingCall, toolResultParts, progressState, pubCtx);
                await persistTurn(toolResultParts);
                break;
            }

            lastTurnHadToolResults = toolResultParts.length > 0;

            const postResult = await runTurnPostExecution({
                toolResultParts,
                toolCallsThisTurn,
                freshRunHistoryReset: batchResult.freshRunHistoryReset,
                turnWasMaxTokensTruncated: streamResult.turnWasMaxTokensTruncated,
                forcedFinalResponseText,
                loopDone,
                evolutionHandledHistory,
                ctx,
                pubCtx,
                publisher: this.config.publisher,
                progressState,
                fsm: this.fsm,
                history,
                historyMgr: this.historyMgr,
                runContext,
                isTaskRuntime,
                isChatRuntime,
                toolTurns: toolTurnsRef.value,
                lastInjectedPhase,
                lastInjectedTurnIndex,
                stateInjectionInterval: this.stateInjectionInterval,
                stepFulfillmentOccurred,
                operatorMessageCursor,
                consumedOperatorEventIds,
                publishLoopThinking,
            });

            loopDone = postResult.loopDone;
            lastInjectedPhase = postResult.lastInjectedPhase;
            lastInjectedTurnIndex = postResult.lastInjectedTurnIndex;
            operatorMessageCursor = postResult.operatorMessageCursor;

            await persistTurn(
                toolResultParts,
                isTaskRuntime && !loopDone
                    ? {
                        conversationHistory: this.historyMgr.compactCheckpointHistory(history),
                        progressState,
                        runContext: runContext as AgentRuntimeCheckpointData['runContext'],
                    }
                    : undefined,
            );
        }

        this.lastHistory = sanitizeConversationHistory(history);
        const outcome: ToolCallLoopRunOutcome = cancellationMessage
            ? { status: 'CANCELLED', progressPhase: progressState.phase, errorMessage: cancellationMessage }
            : awaitingApproval
                ? {
                    status: 'BLOCKED',
                    progressPhase: progressState.phase,
                    errorMessage: `Waiting for approval to run ${awaitingApproval.capabilityName}.`,
                }
                : buildRunOutcome(progressState);
        this.lastRunOutcome = outcome;
        return outcome;
    }

    getFinalHistory(): ConversationMessage[] {
        return this.lastHistory;
    }

    getFinalProgressState(): AgentLoopProgressState | null {
        return this.lastProgressState
            ? this.fsm.normalizeProgressState(this.lastProgressState)
            : null;
    }

    getFinalOutcome(): ToolCallLoopRunOutcome | null {
        return this.lastRunOutcome;
    }
}

