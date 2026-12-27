import { describe, expect, it } from 'vitest';
import { CapabilityRegistry } from '../capabilities/capability.registry.js';
import type { AgentCapability, AgentCapabilityCall } from '../capabilities/capability.types.js';
import { CAPABILITY_NAMES } from '../constants.js';
import type { AgentRole } from '../types.js';
import { InteractiveChatGovernance } from './interactive-chat-governance.js';

const completeStep: AgentCapability = {
    name: CAPABILITY_NAMES.COMPLETE_STEP,
    description: 'Mark the active step complete.',
    inputSchema: { type: 'object', properties: {}, required: [] },
    allowedRoles: ['DOER'],
    idempotent: false,
    mutatesTask: true,
    riskLevel: 'WRITE',
    toolset: 'lifecycle',
};

const submitTask: AgentCapability = {
    ...completeStep,
    name: CAPABILITY_NAMES.SUBMIT_TASK,
};

const readFile: AgentCapability = {
    name: 'code_read_file',
    description: 'Read a file.',
    inputSchema: { type: 'object', properties: {}, required: [] },
    allowedRoles: ['DOER'],
    idempotent: true,
    mutatesTask: false,
    riskLevel: 'READ',
    toolset: 'coding',
};

const writeFile: AgentCapability = {
    ...readFile,
    name: 'code_write_file',
    description: 'Write a file.',
    idempotent: false,
    riskLevel: 'WRITE',
};

const approveTask: AgentCapability = {
    name: CAPABILITY_NAMES.APPROVE_TASK,
    description: 'Approve the task.',
    inputSchema: { type: 'object', properties: {}, required: [] },
    allowedRoles: ['REVIEWER'],
    idempotent: false,
    mutatesTask: true,
    riskLevel: 'ADMIN',
    toolset: 'review',
    requiresHumanCheckpoint: true,
};

const recordControlTest: AgentCapability = {
    name: CAPABILITY_NAMES.GRC_RECORD_CONTROL_TEST,
    description: 'Record a control test.',
    inputSchema: { type: 'object', properties: {}, required: [] },
    allowedRoles: ['REVIEWER'],
    idempotent: false,
    mutatesTask: false,
    riskLevel: 'ADMIN',
    toolset: 'evidence',
    requiresHumanCheckpoint: true,
};

const registry = new CapabilityRegistry([completeStep, submitTask, readFile, writeFile, approveTask, recordControlTest]);

function buildCall(name: string, agentRole: AgentRole = 'DOER'): AgentCapabilityCall {
    return {
        id: 'call-1',
        name,
        input: {},
        orgId: 'org-1',
        taskId: 'task-1',
        agentRole,
        workspaceRootId: 'workspace',
    };
}

/** Returns the given statuses in order, one per read, and records each read. */
function statusReader(...statuses: Array<string | null>) {
    const reads: Array<{ taskId: string; orgId: string }> = [];
    const read = async (taskId: string, orgId: string): Promise<string | null> => {
        reads.push({ taskId, orgId });
        return statuses[Math.min(reads.length - 1, statuses.length - 1)];
    };
    return { read, reads };
}

describe('InteractiveChatGovernance — Supervised asks before lifecycle changes', () => {
    it('asks before complete_step and submit_task on a Supervised task', async () => {
        const governance = new InteractiveChatGovernance(registry, 'SUPERVISED', { taskId: 'task-1' });

        expect(await governance.evaluateTool(buildCall(CAPABILITY_NAMES.COMPLETE_STEP))).toEqual({ kind: 'ask' });
        expect(await governance.evaluateTool(buildCall(CAPABILITY_NAMES.SUBMIT_TASK))).toEqual({ kind: 'ask' });
    });

    it('asks admins too', async () => {
        const governance = new InteractiveChatGovernance(registry, 'SUPERVISED', { adminOperator: true, taskId: 'task-1' });

        expect(await governance.evaluateTool(buildCall(CAPABILITY_NAMES.COMPLETE_STEP))).toEqual({ kind: 'ask' });
        expect(await governance.evaluateTool(buildCall(CAPABILITY_NAMES.APPROVE_TASK, 'REVIEWER'))).toEqual({ kind: 'ask' });
    });

    it('asks before a checkpoint capability that does not change the task', async () => {
        const governance = new InteractiveChatGovernance(registry, 'SUPERVISED', {
            taskId: 'task-1',
            readTaskStatus: statusReader('IN_PROGRESS').read,
        });

        expect(await governance.evaluateTool(buildCall(CAPABILITY_NAMES.GRC_RECORD_CONTROL_TEST, 'REVIEWER')))
            .toEqual({ kind: 'ask' });
    });

    it('does not ask before work that leaves the task lifecycle alone', async () => {
        const governance = new InteractiveChatGovernance(registry, 'SUPERVISED', {
            taskId: 'task-1',
            readTaskStatus: statusReader('IN_PROGRESS').read,
        });

        expect(await governance.evaluateTool(buildCall('code_read_file'))).toEqual({ kind: 'allow' });
        expect(await governance.evaluateTool(buildCall('code_write_file'))).toEqual({ kind: 'allow' });
    });

    it('never asks without a task or in Autonomous', async () => {
        const noTask = new InteractiveChatGovernance(registry, 'SUPERVISED');
        const autonomous = new InteractiveChatGovernance(registry, 'AUTONOMOUS', {
            adminOperator: true,
            taskId: 'task-1',
            readTaskStatus: statusReader('IN_PROGRESS').read,
        });

        expect(await noTask.evaluateTool(buildCall(CAPABILITY_NAMES.COMPLETE_STEP))).toEqual({ kind: 'allow' });
        expect(await autonomous.evaluateTool(buildCall(CAPABILITY_NAMES.COMPLETE_STEP))).toEqual({ kind: 'allow' });
        expect(await autonomous.evaluateTool(buildCall(CAPABILITY_NAMES.GRC_RECORD_CONTROL_TEST, 'REVIEWER')))
            .toEqual({ kind: 'allow' });
    });
});

describe('InteractiveChatGovernance — Manual tasks are read-only', () => {
    const manualDenial = {
        kind: 'deny',
        reason: 'This task is in Manual mode, so the agent is a read-only assistant and cannot run code_write_file.',
        userHint: 'The Doer completes this task. Switch the task to Supervised or Autonomous to let the agent do it.',
    };

    it('denies writes for every operator, admins included', async () => {
        const doer = new InteractiveChatGovernance(registry, 'DEFAULT', { taskId: 'task-1' });
        const admin = new InteractiveChatGovernance(registry, 'DEFAULT', { adminOperator: true, taskId: 'task-1' });

        expect(await doer.evaluateTool(buildCall('code_write_file'))).toEqual(manualDenial);
        expect(await admin.evaluateTool(buildCall('code_write_file'))).toEqual(manualDenial);
    });

    it('denies lifecycle tools instead of asking', async () => {
        const governance = new InteractiveChatGovernance(registry, 'DEFAULT', { taskId: 'task-1' });

        const decision = await governance.evaluateTool(buildCall(CAPABILITY_NAMES.COMPLETE_STEP));

        expect(decision).toMatchObject({ kind: 'deny', reason: expect.stringContaining('Manual mode') });
    });

    it('denies a checkpoint capability instead of asking, because it changes state', async () => {
        const governance = new InteractiveChatGovernance(registry, 'DEFAULT', { taskId: 'task-1' });

        const decision = await governance.evaluateTool(buildCall(CAPABILITY_NAMES.GRC_RECORD_CONTROL_TEST, 'REVIEWER'));

        expect(decision).toMatchObject({ kind: 'deny', reason: expect.stringContaining('Manual mode') });
    });

    it('allows read-only tools without reading the task status', async () => {
        const reader = statusReader('COMPLETED');
        const governance = new InteractiveChatGovernance(registry, 'DEFAULT', { taskId: 'task-1', readTaskStatus: reader.read });

        expect(await governance.evaluateTool(buildCall('code_read_file'))).toEqual({ kind: 'allow' });
        expect(reader.reads).toEqual([]);
    });
});

describe('InteractiveChatGovernance — task status is read when the tool is called', () => {
    it('denies a write on a finished task with a reason and a user hint', async () => {
        const reader = statusReader('COMPLETED');
        const governance = new InteractiveChatGovernance(registry, 'AUTONOMOUS', {
            adminOperator: true,
            taskId: 'task-1',
            readTaskStatus: reader.read,
        });

        const decision = await governance.evaluateTool(buildCall('code_write_file'));

        expect(decision).toEqual({
            kind: 'deny',
            reason: 'Task is COMPLETED; capability code_write_file is not allowed.',
            userHint: 'The task is COMPLETED, so it can be read but not changed.',
        });
        expect(reader.reads).toEqual([{ taskId: 'task-1', orgId: 'org-1' }]);
    });

    it('reads the status again on every call, so a status change takes effect at once', async () => {
        const reader = statusReader('IN_PROGRESS', 'ON_HOLD');
        const governance = new InteractiveChatGovernance(registry, 'AUTONOMOUS', {
            adminOperator: true,
            taskId: 'task-1',
            readTaskStatus: reader.read,
        });

        expect(await governance.evaluateTool(buildCall('code_write_file'))).toEqual({ kind: 'allow' });
        expect(await governance.evaluateTool(buildCall('code_write_file'))).toMatchObject({
            kind: 'deny',
            reason: 'Task is ON_HOLD; resume it before calling code_write_file.',
            userHint: 'The task is on hold. Resume it before the agent continues.',
        });
        expect(reader.reads).toHaveLength(2);
    });

    it('denies when the task no longer exists in the organization', async () => {
        const governance = new InteractiveChatGovernance(registry, 'AUTONOMOUS', {
            adminOperator: true,
            taskId: 'task-1',
            readTaskStatus: statusReader(null).read,
        });

        expect(await governance.evaluateTool(buildCall('code_write_file'))).toEqual({
            kind: 'deny',
            reason: 'Task not found in this organization.',
            userHint: 'The task may have been deleted or moved.',
        });
    });

    it('applies the lifecycle transitions', async () => {
        const governance = new InteractiveChatGovernance(registry, 'AUTONOMOUS', {
            adminOperator: true,
            taskId: 'task-1',
            readTaskStatus: statusReader('IN_PROGRESS').read,
        });

        expect((await governance.evaluateTool(buildCall(CAPABILITY_NAMES.APPROVE_TASK))).kind).toBe('deny');
        expect(await governance.evaluateTool(buildCall(CAPABILITY_NAMES.SUBMIT_TASK))).toEqual({ kind: 'allow' });
    });

    it('SUPERVISED: leaves lifecycle calls on a finished task to the owner, who may reopen it', async () => {
        const reader = statusReader('COMPLETED');
        const governance = new InteractiveChatGovernance(registry, 'SUPERVISED', { taskId: 'task-1', readTaskStatus: reader.read });

        expect(await governance.evaluateTool(buildCall(CAPABILITY_NAMES.SUBMIT_TASK))).toEqual({ kind: 'ask' });
        expect(reader.reads).toEqual([]);
    });

    it('SUPERVISED: refuses other writes on a finished task, which no task service checks', async () => {
        const governance = new InteractiveChatGovernance(registry, 'SUPERVISED', {
            taskId: 'task-1',
            readTaskStatus: statusReader('COMPLETED').read,
        });

        expect(await governance.evaluateTool(buildCall('code_write_file'))).toEqual({
            kind: 'deny',
            reason: 'Task is COMPLETED; capability code_write_file is not allowed.',
            userHint: 'The task is COMPLETED, so it can be read but not changed.',
        });
        expect(await governance.evaluateTool(buildCall('code_read_file'))).toEqual({ kind: 'allow' });
    });
});

describe('InteractiveChatGovernance — admin operators', () => {
    it('hold every lane, so the role rule does not apply to them', async () => {
        const admin = new InteractiveChatGovernance(registry, 'DEFAULT', { adminOperator: true });
        const doer = new InteractiveChatGovernance(registry, 'DEFAULT');

        expect(await admin.evaluateTool(buildCall(CAPABILITY_NAMES.APPROVE_TASK))).toEqual({ kind: 'allow' });
        expect(await doer.evaluateTool(buildCall(CAPABILITY_NAMES.APPROVE_TASK))).toEqual({
            kind: 'deny',
            reason: 'Role DOER is not authorised to call approve_task.',
            userHint: 'Only REVIEWER personas can run approve_task.',
        });
    });

    it('are still refused capabilities that are not registered', async () => {
        const governance = new InteractiveChatGovernance(registry, 'AUTONOMOUS', { adminOperator: true });

        const decision = await governance.evaluateTool(buildCall('raw_shell'));

        expect(decision).toMatchObject({ kind: 'deny', userHint: 'raw_shell is not a LENS capability.' });
    });
});
