import type { Response } from 'express';
import { AgentEventPublisherService, type PublishContext } from '../../agents/collaboration/agent-event-publisher.service.js';
import type { AgentBlockedCategory } from '../../agents/control/agent-session-lifecycle.js';
import type { AgentCapabilityResult } from '../../agents/capabilities/capability.types.js';
import type { PendingToolApproval } from '../../agents/types.js';
import { consoleMessageText } from '../../agents/cognition/chat-steering.js';
import { approvalCard } from './workflow-chat-provider.service.js';

export function openEventStream(res: Response): void {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();
}

export class SseAgentEventPublisher extends AgentEventPublisherService {
    constructor(private readonly res: Response) {
        super();
    }

    private send(payload: object): void {
        this.res.write(`data: ${JSON.stringify(payload)}\n\n`);
        const flushable = this.res as Response & { flush?: () => void };
        flushable.flush?.();
    }

    async publishStatus(
        ctx: PublishContext,
        status: string,
        message?: string,
        blockedCategory?: AgentBlockedCategory,
    ): Promise<void> {
        await super.publishStatus(ctx, status, message, blockedCategory);
        this.send({ type: 'status', status, message });
    }

    async publishTextDelta(ctx: PublishContext, text: string): Promise<void> {
        await super.publishTextDelta(ctx, text);
        this.send({ type: 'text_delta', text });
    }

    async publishThinkingDelta(ctx: PublishContext, text: string): Promise<void> {
        await super.publishThinkingDelta(ctx, text);
        this.send({ type: 'thinking_delta', text });
    }

    async publishToolRequested(
        ctx: PublishContext,
        toolCallId: string,
        capabilityName: string,
        input: Record<string, unknown>,
    ): Promise<void> {
        await super.publishToolRequested(ctx, toolCallId, capabilityName, input);
        this.send({ type: 'tool_start', toolId: toolCallId, toolName: capabilityName, input });
    }

    async publishToolCompleted(
        ctx: PublishContext,
        toolCallId: string,
        capabilityName: string,
        result: AgentCapabilityResult,
    ): Promise<void> {
        await super.publishToolCompleted(ctx, toolCallId, capabilityName, result);
        this.send({
            type: 'tool_result',
            toolId: toolCallId,
            toolName: capabilityName,
            result: {
                content: result.ok
                    ? JSON.stringify(result.output ?? { ok: true })
                    : result.safeMessage ?? result.error?.message ?? 'Capability execution failed.',
                isError: !result.ok,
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
            },
        });
    }

    async publishApprovalRequired(
        ctx: PublishContext,
        approval: Pick<PendingToolApproval, 'toolCallId' | 'capabilityName' | 'input' | 'message'>,
    ): Promise<void> {
        await super.publishApprovalRequired(ctx, approval);
        this.send({ type: 'approval_required', ...approvalCard(approval) });
    }

    async publishSteeringReceived(ctx: PublishContext, messages: string[]): Promise<void> {
        await super.publishSteeringReceived(ctx, messages);
        this.send({
            type: 'steer_received',
            messages: messages.filter((message) => consoleMessageText(message) === null),
            consoleMessages: messages.flatMap((message) => consoleMessageText(message) ?? []),
        });
    }

    publishSteerReturned(messages: string[]): void {
        this.send({ type: 'steer_returned', messages });
    }

    async publishContextTruncated(
        ctx: PublishContext,
        payload: { toolName: string; originalChars: number; keptChars: number; reason: string },
    ): Promise<void> {
        await super.publishContextTruncated(ctx, payload);
        this.send({ type: 'context_truncated', ...payload });
    }

    async publishDone(ctx: PublishContext, summary?: string): Promise<void> {
        await super.publishDone(ctx, summary);
        this.send({ type: 'done', summary });
    }

    async publishError(ctx: PublishContext, message: string, code?: string): Promise<void> {
        await super.publishError(ctx, message, code);
        this.send({ type: 'error', message, code });
    }
}
