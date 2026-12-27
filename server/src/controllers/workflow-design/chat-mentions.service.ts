import type { Request } from 'express';
import { randomUUID } from 'node:crypto';
import prisma from '../../lib/prisma.js';
import { emitToUser } from '../../lib/socket.js';
import type { ToolApprovalAnswer } from '../../agents/types.js';

export type ChatUser = NonNullable<Request['user']>;

export function parseApprovalAnswer(value: unknown): ToolApprovalAnswer | null {
    if (!value || typeof value !== 'object') return null;
    const answer = value as Record<string, unknown>;
    if (typeof answer.toolCallId !== 'string' || !answer.toolCallId) return null;
    if (answer.decision !== 'approve' && answer.decision !== 'deny') return null;
    return {
        toolCallId: answer.toolCallId,
        decision: answer.decision,
        scope: answer.scope === 'run' ? 'run' : 'once',
    };
}

export function notifyChatMentions(user: ChatUser, taskId: string | null, text: string): void {
    void (async () => {
        const mentionPattern = /@([A-Za-z]+(?:\s+[A-Za-z]+)*)/g;
        const rawMentions = [...text.matchAll(mentionPattern)].map((m) => m[1].trim());
        if (rawMentions.length === 0) return;

        const [orgUsers, mentionedTask] = await Promise.all([
            prisma.user.findMany({
                where: { orgId: user.orgId, isActive: true, NOT: { id: user.id } },
                select: { id: true, firstName: true, lastName: true },
            }),
            taskId
                ? prisma.task.findFirst({ where: { id: taskId, orgId: user.orgId }, select: { title: true } }).catch(() => null)
                : Promise.resolve(null),
        ]);

        const taskTitle = mentionedTask?.title ?? 'the chat';
        const senderName = [user.firstName, user.lastName].filter(Boolean).join(' ') || user.email || 'Someone';
        const preview = text.length > 120 ? `${text.slice(0, 120)}…` : text;

        const notified = new Set<string>();
        for (const mention of rawMentions) {
            const lower = mention.toLowerCase();
            const match = orgUsers.find((u) => {
                const full = [u.firstName, u.lastName].filter(Boolean).join(' ').toLowerCase();
                return full === lower;
            });
            if (match && !notified.has(match.id)) {
                notified.add(match.id);
                emitToUser(match.id, 'notification', {
                    id: randomUUID(),
                    type: 'chat_mention',
                    message: `${senderName} mentioned you in ${taskTitle}: "${preview}"`,
                    taskId,
                });
            }
        }
    })().catch((error) => console.warn('[AgentChat] Mention notification failed:', error));
}
