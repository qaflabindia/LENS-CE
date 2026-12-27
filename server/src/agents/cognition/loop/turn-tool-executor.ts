import type {
    ConversationContentPart,
    NormalizedToolCall,
} from '../../types.js';
import type {
    AgentCapabilityCall,
    AgentCapabilityResult,
} from '../../capabilities/capability.types.js';
import { CAPABILITY_NAMES } from '../../constants.js';
import { requiresActionReconciliation } from '../agent-action-journal.service.js';
import type {
    ToolBatchExecutionContext,
    ToolBatchExecutionResult,
} from './loop-types.js';
import { formatToolResultPart } from './ccr-compression.js';
import {
    formatToolDenial,
    isApprovedForRun,
    handleDiscoveryUnlock,
    CapabilityExecutionInterrupted,
} from './tool-routing.js';
import { decideToolCall, executeCapability } from './tool-execution-pipeline.js';
import { strategizeStepFulfillment } from './step-fulfillment.js';
import { withGuardrailWarning, evolveAfterGuardrailHalt } from './evolution-manager.js';
import { handleToolExecutionFailure } from './turn-error-handler.js';

export async function executeTurnToolBatch(
    bctx: ToolBatchExecutionContext,
): Promise<ToolBatchExecutionResult> {
    const {
        toolCallsThisTurn,
        replay,
        input,
        ctx,
        pubCtx,
        execCtx,
        runCtx,
        history,
        progressState,
        fsm,
        historyMgr,
        publisher,
        guardrail,
        governance,
        actionJournal,
        provider,
        executor,
        inputMiddleware,
        policyHooks,
        idempotentTools,
        offeredCapabilityNames,
        lazilyHiddenCapabilityNames,
        capabilityCallAttempts,
        capabilityFailureAttempts,
        maxToolResultChars,
        capabilityTimeoutMs,
        isTaskRuntime,
        isChatRuntime,
        durablePauseAfterEachStep,
        thisTurnIndex,
        evolutionCountRef,
        realToolsUnlockedRef,
        discoveredCapabilityNamesRef,
    } = bctx;

    const toolResultParts: ConversationContentPart[] = replay ? [...replay.completedResults] : [];
    let freshRunHistoryReset: {
        toolCall: NormalizedToolCall;
        runId: string | null;
        startingStep: string | null;
    } | null = null;
    let stepFulfillmentOccurred = false;
    let haltAfterCurrentStep = false;
    let freshRunRestarted = false;
    let forcedFinalResponseText: string | null = null;
    let chatFinalResponseOnly = false;
    let evolutionHandledHistory = false;
    let loopDone = false;
    let waitingCall: NormalizedToolCall | null = null;

    for (let toolCallIndex = 0; toolCallIndex < toolCallsThisTurn.length; toolCallIndex++) {
        const toolCall = toolCallsThisTurn[toolCallIndex];
        if (!toolCall) continue;
        Object.assign(toolCall.input, fsm.resolveToolInput(progressState, toolCall));
        const failureKey = `${toolCall.name}:${JSON.stringify(toolCall.input)}`;
        const callAttempt = (capabilityCallAttempts.get(failureKey) ?? 0) + 1;
        capabilityCallAttempts.set(failureKey, callAttempt);
        pubCtx.toolCallIndex = toolCallIndex;
        pubCtx.attempt = callAttempt;
        const requestedCall: AgentCapabilityCall = {
            id: toolCall.id,
            name: toolCall.name,
            input: toolCall.input,
            orgId: ctx.orgId,
            taskId: ctx.taskId,
            agentRole: ctx.agentRole,
            sessionKey: ctx.sessionKey,
            allowedSkills: ctx.allowedSkills ?? null,
            workspaceRootId: ctx.workspaceRootId ?? 'workspace',
            workspaceUserId: ctx.agentUserId,
            callerRole: ctx.callerRole ?? undefined,
        };

        await publisher.publishToolRequested(
            pubCtx,
            toolCall.id,
            toolCall.name,
            toolCall.input,
        );

        const { call: capCall, decision } = await decideToolCall(
            requestedCall,
            offeredCapabilityNames,
            lazilyHiddenCapabilityNames,
            input.capabilities ?? [],
            governance,
            inputMiddleware,
            policyHooks,
        );

        if (decision.kind === 'deny') {
            await publisher.publishToolBlocked(
                pubCtx,
                toolCall.id,
                toolCall.name,
                decision.reason,
            );
            const guardrailDecision = guardrail.observe(toolCall.name, toolCall.input, true);
            progressState.repeatedFailureCounts = guardrail.getConsecutiveFailureCounts();
            const denial = formatToolDenial(decision.reason, decision.userHint);
            toolResultParts.push({
                type: 'tool_result',
                toolCallId: toolCall.id,
                content: guardrailDecision.warning ? withGuardrailWarning(denial, guardrailDecision.warning) : denial,
                isError: true,
            });
            if (guardrailDecision.halt) {
                const evolved = await evolveAfterGuardrailHalt(
                    publisher, pubCtx, guardrail, progressState, history, toolCallsThisTurn,
                    toolCall, toolCallIndex, guardrailDecision, true, toolResultParts, evolutionCountRef,
                );
                chatFinalResponseOnly = evolved.chatFinalResponseOnly;
                evolutionHandledHistory = evolved.evolutionHandledHistory;
                break;
            }
            continue;
        }

        const approved = isChatRuntime && (
            replay?.toolCallId === toolCall.id
            || isApprovedForRun(progressState, ctx.sessionKey, toolCall.name)
        );

        if (decision.kind === 'ask' && isChatRuntime && !approved) {
            waitingCall = toolCall;
            break;
        }

        if (governance) {
            await publisher.publishGovernanceAllowed(
                pubCtx,
                toolCall.id,
                toolCall.name,
            );

            if (decision.kind === 'ask' && !approved) {
                const historyWithResults = toolResultParts.length > 0
                    ? [...history, { role: 'user' as const, content: toolResultParts }]
                    : history;
                await publisher.persistCheckpointState(pubCtx, {
                    pendingToolCallId: toolCall.id,
                    pendingCapabilityName: toolCall.name,
                    pendingCapabilityInput: toolCall.input,
                    conversationHistory: historyMgr.compactCheckpointHistory(historyWithResults),
                    progressState,
                    runContext: runCtx as any,
                });
                await publisher.publishHumanCheckpointRequired(
                    pubCtx,
                    toolCall.id,
                    toolCall.name,
                );
                await publisher.publishStatus(
                    pubCtx,
                    'BLOCKED',
                    `Human approval required before executing ${toolCall.name}.`,
                    'HUMAN_CHECKPOINT',
                );
                loopDone = true;
                break;
            }
        }

        const capability = input.capabilities?.find((candidate) => candidate.name === toolCall.name);
        let result: AgentCapabilityResult;
        let actionId: string | undefined;
        try {
            if (isTaskRuntime && actionJournal && capability) {
                const action = await actionJournal.begin(capCall, capability);
                actionId = action.actionId;
                if (!action.execute) {
                    result = action.result;
                } else {
                    result = await executeCapability(executor, capCall, execCtx, input.signal, capabilityTimeoutMs ?? (10 * 60 * 1000), action.actionId);
                    await actionJournal.commit(action.actionId, result);
                }
            } else {
                result = await executeCapability(executor, capCall, execCtx, input.signal, capabilityTimeoutMs ?? (10 * 60 * 1000));
            }
        } catch (error) {
            if (actionId && actionJournal) {
                await actionJournal.fail(
                    actionId,
                    error,
                    capability ? requiresActionReconciliation(capability) : false,
                );
            }
            if (!(error instanceof CapabilityExecutionInterrupted)) throw error;
            result = {
                ok: false,
                safeMessage: error.message,
                error: {
                    code: error.code,
                    message: error.message,
                    retryable: error.code === 'CAPABILITY_TIMEOUT' && capability?.idempotent === true,
                },
                stateChanged: false,
            };
        }

        if (!result.ok) {
            result = await handleToolExecutionFailure(
                result,
                toolCall,
                thisTurnIndex,
                capabilityFailureAttempts,
                failureKey,
                capability,
                provider,
                input,
            );
        } else {
            capabilityFailureAttempts.delete(failureKey);
        }

        await publisher.publishToolCompleted(
            pubCtx,
            toolCall.id,
            toolCall.name,
            result,
        );

        handleDiscoveryUnlock(
            result,
            toolCall.name,
            realToolsUnlockedRef,
            discoveredCapabilityNamesRef,
            offeredCapabilityNames,
            input.capabilities ?? [],
        );

        fsm.updateProgressState(progressState, toolCall, result);

        if (
            isChatRuntime
            && result.ok
            && (
                toolCall.name === CAPABILITY_NAMES.COMPLETE_STEP
                || toolCall.name === CAPABILITY_NAMES.SUBMIT_TASK
            )
            && progressState.workflowStepStatuses?.length
        ) {
            const cursorLabel = toolCall.name === CAPABILITY_NAMES.SUBMIT_TASK
                ? 'User intention fulfilled — task submitted for review'
                : undefined;
            const capsule = await strategizeStepFulfillment(
                provider,
                input,
                progressState,
                result,
                history,
                thisTurnIndex,
                cursorLabel,
            );
            fsm.appendFulfillmentCapsule(progressState, capsule);
            stepFulfillmentOccurred = true;
            await publisher.publishProgress(pubCtx, {
                kind: 'step_fulfillment',
                phase: progressState.phase,
                step: capsule.step,
                status: capsule.status,
                contextReach: capsule.contextReach,
                contextNotes: capsule.contextNotes,
                capsule,
                progressState,
            });
            await publisher.publishTextDelta(pubCtx, `${capsule.userMessage}\n\n`);
        }

        if (
            result.ok
            && toolCall.name === CAPABILITY_NAMES.COMPLETE_STEP
            && durablePauseAfterEachStep
        ) {
            chatFinalResponseOnly = true;
            haltAfterCurrentStep = true;
            forcedFinalResponseText =
                'The user required a halt after each completed step. ' +
                'Do not call another tool or begin the next workflow step. ' +
                'Acknowledge the completed-step result and wait for a new user message.';
            await publisher.publishStatus(
                pubCtx,
                'RUNNING',
                'Step boundary reached — halting before the next workflow step.',
            );
        }

        if (
            isChatRuntime
            && result.ok
            && toolCall.name === CAPABILITY_NAMES.CLAIM_TASK
            && result.output?.freshExecutionSessionRequired === true
        ) {
            freshRunHistoryReset = {
                toolCall,
                runId: typeof result.output?.runId === 'string' ? result.output.runId : null,
                startingStep: typeof result.output?.startingStep === 'string' ? result.output.startingStep : null,
            };
            chatFinalResponseOnly = true;
            freshRunRestarted = true;
            forcedFinalResponseText =
                'A fresh audited workflow run was created from Step 1. ' +
                'Do not execute another tool in the previous run session. ' +
                'Tell the user the restart succeeded and continue Step 1 only in the fresh execution session on the next request.';
        }

        if (isTaskRuntime) {
            await publisher.publishProgress(pubCtx, {
                kind: 'runtime_state',
                phase: progressState.phase,
                capabilityName: toolCall.name,
                message: result.ok ? `${toolCall.name} completed.` : `${toolCall.name} failed.`,
                progressState,
            });
        }

        const guardrailDecision = guardrail.observe(
            toolCall.name,
            toolCall.input,
            !result.ok,
            {
                idempotent: idempotentTools.has(toolCall.name),
                resultContent: result.ok ? JSON.stringify(result.output ?? {}) : undefined,
            },
        );
        progressState.repeatedFailureCounts = guardrail.getConsecutiveFailureCounts();
        if (guardrailDecision.halt) {
            const evolved = await evolveAfterGuardrailHalt(
                publisher, pubCtx, guardrail, progressState, history, toolCallsThisTurn,
                toolCall, toolCallIndex, guardrailDecision, false, toolResultParts, evolutionCountRef,
            );
            chatFinalResponseOnly = evolved.chatFinalResponseOnly;
            evolutionHandledHistory = evolved.evolutionHandledHistory;
            break;
        }

        if (result.suspendPendingSteps) {
            const historyWithResults = toolResultParts.length > 0
                ? [...history, { role: 'user' as const, content: toolResultParts }]
                : history;
            await publisher.persistCheckpointState(pubCtx, {
                pendingToolCallId: toolCall.id,
                pendingCapabilityName: toolCall.name,
                pendingCapabilityInput: toolCall.input,
                conversationHistory: historyMgr.compactCheckpointHistory(historyWithResults),
                progressState,
                runContext: runCtx as any,
            }, 'STEPS_DELEGATED');
            await publisher.publishStatus(
                pubCtx,
                'BLOCKED',
                `Step delegation in progress (run: ${result.suspendPendingSteps.runId}). ` +
                'Session will resume automatically when all delegated steps complete.',
                'CHILD_RUNS',
            );
            loopDone = true;
            break;
        }

        const part = await formatToolResultPart(
            toolCall,
            result,
            capability,
            maxToolResultChars,
            input.orgId,
            publisher,
            pubCtx,
            guardrailDecision.warning,
        );
        toolResultParts.push(part);

        const skipRemaining = async (reason: string) => {
            const skippedCalls = toolCallsThisTurn.slice(toolCallIndex + 1);
            for (const skippedCall of skippedCalls) {
                await publisher.publishToolBlocked(pubCtx, skippedCall.id, skippedCall.name, reason);
                toolResultParts.push({
                    type: 'tool_result',
                    toolCallId: skippedCall.id,
                    content: `SKIPPED: ${reason}`,
                    isError: true,
                });
            }
        };

        if (haltAfterCurrentStep) {
            await skipRemaining('Skipped because the user required a halt after the completed workflow step.');
            break;
        }

        if (result.ok && toolCall.name === CAPABILITY_NAMES.HOLD_TASK) {
            chatFinalResponseOnly = true;
            forcedFinalResponseText =
                'The task is now on hold. Report the recorded hold reason and wait for the human to resume it. Do not call another tool.';
            await skipRemaining('Skipped because the task was placed on hold.');
            break;
        }
    }

    return {
        toolResultParts,
        waitingCall,
        freshRunHistoryReset,
        stepFulfillmentOccurred,
        haltAfterCurrentStep,
        freshRunRestarted,
        forcedFinalResponseText,
        chatFinalResponseOnly,
        evolutionHandledHistory,
        loopDone,
    };
}
