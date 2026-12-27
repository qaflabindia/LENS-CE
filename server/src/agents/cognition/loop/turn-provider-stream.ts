import type {
    AgentRunInput,
    ConversationMessage,
    ConversationContentPart,
    NormalizedToolCall,
    PendingToolApproval,
    AgentLoopProgressState,
} from '../../types.js';
import type { AgentProvider } from '../agent-provider.js';
import type { AgentEventPublisherService, PublishContext } from '../../collaboration/agent-event-publisher.service.js';
import { ProgressStateMachine } from '../progress-state-machine.js';
import { HistoryManager } from '../history-manager.js';
import { numericUsage } from './tool-routing.js';
import { buildSilenceFallback } from './tool-loop-budget.js';
import { isPermanentProviderError, describeProviderError } from './evolution-manager.js';

export interface ProviderStreamResult {
    toolCallsThisTurn: NormalizedToolCall[];
    textPartsThisTurn: string[];
    turnEndedNormally: boolean;
    thisTurnInputTokens: number;
    thisTurnOutputTokens: number;
    turnWasMaxTokensTruncated: boolean;
    streamError: { message: string; code?: string; retryable?: boolean } | null;
    loopDone: boolean;
    emptyResponseRecoveryUsed: boolean;
    chatFinalResponseOnly: boolean;
}

export interface ProviderStreamContext {
    provider: AgentProvider;
    currentInput: AgentRunInput;
    pubCtx: PublishContext;
    publisher: AgentEventPublisherService;
    isChatRuntime: boolean;
    replay: PendingToolApproval | null;
    history: ConversationMessage[];
    progressState: AgentLoopProgressState;
    fsm: ProgressStateMachine;
    historyMgr: HistoryManager;
    runCtx: Record<string, unknown>;
    emptyResponseRecoveryUsed: boolean;
    lastTurnHadToolResults: boolean;
    chatFinalResponseOnly: boolean;
    toolTurns: number;
    sessionKey: string;
    publishLoopThinking: (text: string) => Promise<void>;
    drainSteering: () => Promise<string[]>;
    takeSteering: (messages: string[]) => Promise<void>;
}

export async function streamProviderTurn(
    ctx: ProviderStreamContext,
): Promise<ProviderStreamResult> {
    const {
        provider,
        currentInput,
        pubCtx,
        publisher,
        isChatRuntime,
        replay,
        history,
        progressState,
        fsm,
        historyMgr,
        runCtx,
        publishLoopThinking,
        drainSteering,
        takeSteering,
    } = ctx;

    const toolCallsThisTurn: NormalizedToolCall[] = [];
    const textPartsThisTurn: string[] = [];
    let turnEndedNormally = false;
    let thisTurnInputTokens = 0;
    let thisTurnOutputTokens = 0;
    let turnWasMaxTokensTruncated = false;
    let streamError: { message: string; code?: string; retryable?: boolean } | null = null;
    let loopDone = false;
    let emptyResponseRecoveryUsed = ctx.emptyResponseRecoveryUsed;
    let chatFinalResponseOnly = ctx.chatFinalResponseOnly;

    if (replay) {
        toolCallsThisTurn.push({ id: replay.toolCallId, name: replay.capabilityName, input: replay.input });
        history.push({ role: 'assistant', content: replay.assistantContent });
        turnEndedNormally = true;
    } else {
        await publishLoopThinking('Calling the selected model for the next action.');

        try {
            providerEvents: for await (const event of provider.run(currentInput)) {
                switch (event.type) {
                    case 'status':
                        break;

                    case 'text_delta': {
                        if (!isChatRuntime) {
                            await publisher.publishTextDelta(pubCtx, event.text);
                        }
                        if (event.text.length > 0) {
                            textPartsThisTurn.push(event.text);
                        }
                        break;
                    }

                    case 'thinking_delta': {
                        await publishLoopThinking(event.text);
                        break;
                    }

                    case 'tool_call': {
                        toolCallsThisTurn.push(event.toolCall);
                        break;
                    }

                    case 'done': {
                        const rawUsage = event.response?.usage as Record<string, unknown> | null | undefined;
                        thisTurnInputTokens = numericUsage(rawUsage, 'input_tokens', 'prompt_tokens', 'promptTokens');
                        thisTurnOutputTokens = numericUsage(rawUsage, 'output_tokens', 'completion_tokens', 'completionTokens');

                        if (event.response?.finishReason === 'max_tokens' && toolCallsThisTurn.length > 0) {
                            turnWasMaxTokensTruncated = true;
                        }

                        const assistantContent: ConversationContentPart[] = [];
                        const assistantText = textPartsThisTurn.join('');
                        if (assistantText.trim().length > 0) {
                            assistantContent.push({
                                type: 'text',
                                text: assistantText,
                            });
                        }
                        for (const tc of toolCallsThisTurn) {
                            assistantContent.push({
                                type: 'tool_use',
                                toolCallId: tc.id,
                                name: tc.name,
                                input: tc.input,
                            });
                        }
                        if (assistantContent.length > 0) {
                            history.push({ role: 'assistant', content: assistantContent });
                        }

                        if (toolCallsThisTurn.length === 0) {
                            const streamedText = textPartsThisTurn.join('');
                            const responseText = event.response?.text ?? '';
                            const hasText = streamedText.trim().length > 0 || responseText.trim().length > 0;
                            if (hasText) {
                                if (isChatRuntime && streamedText.length > 0) {
                                    await publisher.publishTextDelta(pubCtx, streamedText);
                                }
                                const steered = await drainSteering();
                                if (steered.length > 0) {
                                    await takeSteering(steered);
                                } else {
                                    await publisher.publishDone(
                                        pubCtx,
                                        event.response?.text ?? undefined,
                                    );
                                    loopDone = true;
                                }
                            } else if (isChatRuntime && !emptyResponseRecoveryUsed && ctx.lastTurnHadToolResults) {
                                emptyResponseRecoveryUsed = true;
                                chatFinalResponseOnly = true;
                                history.push({ role: 'assistant', content: [{ type: 'text', text: '(empty)' }] });
                                history.push({
                                    role: 'user',
                                    content: [{
                                        type: 'text',
                                        text:
                                            'You executed tools but returned an empty response. ' +
                                            'Reply to the user now using the tool results above — ' +
                                            'state what happened, what succeeded or failed, and what remains. ' +
                                            'Do not call any more tools.',
                                    }],
                                });
                                await publisher.publishStatus(
                                    pubCtx,
                                    'RUNNING',
                                    'Empty response after tools — nudging for a final reply.',
                                );
                            } else {
                                const fallback = buildSilenceFallback(progressState);
                                if (isChatRuntime) {
                                    await publisher.publishTextDelta(pubCtx, fallback);
                                }
                                await publisher.publishDone(pubCtx, fallback);
                                loopDone = true;
                            }
                        }

                        turnEndedNormally = true;
                        break;
                    }

                    case 'error': {
                        streamError = event.error;
                        turnEndedNormally = true;
                        break providerEvents;
                    }
                }
            }
        } catch (err: unknown) {
            streamError = {
                message: err instanceof Error ? err.message : String(err),
                code: 'PROVIDER_ERROR',
            };
            console.error(`[LLM✗] session=${(currentInput.sessionKey ?? currentInput.runId).slice(-12)} turn=${ctx.toolTurns} error=${streamError.message}`);
        }
    }

    if (streamError) {
        const message = streamError.message || String(streamError);
        const permanent = streamError.retryable === false || isPermanentProviderError(message);
        const errorCode = permanent ? 'PROVIDER_UNAVAILABLE' : 'PROVIDER_TRANSIENT';
        await publisher.publishError(
            pubCtx,
            `LLM provider error: ${describeProviderError(message)}`,
            errorCode,
        );
        fsm.transitionPhase(progressState, permanent ? 'BLOCKED' : 'RECOVERY');
        if (permanent) {
            progressState.blockers = fsm.appendUnique(progressState.blockers, `PROVIDER_ERROR: ${message}`);
        } else {
            progressState.recentFailures = [
                ...progressState.recentFailures,
                {
                    capabilityName: '__PROVIDER__',
                    code: errorCode,
                    message,
                    at: progressState.updatedAt,
                },
            ].slice(-8);
        }

        if (!permanent) {
            try {
                await publisher.persistCheckpointState(pubCtx, {
                    pendingToolCallId: '__PROVIDER_ERROR__',
                    pendingCapabilityName: '__PROVIDER_ERROR__',
                    pendingCapabilityInput: {},
                    conversationHistory: historyMgr.compactCheckpointHistory(history),
                    progressState,
                    runContext: runCtx as any,
                }, 'AUTONOMOUS_CONTINUATION');
            } catch (checkpointErr) {
                console.warn(
                    `[ToolCallLoopRunner] Checkpoint persistence skipped for session=${ctx.sessionKey.slice(-12)}:`,
                    checkpointErr,
                );
            }
        }

        await publisher.publishStatus(
            pubCtx,
            permanent ? 'BLOCKED' : 'FAILED',
            permanent
                ? `Halted until the provider configuration is repaired: ${describeProviderError(message)}`
                : `Transient provider failure after retries: ${describeProviderError(message)}`,
            permanent ? 'PROVIDER_UNAVAILABLE' : undefined,
        );
        loopDone = true;
    }

    if (!turnEndedNormally && !loopDone) {
        await publisher.publishDone(pubCtx, undefined);
        loopDone = true;
    }

    return {
        toolCallsThisTurn,
        textPartsThisTurn,
        turnEndedNormally,
        thisTurnInputTokens,
        thisTurnOutputTokens,
        turnWasMaxTokensTruncated,
        streamError,
        loopDone,
        emptyResponseRecoveryUsed,
        chatFinalResponseOnly,
    };
}
