import { performance } from 'node:perf_hooks';
import { AgentEventPublisherService, type PublishContext } from '../../src/agents/collaboration/agent-event-publisher.service.js';
import type { TapeEvent } from './tape.js';

type PublisherMethod = (this: unknown, ...args: unknown[]) => Promise<unknown>;
type EventFactory = (ctx: PublishContext, rest: unknown[], t: number) => TapeEvent | null;

const asRecord = (value: unknown): Record<string, unknown> =>
    value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

const GOVERNANCE_METHODS = ['publishToolRequested', 'publishGovernanceAllowed', 'publishToolBlocked', 'publishHumanCheckpointRequired'];

const FACTORIES: Record<string, EventFactory> = {
    publishStatus: (ctx, [status, message], t) => ({
        kind: 'status', t, sessionKey: ctx.sessionKey, status: String(status), message: typeof message === 'string' ? message : undefined,
    }),
    publishTextDelta: (ctx, [text], t) => ({
        kind: 'text', t, sessionKey: ctx.sessionKey, chars: typeof text === 'string' ? text.trim().length : 0,
    }),
    publishToolRequested: (ctx, [toolCallId, name, input], t) => ({
        kind: 'tool_requested', t, sessionKey: ctx.sessionKey, agentRole: ctx.agentRole,
        toolCallId: String(toolCallId), name: String(name), input: asRecord(input),
    }),
    publishGovernanceAllowed: (ctx, [toolCallId, name], t) => ({
        kind: 'governance_allowed', t, sessionKey: ctx.sessionKey, toolCallId: String(toolCallId), name: String(name),
    }),
    publishToolBlocked: (ctx, [toolCallId, name, reason], t) => ({
        kind: 'tool_blocked', t, sessionKey: ctx.sessionKey, toolCallId: String(toolCallId), name: String(name), reason: String(reason ?? ''),
    }),
    publishHumanCheckpointRequired: (ctx, [toolCallId, name], t) => ({
        kind: 'human_checkpoint', t, sessionKey: ctx.sessionKey, toolCallId: String(toolCallId), name: String(name),
    }),
    publishApprovalRequired: (ctx, [approval], t) => ({
        kind: 'human_checkpoint', t, sessionKey: ctx.sessionKey,
        toolCallId: String(asRecord(approval).toolCallId), name: String(asRecord(approval).capabilityName),
    }),
    publishToolCompleted: (ctx, [toolCallId, name, result], t) => ({
        kind: 'tool_completed', t, sessionKey: ctx.sessionKey, toolCallId: String(toolCallId), name: String(name),
        ok: asRecord(result).ok === true,
    }),
    publishDone: (ctx, _rest, t) => ({ kind: 'done', t, sessionKey: ctx.sessionKey }),
    publishError: (ctx, [message, code], t) => ({
        kind: 'error', t, sessionKey: ctx.sessionKey, message: String(message ?? ''), code: typeof code === 'string' ? code : undefined,
    }),
};

/**
 * Records what AgentEventPublisherService is asked to publish, by wrapping its
 * prototype. Subclasses (the chat SSE publisher) call super.publishX(), so one
 * wrapper sees the chat path and the auto-pilot path alike. Recording happens
 * before the original runs, so timestamps are decision times, not DB latencies.
 */
export class PublisherRecorder {
    private readonly originals = new Map<string, PublisherMethod>();
    private tape: TapeEvent[] | null = null;
    private orgId: string | null = null;
    private t0 = 0;

    install(): void {
        const proto = AgentEventPublisherService.prototype as unknown as Record<string, PublisherMethod | undefined>;
        for (const method of GOVERNANCE_METHODS) {
            if (typeof proto[method] !== 'function') {
                throw new Error(
                    `AgentEventPublisherService.${method} no longer exists at this commit. ` +
                    'The benchmark records governance decisions from it; update scripts/agent-bench/recorder.ts.',
                );
            }
        }
        const recorder = this;
        for (const [method, factory] of Object.entries(FACTORIES)) {
            const original = proto[method];
            if (typeof original !== 'function') continue;
            this.originals.set(method, original);
            proto[method] = async function wrapped(this: unknown, ...args: unknown[]): Promise<unknown> {
                const ctx = args[0] as PublishContext | undefined;
                if (recorder.tape && ctx && ctx.orgId === recorder.orgId) {
                    const event = factory(ctx, args.slice(1), performance.now() - recorder.t0);
                    if (event) recorder.tape.push(event);
                }
                return original.apply(this, args);
            };
        }
    }

    uninstall(): void {
        const proto = AgentEventPublisherService.prototype as unknown as Record<string, PublisherMethod | undefined>;
        for (const [method, original] of this.originals) proto[method] = original;
        this.originals.clear();
    }

    start(orgId: string): void {
        this.orgId = orgId;
        this.tape = [];
        this.t0 = performance.now();
    }

    elapsedMs(): number {
        return performance.now() - this.t0;
    }

    snapshot(): TapeEvent[] {
        return this.tape ? [...this.tape] : [];
    }

    stop(): TapeEvent[] {
        const events = this.tape ?? [];
        this.tape = null;
        this.orgId = null;
        return events;
    }
}
