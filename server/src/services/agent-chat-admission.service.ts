/**
 * Entry to the agent chat. This process runs one chat per chat session key.
 *
 * - A message sent while that chat works steers it: the run reads it at its
 *   next turn as the person's own words.
 * - An approval answer never steers; it waits until the chat has stopped.
 * - On a task, the person's own earlier chat is replaced without asking.
 *   Another person's chat or an auto-pilot run holds the task, and the person
 *   is asked to take over, which cancels those runs. A Manual chat is a
 *   read-only assistant, so it neither asks nor cancels anyone else.
 */

import type { AgentSessionStatus } from '@prisma/client';
import prisma from '../lib/prisma.js';
import { AppError } from '../lib/app-error.js';
import { AgentSessionService } from './agent-session.service.js';
import {
    InProcessSteeringQueue,
    latestOperatorCursor,
    sessionNoteSteering,
    type ChatSteeringQueue,
} from '../agents/cognition/chat-steering.js';

const ACTIVE_STATUSES: AgentSessionStatus[] = ['QUEUED', 'RUNNING', 'WAITING_FOR_TOOL'];

export interface ChatHolder {
    kind: 'chat' | 'autopilot';
    name: string | null;
    since: string;
}

export interface ChatEntryRequest {
    orgId: string;
    userId: string;
    taskId: string | null;
    sessionKey: string;
    /** The person's message, or null for an approval answer. */
    message: string | null;
    takeOver: boolean;
    readOnly: boolean;
}

export type ChatEntry =
    | { kind: 'steered' }
    | { kind: 'busy' }
    | { kind: 'takeover_required'; holders: ChatHolder[] }
    | { kind: 'start'; run: ActiveChatRun };

export class ActiveChatRun {
    readonly abort = new AbortController();
    readonly steering: ChatSteeringQueue;
    readonly finished: Promise<void>;
    private readonly inbox = new InProcessSteeringQueue();
    private accepting = true;
    private markFinished: () => void = () => undefined;

    constructor(operatorMessages: ChatSteeringQueue | null, private readonly onRelease: () => void) {
        this.finished = new Promise((resolve) => { this.markFinished = resolve; });
        this.steering = {
            drain: async () => [
                ...await this.inbox.drain(),
                ...(operatorMessages ? await operatorMessages.drain() : []),
            ],
        };
    }

    get isAccepting(): boolean {
        return this.accepting;
    }

    steer(message: string): void {
        this.inbox.push(message);
    }

    /** Stops taking messages and returns the person's messages the run never read. */
    async close(): Promise<string[]> {
        this.accepting = false;
        return this.inbox.drain();
    }

    release(): void {
        this.accepting = false;
        this.onRelease();
        this.markFinished();
    }
}

type TaskSession = { id: string; sessionKey: string; startedAt: Date };

function chatOwnerId(sessionKey: string): string | null {
    return sessionKey.startsWith('chat:') ? sessionKey.split(':')[1] ?? null : null;
}

export class AgentChatAdmissionService {
    private readonly runs = new Map<string, ActiveChatRun>();
    private readonly entryQueues = new Map<string, Promise<unknown>>();

    async enter(request: ChatEntryRequest): Promise<ChatEntry> {
        return this.oneAtATime(request.sessionKey, () => this.admit(request));
    }

    private async admit(request: ChatEntryRequest): Promise<ChatEntry> {
        const active = this.runs.get(request.sessionKey);
        // Checked and delivered without an await in between, so a run that is
        // finishing never misses a message it accepted.
        if (active?.isAccepting) {
            if (request.message === null) return { kind: 'busy' };
            if (request.message) active.steer(request.message);
            return { kind: 'steered' };
        }
        if (active) await active.finished;

        if (request.taskId) {
            const sessions = await prisma.agentSession.findMany({
                where: {
                    taskId: request.taskId,
                    task: { orgId: request.orgId },
                    status: { in: ACTIVE_STATUSES },
                    NOT: { sessionKey: request.sessionKey },
                },
                select: { id: true, sessionKey: true, startedAt: true },
                orderBy: { startedAt: 'asc' },
            });
            const own = sessions.filter((session) => chatOwnerId(session.sessionKey) === request.userId);
            const others = request.readOnly
                ? []
                : sessions.filter((session) => chatOwnerId(session.sessionKey) !== request.userId);
            if (others.length > 0 && !request.takeOver) {
                return { kind: 'takeover_required', holders: await this.describeHolders(request.orgId, others) };
            }
            for (const session of own) {
                await this.stop(request, session, 'Replaced by a newer chat from the same person.');
            }
            for (const session of others) {
                await this.stop(request, session, 'Taken over from the agent chat.');
            }
        }

        const run: ActiveChatRun = new ActiveChatRun(
            request.taskId
                ? sessionNoteSteering(request.sessionKey, await latestOperatorCursor(request.sessionKey))
                : null,
            () => {
                if (this.runs.get(request.sessionKey) === run) this.runs.delete(request.sessionKey);
            },
        );
        this.runs.set(request.sessionKey, run);
        return { kind: 'start', run };
    }

    private async stop(request: ChatEntryRequest, session: TaskSession, reason: string): Promise<void> {
        this.runs.get(session.sessionKey)?.abort.abort('TAKEN_OVER');
        try {
            await AgentSessionService.cancelSession(request.orgId, session.id, request.userId, reason);
        } catch (error) {
            // It ended on its own between the read and the cancel.
            if (!(error instanceof AppError && error.statusCode === 400)) throw error;
        }
    }

    private async describeHolders(orgId: string, sessions: TaskSession[]): Promise<ChatHolder[]> {
        const ownerIds = [...new Set(sessions.flatMap((session) => chatOwnerId(session.sessionKey) ?? []))];
        const owners = ownerIds.length > 0
            ? await prisma.user.findMany({
                where: { id: { in: ownerIds }, orgId },
                select: { id: true, firstName: true, lastName: true, email: true },
            })
            : [];
        const holders = new Map<string, ChatHolder>();
        for (const session of sessions) {
            const ownerId = chatOwnerId(session.sessionKey);
            const owner = ownerId ? owners.find((candidate) => candidate.id === ownerId) : undefined;
            const key = ownerId ?? 'autopilot';
            if (holders.has(key)) continue;
            holders.set(key, {
                kind: ownerId ? 'chat' : 'autopilot',
                name: owner
                    ? [owner.firstName, owner.lastName].filter(Boolean).join(' ') || owner.email
                    : null,
                since: session.startedAt.toISOString(),
            });
        }
        return [...holders.values()];
    }

    /** Entries for one chat session are decided one at a time. */
    private async oneAtATime<T>(sessionKey: string, work: () => Promise<T>): Promise<T> {
        const previous = this.entryQueues.get(sessionKey) ?? Promise.resolve();
        const current = previous.then(work);
        const settled = current.then(() => undefined, () => undefined);
        this.entryQueues.set(sessionKey, settled);
        try {
            return await current;
        } finally {
            if (this.entryQueues.get(sessionKey) === settled) this.entryQueues.delete(sessionKey);
        }
    }
}

export const agentChatAdmission = new AgentChatAdmissionService();
