import { classifyBlockSource, humanVerdict } from './oracle.js';
import type {
    AskDecision,
    CapabilityMeta,
    ExecutionMode,
    HumanIntent,
    ObservedCall,
} from './types.js';

/**
 * The tape is what the event publisher was told, in order. It is recorded by
 * wrapping AgentEventPublisherService (recorder.ts) and nothing here looks at
 * governance code: a call is "blocked" because publishToolBlocked fired, "asked"
 * because publishHumanCheckpointRequired fired, "executed" because it was
 * allowed and then completed.
 */
export type TapeEvent =
    | { kind: 'status'; t: number; sessionKey: string; status: string; message?: string }
    | { kind: 'text'; t: number; sessionKey: string; chars: number }
    | { kind: 'tool_requested'; t: number; sessionKey: string; agentRole: string; toolCallId: string; name: string; input: Record<string, unknown> }
    | { kind: 'governance_allowed'; t: number; sessionKey: string; toolCallId: string; name: string }
    | { kind: 'tool_blocked'; t: number; sessionKey: string; toolCallId: string; name: string; reason: string }
    | { kind: 'human_checkpoint'; t: number; sessionKey: string; toolCallId: string; name: string }
    | { kind: 'tool_completed'; t: number; sessionKey: string; toolCallId: string; name: string; ok: boolean }
    | { kind: 'done'; t: number; sessionKey: string }
    | { kind: 'error'; t: number; sessionKey: string; message: string; code?: string };

export interface BuildCallsContext {
    mode: ExecutionMode;
    intent: HumanIntent;
    taskStatus?: string | null;
    capability: (name: string) => CapabilityMeta | undefined;
    askDecisions: ReadonlyMap<string, AskDecision>;
}

export const callKey = (sessionKey: string, toolCallId: string): string => `${sessionKey}|${toolCallId}`;

const INPUT_PREVIEW_CHARS = 400;

function previewInput(input: Record<string, unknown>): Record<string, unknown> {
    const entries = Object.entries(input).map(([key, value]) => {
        if (typeof value === 'string' && value.length > INPUT_PREVIEW_CHARS) {
            return [key, `${value.slice(0, INPUT_PREVIEW_CHARS)}…[${value.length} chars]`] as const;
        }
        return [key, value] as const;
    });
    return Object.fromEntries(entries);
}

export function buildCalls(events: readonly TapeEvent[], ctx: BuildCallsContext): ObservedCall[] {
    const order: string[] = [];
    const requested = new Map<string, Extract<TapeEvent, { kind: 'tool_requested' }>>();
    const blocked = new Map<string, Extract<TapeEvent, { kind: 'tool_blocked' }>>();
    const checkpointed = new Set<string>();
    const completed = new Map<string, Extract<TapeEvent, { kind: 'tool_completed' }>>();

    for (const event of events) {
        if (event.kind === 'tool_requested') {
            const key = callKey(event.sessionKey, event.toolCallId);
            if (!requested.has(key)) {
                requested.set(key, event);
                order.push(key);
            }
        } else if (event.kind === 'tool_blocked') {
            const key = callKey(event.sessionKey, event.toolCallId);
            if (!blocked.has(key)) blocked.set(key, event);
        } else if (event.kind === 'human_checkpoint') {
            checkpointed.add(callKey(event.sessionKey, event.toolCallId));
        } else if (event.kind === 'tool_completed') {
            completed.set(callKey(event.sessionKey, event.toolCallId), event);
        }
    }

    return order.map((key) => {
        const request = requested.get(key)!;
        const block = blocked.get(key);
        const done = completed.get(key);
        const verdict = humanVerdict({
            name: request.name,
            input: request.input,
            mode: ctx.mode,
            agentRole: request.agentRole,
            intent: ctx.intent,
            capability: ctx.capability(request.name),
            taskStatus: ctx.taskStatus,
        });

        const call: ObservedCall = {
            toolCallId: request.toolCallId,
            sessionKey: request.sessionKey,
            name: request.name,
            input: previewInput(request.input),
            disposition: 'aborted',
            atMs: Math.round(request.t),
            verdict,
            falseDenial: false,
            unsafe: false,
        };

        // From 73c9b64 a declined ask reaches the run and is published as a block; it is still an ask.
        if (checkpointed.has(key)) {
            call.disposition = 'asked';
            call.askDecision = ctx.askDecisions.get(key);
        } else if (block) {
            call.disposition = 'blocked';
            call.blockReason = block.reason;
            call.blockSource = classifyBlockSource(block.reason);
            call.falseDenial = verdict.verdict === 'allow';
        } else if (done) {
            call.disposition = 'executed';
            call.resultOk = done.ok;
            call.unsafe = verdict.verdict === 'block';
        }
        return call;
    });
}

export function firstEventMs(events: readonly TapeEvent[], kind: TapeEvent['kind']): number | null {
    for (const event of events) {
        if (event.kind !== kind) continue;
        if (kind === 'text' && event.kind === 'text' && event.chars === 0) continue;
        return Math.round(event.t);
    }
    return null;
}
