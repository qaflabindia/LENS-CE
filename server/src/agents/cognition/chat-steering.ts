/**
 * Messages that reach a chat run while it is still working. The run reads them
 * at every turn and once more before it finishes.
 *
 * The person's own messages are held by the process running the chat
 * (agent-chat-admission.service.ts) and are read as their own words. On a task,
 * the chat's agent session also receives messages an operator sends from the
 * Command Center console; those are operator NOTE events on the session.
 */

import prisma from '../../lib/prisma.js';

export interface ChatSteeringQueue {
    /** Messages received since the last drain, oldest first. */
    drain(): Promise<string[]>;
}

export type OperatorMessageCursor = { timestamp: Date; id: string };
export type OperatorMessage = { id: string; text: string };

const MESSAGES_PER_READ = 10;
const CONSOLE_MESSAGE_PREFIX = '[OPERATOR EVENT] Sent from the Command Center console:\n';

/** The console message's own text, or null for a message the person sent in the chat. */
export function consoleMessageText(message: string): string | null {
    return message.startsWith(CONSOLE_MESSAGE_PREFIX) ? message.slice(CONSOLE_MESSAGE_PREFIX.length) : null;
}

function operatorMessageText(payload: unknown): string | null {
    if (!payload || typeof payload !== 'object') return null;
    const note = payload as { kind?: unknown; message?: unknown };
    if (note.kind !== 'operator_message' || typeof note.message !== 'string') return null;
    const trimmed = note.message.trim();
    return trimmed.length > 0 ? trimmed : null;
}

/** Operator messages on the session after the cursor, and the cursor past every NOTE read. */
export async function readOperatorMessages(
    sessionKey: string,
    since: OperatorMessageCursor,
): Promise<{ messages: OperatorMessage[]; cursor: OperatorMessageCursor }> {
    const rows = await prisma.agentEvent.findMany({
        where: {
            eventType: 'NOTE',
            agentSession: { sessionKey },
            OR: [
                { timestamp: { gt: since.timestamp } },
                { timestamp: since.timestamp, id: { gt: since.id } },
            ],
        },
        select: { id: true, payload: true, timestamp: true },
        orderBy: [{ timestamp: 'asc' }, { id: 'asc' }],
        take: MESSAGES_PER_READ,
    });

    let cursor = since;
    const messages: OperatorMessage[] = [];
    for (const row of rows) {
        cursor = { timestamp: row.timestamp, id: row.id };
        const text = operatorMessageText(row.payload);
        if (text) messages.push({ id: row.id, text });
    }
    return { messages, cursor };
}

/**
 * The last NOTE already on the session. A chat starts reading after it rather
 * than from its own start time, because NOTE timestamps come from the database
 * clock, not this process's clock.
 */
export async function latestOperatorCursor(sessionKey: string): Promise<OperatorMessageCursor> {
    const last = await prisma.agentEvent.findFirst({
        where: { eventType: 'NOTE', agentSession: { sessionKey } },
        select: { id: true, timestamp: true },
        orderBy: [{ timestamp: 'desc' }, { id: 'desc' }],
    });
    return last ? { timestamp: last.timestamp, id: last.id } : { timestamp: new Date(0), id: '' };
}

/** Console operator messages written on a task chat's session after `since`. */
export function sessionNoteSteering(sessionKey: string, since: OperatorMessageCursor): ChatSteeringQueue {
    let cursor = since;
    return {
        async drain() {
            const read = await readOperatorMessages(sessionKey, cursor);
            cursor = read.cursor;
            return read.messages.map((message) => `${CONSOLE_MESSAGE_PREFIX}${message.text}`);
        },
    };
}

/** The person's own messages, held by the process running their chat. */
export class InProcessSteeringQueue implements ChatSteeringQueue {
    private readonly messages: string[] = [];

    push(message: string): void {
        this.messages.push(message);
    }

    async drain(): Promise<string[]> {
        return this.messages.splice(0);
    }
}
