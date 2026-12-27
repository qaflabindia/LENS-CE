import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AgentCapability, AgentCapabilityCall, AgentCapabilityResult } from '../capabilities/capability.types.js';

const prismaMock = vi.hoisted(() => ({
    agentAction: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
    },
}));

vi.mock('../../lib/prisma.js', () => ({ default: prismaMock }));

const { PrismaAgentActionJournal } = await import('./agent-action-journal.service.js');

const call: AgentCapabilityCall = {
    id: 'tool-1',
    name: 'submit_task',
    input: { taskId: 'task-1', note: 'done' },
    orgId: 'org-1',
    taskId: 'task-1',
    agentRole: 'DOER',
    sessionKey: 'session-1',
    workspaceRootId: 'workspace',
};

const capability: AgentCapability = {
    name: 'submit_task',
    description: 'Submit a task.',
    inputSchema: { type: 'object', properties: {} },
    allowedRoles: ['DOER'],
    idempotent: false,
    mutatesTask: true,
    riskLevel: 'WRITE',
    toolset: 'task',
};

describe('PrismaAgentActionJournal', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        prismaMock.agentAction.findUnique.mockResolvedValue(null);
        prismaMock.agentAction.findFirst.mockResolvedValue(null);
    });

    it('writes an EXECUTING record before allowing a new action', async () => {
        prismaMock.agentAction.create.mockResolvedValue({ id: 'action-1' });
        const journal = new PrismaAgentActionJournal();

        await expect(journal.begin(call, capability)).resolves.toEqual({ execute: true, actionId: 'action-1' });
        expect(prismaMock.agentAction.create).toHaveBeenCalledWith({
            data: expect.objectContaining({
                sessionKey: 'session-1',
                toolCallId: 'tool-1',
                capabilityName: 'submit_task',
                idempotent: false,
                mutatesTask: true,
            }),
        });
    });

    it('replays a committed result for the same tool call', async () => {
        const result: AgentCapabilityResult = { ok: true, output: { status: 'PENDING_REVIEW' }, stateChanged: true };
        prismaMock.agentAction.findUnique.mockResolvedValue({
            id: 'action-1',
            capabilityName: 'submit_task',
            inputHash: '12b877c38cfe923be28da236013c5cb4b89e2426950dc0cdcb5c17ae32664788',
            status: 'COMMITTED',
            result,
            mutatesTask: true,
            idempotent: false,
        });
        const journal = new PrismaAgentActionJournal();

        const replay = await journal.begin(call, capability);

        expect(replay).toEqual({ execute: false, actionId: 'action-1', result });
        expect(prismaMock.agentAction.create).not.toHaveBeenCalled();
    });

    it('blocks a repeated non-idempotent mutation whose prior outcome is unresolved', async () => {
        prismaMock.agentAction.findFirst.mockResolvedValue({ id: 'action-old', status: 'EXECUTING' });
        prismaMock.agentAction.update.mockResolvedValue({ id: 'action-old' });
        const journal = new PrismaAgentActionJournal();

        const decision = await journal.begin({ ...call, id: 'tool-2', sessionKey: 'session-2' }, capability);

        expect(decision.execute).toBe(false);
        if (decision.execute) throw new Error('Expected outcome-unknown replay.');
        expect(decision.result.error?.code).toBe('ACTION_OUTCOME_UNKNOWN');
        expect(prismaMock.agentAction.update).toHaveBeenCalledWith({
            where: { id: 'action-old' },
            data: expect.objectContaining({ status: 'OUTCOME_UNKNOWN' }),
        });
        expect(prismaMock.agentAction.create).not.toHaveBeenCalled();
    });

    it('commits the complete capability result for deterministic replay', async () => {
        const journal = new PrismaAgentActionJournal();
        const result: AgentCapabilityResult = { ok: false, error: { code: 'REMOTE_ERROR', message: 'failed', retryable: true } };

        await journal.commit('action-1', result);

        expect(prismaMock.agentAction.update).toHaveBeenCalledWith({
            where: { id: 'action-1' },
            data: expect.objectContaining({ status: 'COMMITTED', result, completedAt: expect.any(Date) }),
        });
    });
});
