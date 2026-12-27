import type {
    ConversationMessage,
    ConversationContentPart,
    NormalizedToolCall,
    AgentLoopProgressState,
} from '../../types.js';
import type { AgentEventPublisherService, PublishContext } from '../../collaboration/agent-event-publisher.service.js';
import { CAPABILITY_NAMES } from '../../constants.js';
import { ProgressStateMachine } from '../progress-state-machine.js';
import { HistoryManager } from '../history-manager.js';
import { readOperatorMessages, type OperatorMessageCursor } from '../chat-steering.js';
import type { ToolCallLoopRunContext } from './loop-types.js';
import { operatorEventMarker } from './tool-routing.js';

export interface TurnPostExecutionParams {
    toolResultParts: ConversationContentPart[];
    toolCallsThisTurn: NormalizedToolCall[];
    freshRunHistoryReset: {
        toolCall: NormalizedToolCall;
        runId: string | null;
        startingStep: string | null;
    } | null;
    turnWasMaxTokensTruncated: boolean;
    forcedFinalResponseText: string | null;
    loopDone: boolean;
    evolutionHandledHistory: boolean;
    ctx: ToolCallLoopRunContext;
    pubCtx: PublishContext;
    publisher: AgentEventPublisherService;
    progressState: AgentLoopProgressState;
    fsm: ProgressStateMachine;
    history: ConversationMessage[];
    historyMgr: HistoryManager;
    runContext: Record<string, unknown>;
    isTaskRuntime: boolean;
    isChatRuntime: boolean;
    toolTurns: number;
    lastInjectedPhase: AgentLoopProgressState['phase'] | null;
    lastInjectedTurnIndex: number;
    stateInjectionInterval: number;
    stepFulfillmentOccurred: boolean;
    operatorMessageCursor: OperatorMessageCursor;
    consumedOperatorEventIds: Set<string>;
    publishLoopThinking: (text: string) => Promise<void>;
}

export interface TurnPostExecutionResult {
    loopDone: boolean;
    lastInjectedPhase: AgentLoopProgressState['phase'] | null;
    lastInjectedTurnIndex: number;
    operatorMessageCursor: OperatorMessageCursor;
}

export async function runTurnPostExecution(
    params: TurnPostExecutionParams,
): Promise<TurnPostExecutionResult> {
    const {
        toolResultParts,
        toolCallsThisTurn,
        freshRunHistoryReset,
        turnWasMaxTokensTruncated,
        forcedFinalResponseText,
        evolutionHandledHistory,
        ctx,
        pubCtx,
        publisher,
        progressState,
        fsm,
        history,
        historyMgr,
        runContext,
        isTaskRuntime,
        isChatRuntime,
        toolTurns,
        stateInjectionInterval,
        stepFulfillmentOccurred,
        consumedOperatorEventIds,
        publishLoopThinking,
    } = params;

    let loopDone = params.loopDone;
    let lastInjectedPhase = params.lastInjectedPhase;
    let lastInjectedTurnIndex = params.lastInjectedTurnIndex;
    let operatorMessageCursor = params.operatorMessageCursor;

    if (!loopDone && ctx.allowedSkills !== null && ctx.allowedSkills !== undefined) {
        const poolViolation = toolCallsThisTurn.find(
            (tc) => tc.name === CAPABILITY_NAMES.SKILL_VIEW &&
                     typeof tc.input.name === 'string' &&
                     !ctx.allowedSkills!.includes(tc.input.name as string),
        );
        if (poolViolation) {
            const violatedSkill = poolViolation.input.name as string;
            const reason = `Skill "${violatedSkill}" is not in this persona's preferred skill pool.`;
            if (isChatRuntime) {
                const resultPart = toolResultParts.find(
                    (part) => part.type === 'tool_result' && part.toolCallId === poolViolation.id,
                );
                if (resultPart?.type === 'tool_result') {
                    resultPart.content +=
                        `\n\n[SKILL_POOL_ADVISORY] ${reason} Interactive execution may continue because the operator is present.`;
                }
                await publisher.publishStatus(
                    pubCtx,
                    'RUNNING',
                    `${reason} Continuing under interactive operator supervision.`,
                );
            } else {
                const historyWithResults = toolResultParts.length > 0
                    ? [...history, { role: 'user' as const, content: toolResultParts }]
                    : history;
                await publisher.persistCheckpointState(pubCtx, {
                    pendingToolCallId: '__SKILL_POOL_RESTRICTION__',
                    pendingCapabilityName: CAPABILITY_NAMES.SKILL_VIEW,
                    pendingCapabilityInput: { name: violatedSkill },
                    conversationHistory: historyMgr.compactCheckpointHistory(historyWithResults),
                    progressState,
                    runContext: runContext as any,
                }, 'SKILL_POOL_RESTRICTION');
                await publisher.publishStatus(
                    pubCtx,
                    'BLOCKED',
                    `${reason} Add it in Admin → Personas → AI Persona → Edit Persona, then resume this session.`,
                    'SKILL_POOL_RESTRICTION',
                );
                loopDone = true;
            }
        }
    }

    if (toolResultParts.length > 0 && !evolutionHandledHistory) {
        history.push({ role: 'user', content: toolResultParts });

        if (freshRunHistoryReset) {
            const claimResult = toolResultParts.find(
                (part) => part.type === 'tool_result' && part.toolCallId === freshRunHistoryReset.toolCall.id,
            );
            history.splice(0, history.length,
                {
                    role: 'user',
                    content: [{
                        type: 'text',
                        text:
                            `The user requested a fresh audited restart from Step 1. ` +
                            `Fresh run: ${freshRunHistoryReset.runId ?? 'created'}. ` +
                            `Starting step: ${freshRunHistoryReset.startingStep ?? 'first workflow step'}.`,
                    }],
                },
                {
                    role: 'assistant',
                    content: [{
                        type: 'tool_use',
                        toolCallId: freshRunHistoryReset.toolCall.id,
                        name: freshRunHistoryReset.toolCall.name,
                        input: freshRunHistoryReset.toolCall.input,
                    }],
                },
                ...(claimResult ? [{ role: 'user' as const, content: [claimResult] }] : []),
            );
        }

        if (turnWasMaxTokensTruncated) {
            history.push({
                role: 'user',
                content: [{
                    type: 'text',
                    text: '[SYSTEM: Your previous response was cut off because it reached the output token limit. ' +
                        'Any tool call that reported missing required fields (e.g. code_write_file missing "content") ' +
                        'was truncated — the field was never received by the server. ' +
                        'To recover: (1) Write shorter scripts — aim for under 100 lines per file. ' +
                        '(2) Split large scripts into multiple smaller files written in separate tool calls. ' +
                        '(3) Never omit the content field — include the complete file text inline.]',
                }],
            });
        }

        if (forcedFinalResponseText) {
            history.push({
                role: 'user',
                content: [{ type: 'text', text: `[STOP_TOOL_LOOP] ${forcedFinalResponseText}` }],
            });
        }
    }

    const hasDurableTaskContext = Boolean(
        progressState.workflowObjective
        || progressState.activeWorkflowStep
        || progressState.remainingWorkflowSteps?.length,
    );
    const shouldInjectRuntimeState = isTaskRuntime || hasDurableTaskContext;

    if (toolResultParts.length > 0 && !loopDone) {
        if (shouldInjectRuntimeState) {
            const phaseChanged = progressState.phase !== lastInjectedPhase;
            const periodicRefresh = (toolTurns - lastInjectedTurnIndex) >= stateInjectionInterval;
            if (phaseChanged || periodicRefresh || stepFulfillmentOccurred) {
                history.push(fsm.buildRuntimeStateMessage(progressState, true));
                lastInjectedPhase = progressState.phase;
                lastInjectedTurnIndex = toolTurns;
            }
        }

        if (isTaskRuntime) {
            const operatorUpdate = await readOperatorMessages(ctx.sessionKey, operatorMessageCursor);
            operatorMessageCursor = operatorUpdate.cursor;
            const unseenMessages = operatorUpdate.messages.filter(
                (message) => !consumedOperatorEventIds.has(message.id),
            );
            if (unseenMessages.length > 0) {
                for (const message of unseenMessages) consumedOperatorEventIds.add(message.id);
                history.push({
                    role: 'user',
                    content: [{
                        type: 'text',
                        text: '[OPERATOR UPDATE]\nThe following events supersede earlier objectives. Process them in order; the last event is authoritative. Replan before any further action.\n' + unseenMessages
                            .map((message) => `${operatorEventMarker(message.id)}\n${message.text}`)
                            .join('\n\n'),
                    }],
                });
                await publishLoopThinking(
                    'Operator update received. Adjusting the next step before continuing.',
                );
            }
        }
    }

    return {
        loopDone,
        lastInjectedPhase,
        lastInjectedTurnIndex,
        operatorMessageCursor,
    };
}
