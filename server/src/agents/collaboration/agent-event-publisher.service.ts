/**
 * AgentEventPublisherService
 *
 * Single point of contact for persisting AgentEvent records and emitting
 * Socket.io events to the UI. The cognition loop and executor call this
 * service; no other layer should directly write AgentEvent rows or emit
 * agent-run Socket.io events.
 *
 * Socket.io event names follow the AGENT_RUN namespace so the Command
 * Center can render a live timeline without reading provider internals.
 */

import prisma from '../../lib/prisma.js';
import { finalizeAgentSessionByKey } from '../control/agent-session-lifecycle.js';
import { emitToUser } from '../../lib/socket.js';
import { resolveParticipantsForSession } from '../../lib/task-participants.js';
import { getOrchestrator } from '../../services/orchestrator-registry.js';
import { ApnsService } from '../../services/apns.service.js';
import { NotificationService } from '../../services/notification.service.js';
import type { AgentLoopProgressState, AgentRunEvent, ConversationMessage, PendingToolApproval } from '../types.js';
import type { AgentCapabilityResult } from '../capabilities/capability.types.js';
import type { AgentBlockedCategory } from '../control/agent-session-lifecycle.js';
import { redactAgentValue } from '../cognition/error-grounding.js';

const AGENT_SESSION_STATUSES = new Set([
    'QUEUED',
    'RUNNING',
    'WAITING_FOR_TOOL',
    'COMPLETED',
    'BLOCKED',
    'FAILED',
    'CANCELLED',
    'STALE',
]);

export interface PublishContext {
    orgId: string;
    taskId: string;
    sessionKey: string;
    agentRole: string;
    turnIndex?: number;
    toolCallIndex?: number;
    attempt?: number;
    durableEventRequired?: boolean;
}

export class AgentEventPublisherService {

    // ── Internal: targeted emission ─────────────────────────────────────────

    private async emitToParticipants(ctx: PublishContext, event: string, payload: object): Promise<void> {
        const uids = await resolveParticipantsForSession(ctx.sessionKey, ctx.taskId, ctx.orgId);
        for (const uid of uids) {
            emitToUser(uid, event, payload);
        }
    }

    // ── Session status ──────────────────────────────────────────────────────

    async publishStatus(
        ctx: PublishContext,
        status: string,
        message?: string,
        blockedCategory?: AgentBlockedCategory,
    ): Promise<void> {
        await this.persistSessionStatus(ctx, status, blockedCategory, message);
        await this.persistEvent(ctx, 'STATUS_CHANGE', { status, message, blockedCategory });
        await this.emitToParticipants(ctx, 'AGENT_RUN', {
            type: 'status',
            taskId: ctx.taskId,
            sessionKey: ctx.sessionKey,
            agentRole: ctx.agentRole,
            status,
            message,
            blockedCategory,
            at: new Date().toISOString(),
        });
    }

    // ── Provider text ───────────────────────────────────────────────────────

    async publishTextDelta(ctx: PublishContext, text: string): Promise<void> {
        await this.persistEvent(ctx, 'TEXT_DELTA', { text });
        await this.emitToParticipants(ctx, 'AGENT_RUN', {
            type: 'text_delta',
            taskId: ctx.taskId,
            sessionKey: ctx.sessionKey,
            text,
            at: new Date().toISOString(),
        });
    }

    async publishThinkingDelta(ctx: PublishContext, text: string): Promise<void> {
        await this.persistEvent(ctx, 'THINKING', { text });
        await this.emitToParticipants(ctx, 'AGENT_RUN', {
            type: 'thinking_delta',
            taskId: ctx.taskId,
            sessionKey: ctx.sessionKey,
            agentRole: ctx.agentRole,
            text,
            at: new Date().toISOString(),
        });
    }

    async publishOperatorMessage(ctx: PublishContext, message: string, userId: string): Promise<void> {
        await this.persistEvent(ctx, 'NOTE', { kind: 'operator_message', message, userId });
        await this.emitToParticipants(ctx, 'AGENT_RUN', {
            type: 'operator_message',
            taskId: ctx.taskId,
            sessionKey: ctx.sessionKey,
            agentRole: ctx.agentRole,
            message,
            userId,
            at: new Date().toISOString(),
        });
    }

    // ── Tool call requested ─────────────────────────────────────────────────

    async publishToolRequested(
        ctx: PublishContext,
        toolCallId: string,
        capabilityName: string,
        input: Record<string, unknown>,
    ): Promise<void> {
        const redactedInput = redactAgentValue(input) as Record<string, unknown>;
        await this.persistEvent(ctx, 'TOOL_REQUESTED', { toolCallId, capabilityName, input: redactedInput });
        await this.emitToParticipants(ctx, 'AGENT_RUN', {
            type: 'tool_requested',
            taskId: ctx.taskId,
            sessionKey: ctx.sessionKey,
            agentRole: ctx.agentRole,
            toolCallId,
            capabilityName,
            input: redactedInput,
            at: new Date().toISOString(),
        });
    }

    // ── Tool call completed ─────────────────────────────────────────────────

    async publishToolCompleted(
        ctx: PublishContext,
        toolCallId: string,
        capabilityName: string,
        result: AgentCapabilityResult,
    ): Promise<void> {
        // Every completed tool call is a proof-of-liveness signal. Prefer the
        // orchestrator helper because it updates both in-memory and DB heartbeat
        // state; fall back to DB-only when the registry is not initialized.
        const orchestrator = getOrchestrator();
        if (orchestrator) {
            orchestrator.touchByKey(ctx.sessionKey);
        } else {
            prisma.agentSession.updateMany({
                where: { sessionKey: ctx.sessionKey },
                data: { lastHeartbeatAt: new Date() },
            }).catch(() => { /* best-effort */ });
        }

        await this.persistEvent(ctx, 'TOOL_COMPLETED', {
            toolCallId,
            capabilityName,
            ok: result.ok,
            stateChanged: result.stateChanged,
            safeMessage: result.safeMessage,
            output: result.output,
            error: result.error,
            diagnostic: result.diagnostic,
            capabilityUnavailable: result.capabilityUnavailable,
            metadata: result.metadata,
        });
        await this.emitToParticipants(ctx, 'AGENT_RUN', {
            type: 'tool_completed',
            taskId: ctx.taskId,
            sessionKey: ctx.sessionKey,
            agentRole: ctx.agentRole,
            toolCallId,
            capabilityName,
            ok: result.ok,
            stateChanged: result.stateChanged,
            safeMessage: result.safeMessage,
            error: result.error,
            diagnostic: result.diagnostic
                ? {
                    code: result.diagnostic.code,
                    category: result.diagnostic.category,
                    stage: result.diagnostic.stage,
                    rootCause: result.diagnostic.rootCause,
                    retryable: result.diagnostic.retryable,
                    externalStateUnknown: result.diagnostic.externalStateUnknown,
                    fingerprint: result.diagnostic.fingerprint,
                    diagnosticRef: result.diagnostic.diagnosticRef,
                }
                : undefined,
            at: new Date().toISOString(),
        });
    }

    // ── Governance allowed ──────────────────────────────────────────────────

    async publishGovernanceAllowed(
        ctx: PublishContext,
        toolCallId: string,
        capabilityName: string,
    ): Promise<void> {
        await this.persistEvent(ctx, 'GOVERNANCE_ALLOWED', { toolCallId, capabilityName });
        await this.emitToParticipants(ctx, 'AGENT_RUN', {
            type: 'governance_allowed',
            taskId: ctx.taskId,
            sessionKey: ctx.sessionKey,
            agentRole: ctx.agentRole,
            toolCallId,
            capabilityName,
            at: new Date().toISOString(),
        });
    }

    // ── Tool call blocked ───────────────────────────────────────────────────

    async publishToolBlocked(
        ctx: PublishContext,
        toolCallId: string,
        capabilityName: string,
        reason: string,
    ): Promise<void> {
        await this.persistEvent(ctx, 'TOOL_BLOCKED', { toolCallId, capabilityName, reason });
        await this.emitToParticipants(ctx, 'AGENT_RUN', {
            type: 'tool_blocked',
            taskId: ctx.taskId,
            sessionKey: ctx.sessionKey,
            agentRole: ctx.agentRole,
            toolCallId,
            capabilityName,
            reason,
            at: new Date().toISOString(),
        });
    }

    // ── Human checkpoint required ───────────────────────────────────────────

    async publishHumanCheckpointRequired(
        ctx: PublishContext,
        toolCallId: string,
        capabilityName: string,
    ): Promise<void> {
        await this.persistEvent(ctx, 'HUMAN_CHECKPOINT_REQUIRED', { toolCallId, capabilityName });
        await this.notifyCheckpointApprovers(ctx, capabilityName, toolCallId);
    }

    /**
     * Notify human approvers that a checkpoint is waiting.
     *
     * The interactive supervised console renders the checkpoint inline in the
     * chat stream, so SseAgentEventPublisher overrides this to a no-op — that
     * preserves the original "keep process checkpoints in active chat" decision.
     *
     * Background (autonomous) runs use the base publisher and have no live
     * console, so here we push to the task's participants' devices, letting an
     * approver act from the LENS mobile Audit Queue. No-op unless APNs is
     * configured, so non-push deployments are unaffected.
     */
    protected async notifyCheckpointApprovers(ctx: PublishContext, capabilityName: string, checkpointId: string): Promise<void> {
        if (!ApnsService.isConfigured) return;
        try {
            const session = await prisma.agentSession.findUnique({
                where: { sessionKey: ctx.sessionKey },
                select: { id: true },
            });
            if (!session) return;
            const userIds = await resolveParticipantsForSession(ctx.sessionKey, ctx.taskId, ctx.orgId);
            const tokens = (await Promise.all(
                userIds.map(uid => NotificationService.getUserDeviceTokens(uid)),
            )).flat();
            await ApnsService.sendToTokens(tokens, {
                title: 'Checkpoint awaiting approval',
                body: `A Persona needs approval to ${capabilityName}.`,
                category: 'CHECKPOINT',
                data: { sessionId: session.id, checkpointId, taskId: ctx.taskId },
            });
        } catch (e) {
            console.warn('[Push] checkpoint push failed:', e);
        }
    }

    // ── Chat approvals ──────────────────────────────────────────────────────

    /** A Supervised chat waits for the person in the chat; no push notification. */
    async publishApprovalRequired(
        ctx: PublishContext,
        approval: Pick<PendingToolApproval, 'toolCallId' | 'capabilityName' | 'input' | 'message'>,
    ): Promise<void> {
        await this.persistEvent(ctx, 'HUMAN_CHECKPOINT_REQUIRED', {
            toolCallId: approval.toolCallId,
            capabilityName: approval.capabilityName,
            input: redactAgentValue(approval.input) as Record<string, unknown>,
            channel: 'chat',
        });
        await this.emitToParticipants(ctx, 'AGENT_RUN', {
            type: 'approval_required',
            taskId: ctx.taskId,
            sessionKey: ctx.sessionKey,
            agentRole: ctx.agentRole,
            toolCallId: approval.toolCallId,
            capabilityName: approval.capabilityName,
            at: new Date().toISOString(),
        });
    }

    async publishApprovalDecision(
        ctx: PublishContext,
        decision: {
            toolCallId: string;
            capabilityName: string;
            outcome: 'approved' | 'declined' | 'superseded';
            scope: 'once' | 'run';
            userId: string;
        },
    ): Promise<void> {
        await this.persistEvent(ctx, 'NOTE', { kind: 'approval_decision', ...decision });
        await this.emitToParticipants(ctx, 'AGENT_RUN', {
            type: 'approval_decision',
            taskId: ctx.taskId,
            sessionKey: ctx.sessionKey,
            agentRole: ctx.agentRole,
            ...decision,
            at: new Date().toISOString(),
        });
    }

    async publishSteeringReceived(ctx: PublishContext, messages: string[]): Promise<void> {
        await this.emitToParticipants(ctx, 'AGENT_RUN', {
            type: 'steering_received',
            taskId: ctx.taskId,
            sessionKey: ctx.sessionKey,
            agentRole: ctx.agentRole,
            count: messages.length,
            at: new Date().toISOString(),
        });
    }

    // ── Context compaction ───────────────────────────────────────────────────

    async publishCompaction(
        ctx: PublishContext,
        payload: { strategy: string; turnsBefore: number; turnsAfter: number; tokensBefore: number; tokensAfter: number },
    ): Promise<void> {
        await this.persistEvent(ctx, 'COMPACTION', payload);
        await this.emitToParticipants(ctx, 'AGENT_RUN', {
            type: 'compaction',
            taskId: ctx.taskId,
            sessionKey: ctx.sessionKey,
            agentRole: ctx.agentRole,
            ...payload,
            at: new Date().toISOString(),
        });
    }

    async publishContextTruncated(
        ctx: PublishContext,
        payload: { toolName: string; originalChars: number; keptChars: number; reason: string },
    ): Promise<void> {
        await this.persistEvent(ctx, 'CONTEXT_TRUNCATED', payload);
        await this.emitToParticipants(ctx, 'AGENT_RUN', {
            type: 'context_truncated',
            taskId: ctx.taskId,
            sessionKey: ctx.sessionKey,
            agentRole: ctx.agentRole,
            ...payload,
            at: new Date().toISOString(),
        });
    }

    // ── Runtime progress ─────────────────────────────────────────────────────

    async publishProgress(
        ctx: PublishContext,
        payload: Record<string, unknown>,
    ): Promise<void> {
        await this.persistEvent(ctx, 'PROGRESS', payload);
        await this.emitToParticipants(ctx, 'AGENT_RUN', {
            type: 'progress',
            taskId: ctx.taskId,
            sessionKey: ctx.sessionKey,
            agentRole: ctx.agentRole,
            ...payload,
            at: new Date().toISOString(),
        });
    }

    // ── Final completion ────────────────────────────────────────────────────

    async publishDone(
        ctx: PublishContext,
        summary?: string,
    ): Promise<void> {
        await this.persistEvent(ctx, 'DONE', { summary });
        await this.emitToParticipants(ctx, 'AGENT_RUN', {
            type: 'done',
            taskId: ctx.taskId,
            sessionKey: ctx.sessionKey,
            agentRole: ctx.agentRole,
            summary,
            at: new Date().toISOString(),
        });
    }

    // ── Error ───────────────────────────────────────────────────────────────

    async publishError(
        ctx: PublishContext,
        message: string,
        code?: string,
    ): Promise<void> {
        await this.persistEvent(ctx, 'ERROR', { message, code });
        await this.emitToParticipants(ctx, 'AGENT_RUN', {
            type: 'error',
            taskId: ctx.taskId,
            sessionKey: ctx.sessionKey,
            agentRole: ctx.agentRole,
            message,
            code,
            at: new Date().toISOString(),
        });
    }

    // ── Convenience: forward AgentRunEvent from provider ───────────────────

    async forwardProviderEvent(ctx: PublishContext, event: AgentRunEvent): Promise<void> {
        switch (event.type) {
            case 'status':
                await this.publishStatus(ctx, event.status, event.message);
                break;
            case 'text_delta':
                await this.publishTextDelta(ctx, event.text);
                break;
            case 'thinking_delta':
                await this.publishThinkingDelta(ctx, event.text);
                break;
            case 'done':
                await this.publishDone(ctx, event.response?.text ?? undefined);
                break;
            case 'error':
                await this.publishError(ctx, event.error.message, event.error.code);
                break;
            default:
                // tool_call and tool_result are handled by the cognition loop directly
                break;
        }
    }

    // ── Checkpoint state ────────────────────────────────────────────────────

    /**
     * Serialise everything the resume flow needs into AgentSession.summary.
     * Called by the tool-call loop when it halts for a human checkpoint or
     * step delegation.
     *
     * @param checkpointType - 'HUMAN_CHECKPOINT' (default): resumed by human approval.
     *                         'STEPS_DELEGATED': resumed automatically by steps:aggregated.
     *                         'AUTONOMOUS_CONTINUATION': resumed automatically by the agent loop/watchdog.
     *                         'REOPEN_CONTINUATION': resumed after an admin reopen request.
     *                         'BUDGET_EXCEEDED': halted before the next provider call.
     */
    async persistCheckpointState(
        ctx: PublishContext,
        state: {
            pendingToolCallId: string;
            pendingCapabilityName: string;
            pendingCapabilityInput: Record<string, unknown>;
            conversationHistory: ConversationMessage[];
            runContext: {
                orgId: string;
                taskId: string;
                agentRole: string;
                agentUserId: string;
                sessionKey: string;
                prompt: string;
                systemPrompt?: string | null;
                providerKey?: string | null;
                requestedModel?: string | null;
                heartbeatRunId?: string | null;
            };
            progressState?: AgentLoopProgressState;
        },
        checkpointType: 'HUMAN_CHECKPOINT' | 'STEPS_DELEGATED' | 'AUTONOMOUS_CONTINUATION' | 'REOPEN_CONTINUATION' | 'BUDGET_EXCEEDED' | 'SKILL_POOL_RESTRICTION' = 'HUMAN_CHECKPOINT',
    ): Promise<void> {
        const blockedCategory = checkpointType === 'STEPS_DELEGATED'
            ? 'CHILD_RUNS'
            : checkpointType === 'AUTONOMOUS_CONTINUATION'
                ? 'AUTONOMOUS_CONTINUATION'
            : checkpointType === 'REOPEN_CONTINUATION'
                ? 'AUTONOMOUS_CONTINUATION'
                : checkpointType === 'BUDGET_EXCEEDED'
                    ? 'BUDGET_EXCEEDED'
                    : checkpointType === 'SKILL_POOL_RESTRICTION'
                        ? 'SKILL_POOL_RESTRICTION'
                        : 'HUMAN_CHECKPOINT';
        const blockedReason = checkpointType === 'STEPS_DELEGATED'
            ? 'Waiting for delegated child runs to complete.'
            : checkpointType === 'AUTONOMOUS_CONTINUATION'
                ? 'Turn budget exhausted — session will continue automatically.'
                : checkpointType === 'REOPEN_CONTINUATION'
                    ? 'Session resumed after admin reopen.'
                    : checkpointType === 'BUDGET_EXCEEDED'
                        ? 'Agent budget exceeded — no further provider calls will be made.'
                        : checkpointType === 'SKILL_POOL_RESTRICTION'
                            ? 'Skill pool restriction — add the skill to the persona and resume.'
                            : 'Waiting for human checkpoint approval.';
        const result = await prisma.agentSession.updateMany({
            where: { sessionKey: ctx.sessionKey },
            data: {
                blockedCategory: blockedCategory,
                blockedReason,
                summary: {
                    checkpointType,
                    ...state,
                    blockedAt: new Date().toISOString(),
                } as any,
            },
        });
        if (result.count === 0) {
            throw new Error(`Checkpoint persistence failed: no agent session found for ${ctx.sessionKey}.`);
        }
    }

    // ── Internal ────────────────────────────────────────────────────────────

    private async persistEvent(
        ctx: PublishContext,
        eventType: string,
        payload: Record<string, unknown>,
    ): Promise<void> {
        const session = await prisma.agentSession.findFirst({
            where: { sessionKey: ctx.sessionKey },
            select: { id: true },
        });
        if (!session) {
            if (ctx.durableEventRequired) {
                throw new Error(`Cannot persist ${eventType}: agent session ${ctx.sessionKey} was not found.`);
            }
            return;
        }
        await prisma.agentEvent.create({
            data: {
                agentSessionId: session.id,
                eventType: eventType as any,
                payload: redactAgentValue({
                    ...payload,
                    turnIndex: ctx.turnIndex ?? null,
                    toolCallIndex: ctx.toolCallIndex ?? null,
                    attempt: ctx.attempt ?? null,
                }) as any,
            },
        });
    }

    private async persistSessionStatus(
        ctx: PublishContext,
        status: string,
        blockedCategory?: AgentBlockedCategory,
        blockedReason?: string,
    ): Promise<void> {
        if (!AGENT_SESSION_STATUSES.has(status)) {
            return;
        }

        try {
            if (status === 'FAILED' || status === 'CANCELLED' || status === 'STALE') {
                await finalizeAgentSessionByKey(
                    ctx.sessionKey,
                    status,
                    blockedReason || `${status}: agent runtime terminated.`,
                );
                return;
            }
            await prisma.agentSession.updateMany({
                where: { sessionKey: ctx.sessionKey },
                data: {
                    status: status as any,
                    ...(status === 'BLOCKED'
                        ? {
                            blockedCategory: (blockedCategory || 'POLICY_VIOLATION') as any,
                            blockedReason: blockedReason || null,
                        }
                        : {
                            blockedCategory: null,
                            blockedReason: null,
                        }),
                    // Every status transition counts as a liveness signal so the
                    // watchdog's heartbeat gap check doesn't fire on active sessions.
                    lastHeartbeatAt: new Date(),
                } as any,
            });
        } catch (error) {
            console.error('[AgentEventPublisher] Session status persistence failed', {
                sessionKey: ctx.sessionKey,
                status,
                error: error instanceof Error ? error.message : String(error),
            });
        }
    }
}
