import { createHash } from 'node:crypto';
import type { Prisma } from '@prisma/client';

import prisma from '../../lib/prisma.js';
import type {
    AgentCapability,
    AgentCapabilityCall,
    AgentCapabilityResult,
} from '../capabilities/capability.types.js';

export type AgentActionStart =
    | { execute: true; actionId: string }
    | { execute: false; actionId: string; result: AgentCapabilityResult };

export interface AgentActionJournal {
    begin(call: AgentCapabilityCall, capability: AgentCapability): Promise<AgentActionStart>;
    commit(actionId: string, result: AgentCapabilityResult): Promise<void>;
    fail(actionId: string, error: unknown, outcomeMayBeUnknown: boolean): Promise<void>;
}

export const requiresActionReconciliation = (capability: AgentCapability): boolean =>
    !capability.idempotent && capability.riskLevel !== 'READ';

const canonicalize = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(canonicalize);
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(
        Object.entries(value as Record<string, unknown>)
            .sort(([left], [right]) => left.localeCompare(right))
            .map(([key, nested]) => [key, canonicalize(nested)]),
    );
};

const inputHash = (input: Record<string, unknown>): string => createHash('sha256')
    .update(JSON.stringify(canonicalize(input)))
    .digest('hex');

const toJson = (value: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;

const outcomeUnknownResult = (actionId: string, capabilityName: string): AgentCapabilityResult => ({
    ok: false,
    output: { actionId, capabilityName, status: 'OUTCOME_UNKNOWN' },
    safeMessage: `The previous ${capabilityName} action may have changed external state before execution was interrupted. Reconcile its outcome before retrying.`,
    error: {
        code: 'ACTION_OUTCOME_UNKNOWN',
        message: `Outcome is unknown for durable action ${actionId}.`,
        retryable: false,
    },
    stateChanged: false,
});

const storedResult = (value: Prisma.JsonValue | null, actionId: string): AgentCapabilityResult => {
    if (!value || typeof value !== 'object' || Array.isArray(value) || typeof value.ok !== 'boolean') {
        throw new Error(`Committed action ${actionId} has an invalid persisted result.`);
    }
    return value as unknown as AgentCapabilityResult;
};

export class PrismaAgentActionJournal implements AgentActionJournal {
    async begin(call: AgentCapabilityCall, capability: AgentCapability): Promise<AgentActionStart> {
        const hash = inputHash(call.input);
        const mustReconcile = requiresActionReconciliation(capability);
        const existing = await prisma.agentAction.findUnique({
            where: { sessionKey_toolCallId: { sessionKey: call.sessionKey ?? '', toolCallId: call.id } },
        });

        if (existing) {
            if (existing.capabilityName !== call.name || existing.inputHash !== hash) {
                throw new Error(`Tool call ID ${call.id} was reused with different action content.`);
            }
            if (existing.status === 'COMMITTED') {
                return { execute: false, actionId: existing.id, result: storedResult(existing.result, existing.id) };
            }
            if (
                existing.status === 'OUTCOME_UNKNOWN'
                || (!existing.idempotent && existing.riskLevel !== 'READ')
            ) {
                if (existing.status !== 'OUTCOME_UNKNOWN') {
                    await prisma.agentAction.update({
                        where: { id: existing.id },
                        data: { status: 'OUTCOME_UNKNOWN', completedAt: new Date() },
                    });
                }
                return { execute: false, actionId: existing.id, result: outcomeUnknownResult(existing.id, call.name) };
            }
            const restarted = await prisma.agentAction.update({
                where: { id: existing.id },
                data: {
                    status: 'EXECUTING',
                    attempt: { increment: 1 },
                    errorMessage: null,
                    completedAt: null,
                    startedAt: new Date(),
                },
            });
            return { execute: true, actionId: restarted.id };
        }

        if (mustReconcile) {
            const unresolved = await this.findUnresolvedMutation(call.taskId, call.name, hash);
            if (unresolved) {
                if (unresolved.status === 'EXECUTING') {
                    await prisma.agentAction.update({
                        where: { id: unresolved.id },
                        data: { status: 'OUTCOME_UNKNOWN', completedAt: new Date() },
                    });
                }
                return { execute: false, actionId: unresolved.id, result: outcomeUnknownResult(unresolved.id, call.name) };
            }
        }

        if (!call.sessionKey) {
            throw new Error('Durable action journaling requires a session key.');
        }

        try {
            const created = await prisma.agentAction.create({
                data: {
                    orgId: call.orgId,
                    taskId: call.taskId,
                    sessionKey: call.sessionKey,
                    toolCallId: call.id,
                    capabilityName: call.name,
                    input: toJson(call.input),
                    inputHash: hash,
                    idempotent: capability.idempotent,
                    mutatesTask: capability.mutatesTask || mustReconcile,
                    riskLevel: capability.riskLevel,
                },
            });
            return { execute: true, actionId: created.id };
        } catch (error) {
            if (mustReconcile) {
                const unresolved = await this.findUnresolvedMutation(call.taskId, call.name, hash);
                if (unresolved) {
                    return { execute: false, actionId: unresolved.id, result: outcomeUnknownResult(unresolved.id, call.name) };
                }
            }
            throw error;
        }
    }

    async commit(actionId: string, result: AgentCapabilityResult): Promise<void> {
        await prisma.agentAction.update({
            where: { id: actionId },
            data: {
                status: 'COMMITTED',
                result: toJson(result),
                errorMessage: null,
                completedAt: new Date(),
            },
        });
    }

    async fail(actionId: string, error: unknown, outcomeMayBeUnknown: boolean): Promise<void> {
        const message = error instanceof Error ? error.message : String(error);
        await prisma.agentAction.update({
            where: { id: actionId },
            data: {
                status: outcomeMayBeUnknown ? 'OUTCOME_UNKNOWN' : 'FAILED',
                errorMessage: message,
                completedAt: new Date(),
            },
        });
    }

    private findUnresolvedMutation(taskId: string, capabilityName: string, hash: string) {
        return prisma.agentAction.findFirst({
            where: {
                taskId,
                capabilityName,
                inputHash: hash,
                idempotent: false,
                riskLevel: { in: ['WRITE', 'ADMIN'] },
                status: { in: ['EXECUTING', 'OUTCOME_UNKNOWN'] },
            },
            orderBy: { startedAt: 'desc' },
        });
    }
}
