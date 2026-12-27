import type {
    AgentRunInput,
    ConversationMessage,
    ConversationContentPart,
    NormalizedToolCall,
    PendingToolApproval,
    AgentLoopProgressState,
} from '../../types.js';
import type { CapabilityExecutionContext } from '../../collaboration/lens-capability-executor.service.js';
import type { AgentEventPublisherService, PublishContext } from '../../collaboration/agent-event-publisher.service.js';
import { sanitizeConversationHistory } from '../../context/conversation-history.js';
import { ProgressStateMachine } from '../progress-state-machine.js';
import { HistoryManager } from '../history-manager.js';
import type { OperatorMessageCursor } from '../chat-steering.js';
import type {
    ToolCallLoopRunContext,
    ToolLoopGovernance,
    ToolCallLoopRunOutcome,
    TurnStore,
    AgentRuntimeCheckpointData,
} from './loop-types.js';
import {
    isDeadProcess,
    grantRunApproval,
    declinedApprovalResult,
    operatorEventIdsInHistory,
} from './tool-routing.js';

export function buildLoopRunContexts(
    input: AgentRunInput,
    ctx: ToolCallLoopRunContext,
    runtimeMode: 'task' | 'chat',
): {
    pubCtx: PublishContext;
    execCtx: CapabilityExecutionContext;
    runContext: Record<string, unknown>;
} {
    const pubCtx: PublishContext = {
        orgId: ctx.orgId,
        taskId: ctx.taskId,
        sessionKey: ctx.sessionKey,
        agentRole: ctx.agentRole,
        durableEventRequired: runtimeMode === 'task',
    };
    const execCtx: CapabilityExecutionContext = {
        agentUserId: ctx.agentUserId,
        agentEmail: ctx.agentEmail,
        agentDid: ctx.agentDid,
        sessionKey: ctx.sessionKey,
        anchoringFailureMode: ctx.anchoringFailureMode,
        sandboxed: ctx.sandboxed,
    };
    const runContext = {
        orgId: ctx.orgId,
        taskId: ctx.taskId,
        agentRole: ctx.agentRole,
        agentUserId: ctx.agentUserId,
        sessionKey: ctx.sessionKey,
        prompt: input.prompt,
        systemPrompt: input.systemPrompt ?? null,
        providerKey: input.providerConfig.providerKey ?? null,
        requestedModel: input.providerConfig.model ?? null,
        heartbeatRunId: ctx.heartbeatRunId ?? null,
    };
    return { pubCtx, execCtx, runContext };
}

export async function persistTurnSafely(
    turnStore: TurnStore | null,
    sessionKey: string,
    turnIndex: number,
    assistantText: string | null,
    toolCalls: NormalizedToolCall[] | null,
    toolResults: ConversationContentPart[] | null,
    inputTokens: number,
    outputTokens: number,
    checkpoint?: AgentRuntimeCheckpointData,
): Promise<void> {
    if (!turnStore) return;
    await turnStore.persist({
        sessionKey,
        turnIndex,
        assistantText,
        toolCalls,
        toolResults,
        inputTokens,
        outputTokens,
    }, checkpoint);
}

export interface PreflightResult {
    earlyOutcome: ToolCallLoopRunOutcome | null;
    history: ConversationMessage[];
    progressState: AgentLoopProgressState;
    approvedReplay: PendingToolApproval | null;
    waitingApproval: PendingToolApproval | null;
    operatorMessageCursor: OperatorMessageCursor;
    consumedOperatorEventIds: Set<string>;
}

export async function runSessionPreflight(
    input: AgentRunInput,
    ctx: ToolCallLoopRunContext,
    pubCtx: PublishContext,
    runtimeMode: 'task' | 'chat',
    publisher: AgentEventPublisherService,
    fsm: ProgressStateMachine,
    historyMgr: HistoryManager,
    governance?: ToolLoopGovernance,
): Promise<PreflightResult> {
    const isChatRuntime = runtimeMode === 'chat';
    const isTaskRuntime = runtimeMode === 'task';

    if (ctx.taskId && !isChatRuntime) {
        const dp = await isDeadProcess(ctx.taskId);
        if (dp.dead) {
            const earlyCtx: PublishContext = {
                orgId: ctx.orgId,
                taskId: ctx.taskId,
                sessionKey: ctx.sessionKey,
                agentRole: ctx.agentRole,
            };
            await publisher.publishStatus(
                earlyCtx,
                'DONE',
                `Skipped — ${dp.reason}. No execution performed.`,
            );
            return {
                earlyOutcome: {
                    status: 'COMPLETED',
                    progressPhase: 'DONE',
                    errorMessage: null,
                },
                history: [],
                progressState: fsm.normalizeProgressState(undefined),
                approvedReplay: null,
                waitingApproval: null,
                operatorMessageCursor: { timestamp: new Date(0), id: '' },
                consumedOperatorEventIds: new Set(),
            };
        }
    }

    const history: ConversationMessage[] = sanitizeConversationHistory(
        input.messages
            ? [...input.messages]
            : [{ role: 'user', content: [{ type: 'text', text: input.prompt }] }],
    );
    historyMgr.repairDanglingToolUse(history);

    const progressState = fsm.normalizeProgressState(input.metadata?.progressState);
    if (input.messages?.length) {
        progressState.continuationCount += 1;
    }
    progressState.updatedAt = new Date().toISOString();

    const waitingApproval = isChatRuntime ? progressState.pendingApproval ?? null : null;
    progressState.pendingApproval = null;
    const approvalAnswer = waitingApproval && input.approval?.toolCallId === waitingApproval.toolCallId
        ? input.approval
        : null;
    let approvedReplay: PendingToolApproval | null = null;
    if (waitingApproval && approvalAnswer?.decision === 'approve') {
        approvedReplay = waitingApproval;
        if (approvalAnswer.scope === 'run') {
            grantRunApproval(progressState, ctx.sessionKey, waitingApproval.capabilityName);
        }
    } else if (waitingApproval) {
        const pausedTurn: ConversationMessage[] = [
            { role: 'assistant', content: waitingApproval.assistantContent },
            {
                role: 'user',
                content: [...waitingApproval.completedResults, declinedApprovalResult(waitingApproval, !approvalAnswer)],
            },
        ];
        const lastMessage = history.at(-1);
        const endsWithNewMessage = !approvalAnswer
            && lastMessage?.role === 'user'
            && lastMessage.content.every((part) => part.type === 'text');
        if (endsWithNewMessage) {
            history.splice(history.length - 1, 0, ...pausedTurn);
        } else {
            history.push(...pausedTurn);
        }
    }

    const hasDurableTaskContext = Boolean(
        progressState.workflowObjective
        || progressState.activeWorkflowStep
        || progressState.remainingWorkflowSteps?.length,
    );
    const shouldInjectRuntimeState = isTaskRuntime || hasDurableTaskContext;
    if (shouldInjectRuntimeState) {
        const runtimeStateMessage = fsm.buildRuntimeStateMessage(
            progressState,
            Boolean(input.messages?.length),
        );
        if (isChatRuntime && !approvalAnswer && history.at(-1)?.role === 'user') {
            history.splice(history.length - 1, 0, runtimeStateMessage);
        } else {
            history.push(runtimeStateMessage);
        }
    }

    const operatorMessageCursor: OperatorMessageCursor = { timestamp: new Date(0), id: '' };
    const consumedOperatorEventIds = operatorEventIdsInHistory(history);

    await publisher.publishStatus(pubCtx, 'RUNNING', 'Agent loop started.');
    if (waitingApproval) {
        if (!approvedReplay) {
            await publisher.publishToolBlocked(
                pubCtx,
                waitingApproval.toolCallId,
                waitingApproval.capabilityName,
                approvalAnswer ? 'Declined by the user.' : 'The user sent a new message instead of approving.',
            );
        }
        await publisher.publishApprovalDecision(pubCtx, {
            toolCallId: waitingApproval.toolCallId,
            capabilityName: waitingApproval.capabilityName,
            outcome: approvedReplay ? 'approved' : approvalAnswer ? 'declined' : 'superseded',
            scope: approvalAnswer?.scope ?? 'once',
            userId: ctx.agentUserId,
        });
    }
    if (!isChatRuntime) {
        await publisher.publishThinkingDelta(pubCtx, 'Reviewing context and choosing the next step.');
    }
    if (isTaskRuntime) {
        await publisher.publishProgress(pubCtx, {
            kind: 'runtime_state',
            phase: progressState.phase,
            message: 'Agent loop started.',
            progressState,
        });
    }

    if (governance?.checkOnce && ctx.sessionKey) {
        const preCheck = await governance.checkOnce(ctx.sessionKey, ctx.taskId, ctx.orgId, ctx.agentRole);
        if (!preCheck.allowed) {
            await publisher.publishError(pubCtx, preCheck.reason ?? 'Governance pre-run check failed.', 'GOVERNANCE_ERROR');
            await publisher.publishStatus(pubCtx, 'BLOCKED', preCheck.reason ?? 'Governance pre-run check failed.');
            return {
                earlyOutcome: {
                    status: 'BLOCKED',
                    progressPhase: progressState.phase,
                    errorMessage: preCheck.reason ?? 'Governance pre-run check failed.',
                },
                history,
                progressState,
                approvedReplay,
                waitingApproval,
                operatorMessageCursor,
                consumedOperatorEventIds,
            };
        }
    }

    return {
        earlyOutcome: null,
        history,
        progressState,
        approvedReplay,
        waitingApproval,
        operatorMessageCursor,
        consumedOperatorEventIds,
    };
}
