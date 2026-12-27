import type {
    AgentRunInput,
    ConversationMessage,
    PendingToolApproval,
    AgentLoopProgressState,
} from '../../types.js';
import type { AgentEventPublisherService, PublishContext } from '../../collaboration/agent-event-publisher.service.js';
import prisma from '../../../lib/prisma.js';
import { DEAD_TASK_STATUSES } from '../../governance/task-status-policy.js';
import { ProgressStateMachine } from '../progress-state-machine.js';
import { HistoryManager } from '../history-manager.js';
import { readOperatorMessages, type OperatorMessageCursor } from '../chat-steering.js';
import type { ToolCallLoopRunContext, ToolLoopBudgetGuard } from './loop-types.js';
import { operatorEventMarker } from './tool-routing.js';
import { budgetSummary, buildSilenceFallback } from './tool-loop-budget.js';

export interface PreTurnCheckParams {
    thisTurnIndex: number;
    runtimeMode: 'task' | 'chat';
    ctx: ToolCallLoopRunContext;
    pubCtx: PublishContext;
    publisher: AgentEventPublisherService;
    signal: AbortSignal | undefined;
    crossPodPollInterval: number;
    turnsSinceCrossPodPoll: number;
    replay: PendingToolApproval | null;
    drainSteering: () => Promise<string[]>;
    takeSteering: (messages: string[]) => Promise<void>;
    toolTurnsRef: { value: number };
    maxTurns: number;
    budgetGraceUsed: boolean;
    progressState: AgentLoopProgressState;
    fsm: ProgressStateMachine;
    history: ConversationMessage[];
    historyMgr: HistoryManager;
    runContext: Record<string, unknown>;
    budgetGuard: ToolLoopBudgetGuard | null;
    input: AgentRunInput;
    operatorMessageCursor: OperatorMessageCursor;
    consumedOperatorEventIds: Set<string>;
    publishLoopThinking: (text: string) => Promise<void>;
}

export interface PreTurnCheckResult {
    loopDone: boolean;
    cancellationMessage: string | null;
    turnsSinceCrossPodPoll: number;
    budgetGraceUsed: boolean;
    chatFinalResponseOnly: boolean;
    operatorMessageCursor: OperatorMessageCursor;
}

export async function runPreTurnChecks(
    params: PreTurnCheckParams,
): Promise<PreTurnCheckResult> {
    const {
        thisTurnIndex,
        runtimeMode,
        ctx,
        pubCtx,
        publisher,
        signal,
        crossPodPollInterval,
        replay,
        drainSteering,
        takeSteering,
        toolTurnsRef,
        maxTurns,
        progressState,
        fsm,
        history,
        historyMgr,
        runContext,
        budgetGuard,
        input,
        consumedOperatorEventIds,
        publishLoopThinking,
    } = params;

    let turnsSinceCrossPodPoll = params.turnsSinceCrossPodPoll;
    let budgetGraceUsed = params.budgetGraceUsed;
    let chatFinalResponseOnly = false;
    let operatorMessageCursor = params.operatorMessageCursor;
    const isTaskRuntime = runtimeMode === 'task';

    if (runtimeMode !== 'chat') {
        try {
            const task = await prisma.task.findUnique({
                where: { id: ctx.taskId },
                select: { status: true, staleAt: true },
            });
            if (task) {
                if (DEAD_TASK_STATUSES.has(task.status)) {
                    await publisher.publishStatus(pubCtx, 'CANCELLED', `Run halted: task is ${task.status}.`);
                    return {
                        loopDone: true,
                        cancellationMessage: null,
                        turnsSinceCrossPodPoll,
                        budgetGraceUsed,
                        chatFinalResponseOnly,
                        operatorMessageCursor,
                    };
                }
                if (task.staleAt && new Date(task.staleAt) < new Date()) {
                    await publisher.publishStatus(pubCtx, 'CANCELLED', 'Run halted: task has passed its stale deadline.');
                    return {
                        loopDone: true,
                        cancellationMessage: null,
                        turnsSinceCrossPodPoll,
                        budgetGraceUsed,
                        chatFinalResponseOnly,
                        operatorMessageCursor,
                    };
                }
            }
        } catch (err) {
            console.warn(`[ToolCallLoopRunner] Failed to fetch task status on turn ${thisTurnIndex}; continuing:`, err);
        }
    }

    if (signal?.aborted) {
        const message = signal.reason === 'MAX_RUNTIME_EXCEEDED'
            ? 'Run halted: max runtime limit exceeded.'
            : signal.reason === 'TAKEN_OVER'
                ? 'Run stopped: a newer chat took over this task.'
                : 'Run cancelled by request.';
        await publisher.publishStatus(pubCtx, 'CANCELLED', message);
        return {
            loopDone: true,
            cancellationMessage: message,
            turnsSinceCrossPodPoll,
            budgetGraceUsed,
            chatFinalResponseOnly,
            operatorMessageCursor,
        };
    }

    turnsSinceCrossPodPoll += 1;
    if (turnsSinceCrossPodPoll >= crossPodPollInterval) {
        turnsSinceCrossPodPoll = 0;
        const sessionRow = await prisma.agentSession.findFirst({
            where: { sessionKey: ctx.sessionKey, status: 'CANCELLED' },
            select: { id: true },
        }).catch(() => null);
        if (sessionRow) {
            await publisher.publishStatus(pubCtx, 'CANCELLED', 'Run cancelled by remote request.');
            return {
                loopDone: true,
                cancellationMessage: 'Run cancelled by remote request.',
                turnsSinceCrossPodPoll,
                budgetGraceUsed,
                chatFinalResponseOnly,
                operatorMessageCursor,
            };
        }
    }

    if (!replay) {
        const steered = await drainSteering();
        if (steered.length > 0) {
            await takeSteering(steered);
            toolTurnsRef.value = 0;
            budgetGraceUsed = false;
            chatFinalResponseOnly = false;
        }
    }

    if (toolTurnsRef.value >= maxTurns) {
        if (!isTaskRuntime) {
            if (!budgetGraceUsed) {
                budgetGraceUsed = true;
                chatFinalResponseOnly = true;
                history.push({
                    role: 'user',
                    content: [{
                        type: 'text',
                        text:
                            `[BUDGET] You have used ${maxTurns} tool turns. ` +
                            `No more tool calls are available in this response. ` +
                            `Reply to the user now with what happened, what succeeded, what failed, and what remains.`,
                    }],
                });
                await publisher.publishStatus(
                    pubCtx,
                    'RUNNING',
                    `Tool turn budget (${maxTurns}) reached — wrap-up turn granted.`,
                );
            } else {
                const fallback = buildSilenceFallback(progressState);
                await publisher.publishTextDelta(pubCtx, fallback);
                await publisher.publishDone(pubCtx, fallback);
                return {
                    loopDone: true,
                    cancellationMessage: null,
                    turnsSinceCrossPodPoll,
                    budgetGraceUsed,
                    chatFinalResponseOnly,
                    operatorMessageCursor,
                };
            }
        } else if (!budgetGraceUsed) {
            budgetGraceUsed = true;
            fsm.transitionPhase(progressState, 'SUBMISSION');
            history.push(fsm.buildBudgetGraceMessage(maxTurns));
            await publisher.publishStatus(
                pubCtx,
                'RUNNING',
                `Tool turn budget reached (${maxTurns}); granting one final wrap-up turn.`,
            );
        } else {
            await publisher.persistCheckpointState(pubCtx, {
                pendingToolCallId: '__TURN_LIMIT__',
                pendingCapabilityName: '__TURN_LIMIT__',
                pendingCapabilityInput: {},
                conversationHistory: historyMgr.compactCheckpointHistory(history),
                progressState,
                runContext: runContext as any,
            }, 'AUTONOMOUS_CONTINUATION');
            await publisher.publishProgress(pubCtx, {
                kind: 'autonomous_continuation',
                phase: progressState.phase,
                message: `Tool turn budget (${maxTurns}) exhausted after grace turn. Checkpoint saved for autonomous continuation.`,
                progressState,
            });
            await publisher.publishStatus(
                pubCtx,
                'RUNNING',
                `Tool turn budget (${maxTurns}) exhausted; autonomous continuation checkpoint saved.`,
            );
            return {
                loopDone: true,
                cancellationMessage: null,
                turnsSinceCrossPodPoll,
                budgetGraceUsed,
                chatFinalResponseOnly,
                operatorMessageCursor,
            };
        }
    }

    if (budgetGuard) {
        const budget = await budgetGuard.getSnapshot(input, ctx);
        if (isTaskRuntime) {
            await publisher.publishProgress(pubCtx, {
                kind: 'budget_check',
                phase: progressState.phase,
                message: `Budget check: ${budgetSummary(budget)}.`,
                budget,
                progressState,
            });
        }
        if (budget.exceeded) {
            fsm.transitionPhase(progressState, 'BLOCKED');
            progressState.blockers = fsm.appendUnique(
                progressState.blockers,
                budget.reason ?? 'Agent budget exceeded.',
            );
            await publisher.persistCheckpointState(pubCtx, {
                pendingToolCallId: '__BUDGET_EXCEEDED__',
                pendingCapabilityName: '__BUDGET_EXCEEDED__',
                pendingCapabilityInput: {},
                conversationHistory: historyMgr.compactCheckpointHistory(history),
                progressState,
                runContext: runContext as any,
            }, 'BUDGET_EXCEEDED');
            await publisher.publishStatus(
                pubCtx,
                'BLOCKED',
                budget.reason ?? 'Agent budget exceeded before the next provider call.',
                'BUDGET_EXCEEDED',
            );
            return {
                loopDone: true,
                cancellationMessage: null,
                turnsSinceCrossPodPoll,
                budgetGraceUsed,
                chatFinalResponseOnly,
                operatorMessageCursor,
            };
        }
    }

    if (isTaskRuntime) {
        const preTurnOperatorUpdate = await readOperatorMessages(ctx.sessionKey, operatorMessageCursor);
        operatorMessageCursor = preTurnOperatorUpdate.cursor;
        const unseenMessages = preTurnOperatorUpdate.messages.filter(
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
            await publishLoopThinking('Operator update received. Replanning before the next model call.');
        }
    }

    return {
        loopDone: false,
        cancellationMessage: null,
        turnsSinceCrossPodPoll,
        budgetGraceUsed,
        chatFinalResponseOnly,
        operatorMessageCursor,
    };
}
