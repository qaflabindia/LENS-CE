import prisma from '../../lib/prisma.js';

export type AgentBlockedCategory =
    | 'HUMAN_CHECKPOINT'
    | 'AUTONOMOUS_CONTINUATION'
    | 'CHILD_RUNS'
    | 'USER_PAUSED'
    | 'POLICY_VIOLATION'
    | 'BUDGET_EXCEEDED'
    | 'CAPABILITY_UNAVAILABLE'
    | 'PROVIDER_UNAVAILABLE'
    | 'SKILL_POOL_RESTRICTION'
    | 'STEPS_DELEGATED';

const RESUMABLE_BLOCKED_CATEGORIES = new Set<AgentBlockedCategory>([
    'HUMAN_CHECKPOINT',
    'AUTONOMOUS_CONTINUATION',
    'CHILD_RUNS',
    'USER_PAUSED',
    // Admin adds the required skill to the persona; human clicks Resume.
    'SKILL_POOL_RESTRICTION',
    // Parent session resumes automatically when all delegated steps complete.
    'STEPS_DELEGATED',
    // PROVIDER_UNAVAILABLE is intentionally NOT resumable:
    // transient errors (rate-limit, network) should be retried by the orchestrator
    // with explicit back-off, not automatically by the session scheduler.
    // Permanent errors (401 auth) must never auto-retry.
]);

function isSecretConfigKey(key: string): boolean {
    const normalized = key
        .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
        .replace(/[-\s]+/g, '_')
        .toLowerCase();
    return normalized === 'token'
        || normalized.endsWith('_token')
        || normalized === 'password'
        || normalized.endsWith('_password')
        || normalized === 'secret'
        || normalized.endsWith('_secret')
        || normalized === 'credential'
        || normalized.endsWith('_credential')
        || normalized === 'private_key'
        || normalized.endsWith('_private_key')
        || normalized === 'api_key'
        || normalized.endsWith('_api_key')
        || normalized === 'authorization'
        || normalized.endsWith('_authorization')
        || normalized === 'bearer';
}
const MAX_STRING_LENGTH = 500;
const MAX_ARRAY_LENGTH = 20;
const MAX_OBJECT_KEYS = 50;

export function isTerminalBlockedCategory(category?: string | null) {
    if (!category) return false;
    return !RESUMABLE_BLOCKED_CATEGORIES.has(category as AgentBlockedCategory);
}

export async function releaseTaskCheckoutForSession(taskId: string, sessionId: string) {
    await prisma.task.updateMany({
        where: {
            id: taskId,
            checkoutSessionId: sessionId,
        },
        data: {
            checkoutSessionId: null,
            executionLockedAt: null,
        },
    });
}

type TerminalAgentSessionStatus = 'COMPLETED' | 'FAILED' | 'CANCELLED' | 'STALE';

export async function finalizeAgentSessionByKey(
    sessionKey: string,
    requestedStatus: TerminalAgentSessionStatus,
    errorMessage?: string | null,
    allowedCurrentStatuses?: string[],
): Promise<void> {
    const now = new Date();
    await prisma.$transaction(async (tx) => {
        const session = await tx.agentSession.findUnique({
            where: { sessionKey },
            select: { id: true, taskId: true, status: true, errorMessage: true },
        });
        if (!session) return;
        const currentIsTerminal = ['COMPLETED', 'FAILED', 'CANCELLED', 'STALE'].includes(session.status);
        if (!currentIsTerminal && allowedCurrentStatuses && !allowedCurrentStatuses.includes(session.status)) return;
        const finalStatus = currentIsTerminal
            ? session.status as TerminalAgentSessionStatus
            : requestedStatus;
        const finalError = finalStatus === 'COMPLETED'
            ? null
            : errorMessage?.trim() || session.errorMessage || `Session ended with status ${finalStatus}.`;

        await tx.agentSession.update({
            where: { id: session.id },
            data: {
                status: finalStatus,
                endedAt: now,
                errorMessage: finalError,
                blockedCategory: null,
                blockedReason: null,
                lastHeartbeatAt: now,
            },
        });
        await tx.task.updateMany({
            where: { id: session.taskId, checkoutSessionId: session.id },
            data: { checkoutSessionId: null, executionLockedAt: null },
        });
        await tx.executionLease.updateMany({
            where: { sessionId: session.id, status: { in: ['CREATED', 'ACTIVE'] } },
            data: {
                status: finalStatus === 'COMPLETED' ? 'COMPLETED' : 'FAILED',
                heartbeatAt: now,
                leaseUntil: now,
            },
        });
    });
}

export function sanitizeAgentConfigSnapshot(value: unknown): unknown {
    return sanitizeValue(value, 0);
}

function sanitizeValue(value: unknown, depth: number): unknown {
    if (value == null || typeof value === 'number' || typeof value === 'boolean') {
        return value;
    }

    if (typeof value === 'string') {
        return value.length > MAX_STRING_LENGTH
            ? `${value.slice(0, MAX_STRING_LENGTH)}...`
            : value;
    }

    if (depth >= 4) {
        return '[truncated]';
    }

    if (Array.isArray(value)) {
        return value.slice(0, MAX_ARRAY_LENGTH).map((item) => sanitizeValue(item, depth + 1));
    }

    if (typeof value !== 'object') {
        return null;
    }

    const sanitized: Record<string, unknown> = {};
    for (const [key, raw] of Object.entries(value).slice(0, MAX_OBJECT_KEYS)) {
        if (key === 'secretReference') {
            sanitized.secretReference = typeof raw === 'string' ? maskReference(raw) : Boolean(raw);
            sanitized.secretConfigured = Boolean(raw);
            continue;
        }

        if (isSecretConfigKey(key)) {
            sanitized[`${key}Configured`] = Boolean(raw);
            continue;
        }

        sanitized[key] = sanitizeValue(raw, depth + 1);
    }

    return sanitized;
}

function maskReference(value: string) {
    if (value.length <= 6) return '***';
    return `${value.slice(0, 3)}...${value.slice(-3)}`;
}
