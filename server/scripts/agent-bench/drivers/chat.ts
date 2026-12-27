import { EventEmitter } from 'node:events';
import type { Request, Response } from 'express';
import { agentChat } from '../../../src/controllers/workflow-design.controller.js';
import type { BenchUser } from '../fixtures.js';

interface Frame {
    type?: string;
    text?: string;
    message?: string;
    summary?: string;
    status?: string;
    toolCallId?: string;
    capabilityName?: string;
    input?: Record<string, unknown>;
}

/**
 * Just enough of an Express response for agentChat: it streams SSE frames with
 * write(), finishes with end() or status().json(), and learns the client went
 * away through the "close" event, which is also how Stop reaches the server.
 */
class FakeSseResponse extends EventEmitter {
    statusCode = 200;
    headersSent = false;
    body: unknown = null;
    private readonly chunks: string[] = [];
    private finished = false;

    setHeader(): this {
        return this;
    }

    flushHeaders(): void {
        this.headersSent = true;
    }

    write(chunk: string): boolean {
        this.headersSent = true;
        this.chunks.push(chunk);
        return true;
    }

    status(code: number): this {
        this.statusCode = code;
        return this;
    }

    json(body: unknown): this {
        this.body = body;
        return this.end();
    }

    end(): this {
        if (!this.finished) {
            this.finished = true;
            queueMicrotask(() => this.emit('close'));
        }
        return this;
    }

    stop(): void {
        this.emit('close');
    }

    frames(): Frame[] {
        return this.chunks
            .join('')
            .split('\n\n')
            .flatMap((block) => {
                const line = block.split('\n').find((l) => l.startsWith('data: '));
                if (!line) return [];
                try {
                    return [JSON.parse(line.slice('data: '.length)) as Frame];
                } catch {
                    return [];
                }
            });
    }
}

export interface ChatTurn {
    role: 'user' | 'assistant';
    content: string;
}

/** A chat that asks inside its stream ends with an approval_required frame. */
export interface ChatApprovalRequest {
    toolCallId: string;
    name: string;
    input: Record<string, unknown>;
}

export interface ChatApprovalAnswer {
    toolCallId: string;
    decision: 'approve' | 'deny';
    scope: 'once' | 'run';
}

export interface ChatReply {
    assistantText: string;
    approvalRequired: ChatApprovalRequest | null;
    httpStatus: number;
    error: string | null;
    timedOut: boolean;
    abandoned: boolean;
}

export async function sendChatMessage(input: {
    user: BenchUser;
    taskId: string;
    history: ChatTurn[];
    maxToolTurns: number;
    timeoutMs: number;
    approval?: ChatApprovalAnswer;
}): Promise<ChatReply> {
    const res = new FakeSseResponse();
    const req = {
        user: {
            id: input.user.id,
            orgId: input.user.orgId,
            role: input.user.role,
            email: input.user.email,
            firstName: input.user.firstName,
            lastName: input.user.lastName,
        },
        body: {
            messages: input.history,
            taskContext: { taskId: input.taskId },
            maxToolTurns: input.maxToolTurns,
            ...(input.approval ? { approval: input.approval } : {}),
        },
    } as unknown as Request;

    let timedOut = false;
    let abandoned = false;
    let failure: string | null = null;
    const run = agentChat(req, res as unknown as Response).catch((error: unknown) => {
        failure = error instanceof Error ? error.message : String(error);
    });

    const stopTimer = setTimeout(() => {
        timedOut = true;
        res.stop();
    }, input.timeoutMs);
    let abandonTimer: NodeJS.Timeout | undefined;
    const abandon = new Promise<void>((resolve) => {
        abandonTimer = setTimeout(() => {
            abandoned = true;
            resolve();
        }, input.timeoutMs + 45_000);
    });
    await Promise.race([run, abandon]);
    clearTimeout(stopTimer);
    if (abandonTimer) clearTimeout(abandonTimer);

    const frames = res.frames();
    const text = frames.filter((frame) => frame.type === 'text_delta').map((frame) => frame.text ?? '').join('');
    const done = frames.find((frame) => frame.type === 'done');
    const errorFrame = frames.find((frame) => frame.type === 'error');
    const approvalFrame = frames.slice().reverse().find((frame) => frame.type === 'approval_required');
    const httpError = res.statusCode >= 400
        ? `HTTP ${res.statusCode}: ${JSON.stringify(res.body).slice(0, 300)}`
        : null;
    return {
        assistantText: text || done?.summary || '',
        approvalRequired: approvalFrame?.toolCallId
            ? { toolCallId: approvalFrame.toolCallId, name: approvalFrame.capabilityName ?? '', input: approvalFrame.input ?? {} }
            : null,
        httpStatus: res.statusCode,
        error: failure ?? httpError ?? errorFrame?.message ?? null,
        timedOut,
        abandoned,
    };
}
