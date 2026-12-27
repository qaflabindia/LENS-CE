import { Prisma } from '@prisma/client';
import prisma from '../lib/prisma.js';

// PENDING_REVIEW is deliberately excluded: it isn't terminal (task-status-policy.ts),
// and wiping context there blocked the doer from investigating/researching a task
// that auto-advanced to review before anyone explicitly asked to restart it.
// Explicit restarts are handled separately via intent classification (reclaimRestartRequested).
const RECLAIMABLE_TASK_STATUSES = new Set(['COMPLETED', 'CANCELLED']);
const RECLAIMING_ROLES = new Set(['DOER', 'ADMIN', 'SOVEREIGN_ADMIN']);
const INTERNAL_MESSAGE_PREFIXES = [
    '[ACTIVE USER INTENT',
    '[CONTEXT SUMMARY',
    '[OPERATOR UPDATE]',
    '[RUNTIME STATE',
    'You executed tools but returned an empty response.',
];

export type AgentDisplayMessage = {
    role: 'user' | 'assistant';
    content: string;
};

/**
 * An answer to a waiting approval continues the paused exchange, so it always restores it: the
 * waiting call lives in the stored agent context, whatever the task's status is now.
 */
export function shouldRestoreAgentConversation(taskStatus?: string, userRole?: string, answeringApproval = false): boolean {
    return answeringApproval || !(
        taskStatus
        && userRole
        && RECLAIMABLE_TASK_STATUSES.has(taskStatus)
        && RECLAIMING_ROLES.has(userRole)
    );
}

export function agentDisplayMessagesFromHistory(value: unknown): AgentDisplayMessage[] {
    if (!Array.isArray(value)) return [];

    const messages: AgentDisplayMessage[] = [];
    for (const candidate of value) {
        if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) continue;
        const record = candidate as Record<string, unknown>;
        if (record.role !== 'user' && record.role !== 'assistant') continue;
        if (!Array.isArray(record.content)) continue;

        const content = record.content
            .flatMap((part) => {
                if (!part || typeof part !== 'object' || Array.isArray(part)) return [];
                const block = part as Record<string, unknown>;
                return block.type === 'text' && typeof block.text === 'string' ? [block.text] : [];
            })
            .join('\n')
            .trim();

        if (
            !content
            || content === '(empty)'
            || INTERNAL_MESSAGE_PREFIXES.some((prefix) => content.startsWith(prefix))
        ) {
            continue;
        }
        messages.push({ role: record.role, content });
    }

    return messages;
}

export async function resetTaskAgentConversations(taskId: string): Promise<void> {
    await prisma.workflowConversation.updateMany({
        where: { taskId },
        data: {
            agentMessages: [],
            chatHistory: Prisma.DbNull,
        },
    });
}
