import { describe, expect, it, vi } from 'vitest';
import { CAPABILITY_NAMES } from '../constants.js';
import type { AgentCapabilityCall } from '../capabilities/capability.types.js';
import { AgentGovernanceService } from './agent-governance.service.js';

const makeCall = (
    overrides: Partial<AgentCapabilityCall> = {},
): AgentCapabilityCall => ({
    id: 'tool-call-1',
    name: CAPABILITY_NAMES.CLAIM_TASK,
    input: {},
    orgId: 'org-1',
    taskId: 'task-1',
    agentRole: 'DOER',
    sessionKey: 'session-1',
    workspaceRootId: 'workspace',
    ...overrides,
});

const makePrisma = (
    options: {
        taskStatus?: string | null;
        session?: {
            taskId?: string;
            agentRole?: string;
            status?: string;
        } | null;
    } = {},
) => {
    const taskStatus = Object.prototype.hasOwnProperty.call(options, 'taskStatus')
        ? options.taskStatus
        : 'PENDING';
    const session = options.session === null
        ? null
        : {
            id: 'session-row-1',
            taskId: options.session?.taskId ?? 'task-1',
            agentRole: options.session?.agentRole ?? 'DOER',
            status: options.session?.status ?? 'RUNNING',
        };

    return {
        task: {
            findFirst: vi.fn().mockResolvedValue(
                taskStatus
                    ? { id: 'task-1', orgId: 'org-1', status: taskStatus }
                    : null,
            ),
        },
        agentSession: {
            findFirst: vi.fn().mockResolvedValue(session),
        },
    };
};

const NEW_RUN_HINT = 'Start a new run for this task.';

describe('AgentGovernanceService — one decision per call', () => {
    it('allows a Doer to claim a pending task in the same session', async () => {
        const prisma = makePrisma({ taskStatus: 'PENDING' });
        const service = new AgentGovernanceService({ prisma });

        expect(await service.evaluateTool(makeCall())).toEqual({ kind: 'allow' });
    });

    it('denies unknown capabilities before touching the database', async () => {
        const prisma = makePrisma();
        const service = new AgentGovernanceService({ prisma });

        const decision = await service.evaluateTool(makeCall({ name: 'raw_shell' }));

        expect(decision).toEqual({
            kind: 'deny',
            reason: 'Unknown agent capability: raw_shell',
            userHint: 'raw_shell is not a LENS capability.',
        });
        expect(prisma.task.findFirst).not.toHaveBeenCalled();
    });

    it('denies capabilities outside the agent role and names the roles that may run them', async () => {
        const prisma = makePrisma();
        const service = new AgentGovernanceService({ prisma });

        const decision = await service.evaluateTool(makeCall({
            name: CAPABILITY_NAMES.SUBMIT_TASK,
            agentRole: 'REVIEWER',
        }));

        expect(decision).toEqual({
            kind: 'deny',
            reason: 'Capability submit_task is not allowed for REVIEWER.',
            userHint: 'Only DOER personas can run submit_task.',
        });
        expect(prisma.task.findFirst).not.toHaveBeenCalled();
    });

    it('denies cross-organization or missing tasks', async () => {
        const prisma = makePrisma({ taskStatus: null });
        const service = new AgentGovernanceService({ prisma });

        expect(await service.evaluateTool(makeCall())).toEqual({
            kind: 'deny',
            reason: 'Task not found in this organization.',
            userHint: 'The task may have been deleted or moved.',
        });
    });

    it('denies when the session belongs to a different task', async () => {
        const prisma = makePrisma({
            taskStatus: 'PENDING',
            session: { taskId: 'other-task' },
        });
        const service = new AgentGovernanceService({ prisma });

        expect(await service.evaluateTool(makeCall())).toEqual({
            kind: 'deny',
            reason: 'Agent session does not belong to this task.',
            userHint: NEW_RUN_HINT,
        });
    });

    it('denies stale sessions except for recovery tools', async () => {
        const prisma = makePrisma({
            taskStatus: 'PENDING',
            session: { status: 'STALE' },
        });
        const service = new AgentGovernanceService({ prisma });

        expect(await service.evaluateTool(makeCall())).toEqual({
            kind: 'deny',
            reason: 'Agent session is STALE.',
            userHint: NEW_RUN_HINT,
        });
        expect(await service.evaluateTool(makeCall({ name: CAPABILITY_NAMES.LOG_EVENT }))).toEqual({ kind: 'allow' });
    });

    it('denies submit_task until the task is in progress', async () => {
        const prisma = makePrisma({ taskStatus: 'PENDING' });
        const service = new AgentGovernanceService({ prisma });

        const decision = await service.evaluateTool(makeCall({
            name: CAPABILITY_NAMES.SUBMIT_TASK,
        }));

        expect(decision).toEqual({
            kind: 'deny',
            reason: 'Task must be in progress before it can be submitted.',
            userHint: 'The task is PENDING.',
        });
    });

    it('allows read-only tools on a finished or paused task and denies everything that writes', async () => {
        for (const taskStatus of ['COMPLETED', 'CANCELLED', 'ON_HOLD']) {
            const service = new AgentGovernanceService({ prisma: makePrisma({ taskStatus }) });

            expect(await service.evaluateTool(makeCall({ name: CAPABILITY_NAMES.LOG_EVENT }))).toEqual({ kind: 'allow' });
            expect((await service.evaluateTool(makeCall())).kind).toBe('deny');
        }

        const completed = new AgentGovernanceService({ prisma: makePrisma({ taskStatus: 'COMPLETED' }) });
        expect(await completed.evaluateTool(makeCall())).toEqual({
            kind: 'deny',
            reason: 'Task is COMPLETED; capability claim_task is not allowed.',
            userHint: 'The task is COMPLETED, so it can be read but not changed.',
        });
    });

    it('never asks: reviewer approval on a pending-review task runs without a checkpoint', async () => {
        const prisma = makePrisma({
            taskStatus: 'PENDING_REVIEW',
            session: { agentRole: 'REVIEWER' },
        });
        const service = new AgentGovernanceService({ prisma });

        const decision = await service.evaluateTool(makeCall({
            name: CAPABILITY_NAMES.APPROVE_TASK,
            agentRole: 'REVIEWER',
        }));

        expect(decision).toEqual({ kind: 'allow' });
    });
});
