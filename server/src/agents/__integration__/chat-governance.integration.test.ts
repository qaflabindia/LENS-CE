import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import prisma from '../../lib/prisma.js';
import { CapabilityRegistry } from '../capabilities/capability.registry.js';
import type { AgentCapability, AgentCapabilityCall } from '../capabilities/capability.types.js';
import { CAPABILITY_NAMES } from '../constants.js';
import { AgentGovernanceService } from '../governance/agent-governance.service.js';
import { InteractiveChatGovernance } from '../governance/interactive-chat-governance.js';

const orgId = randomUUID();
const projectId = randomUUID();
const taskId = randomUUID();
const sessionKey = randomUUID();

const readFile: AgentCapability = {
    name: 'code_read_file',
    description: 'Read a file.',
    inputSchema: { type: 'object', properties: {} },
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

const chatRegistry = new CapabilityRegistry([readFile, writeFile]);

type TaskStatusValue = 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'ON_HOLD';

const setTaskStatus = (status: TaskStatusValue) => prisma.task.update({ where: { id: taskId }, data: { status } });

const setSessionStatus = (status: 'RUNNING' | 'STALE') =>
    prisma.agentSession.update({ where: { sessionKey }, data: { status } });

const call = (name: string, overrides: Partial<AgentCapabilityCall> = {}): AgentCapabilityCall => ({
    id: randomUUID(),
    name,
    input: {},
    orgId,
    taskId,
    agentRole: 'DOER',
    sessionKey,
    workspaceRootId: 'workspace',
    ...overrides,
});

beforeAll(async () => {
    await prisma.organization.create({ data: { id: orgId, name: `Chat Governance Test ${orgId.slice(0, 8)}` } });
    await prisma.project.create({ data: { id: projectId, orgId, name: 'Chat Governance Test Project' } });
    await prisma.task.create({
        data: {
            id: taskId,
            orgId,
            projectId,
            title: 'Chat governance floor',
            type: 'ADHOC',
            status: 'IN_PROGRESS',
            agentAuthorityMode: 'AUTONOMOUS',
        },
    });
    await prisma.agentSession.create({ data: { taskId, sessionKey, agentRole: 'DOER', status: 'RUNNING' } });
});

afterAll(async () => {
    await prisma.agentSession.deleteMany({ where: { sessionKey } });
    await prisma.task.deleteMany({ where: { id: taskId } });
    await prisma.project.deleteMany({ where: { id: projectId } });
    await prisma.organization.deleteMany({ where: { id: orgId } });
    await prisma.$disconnect();
});

describe('InteractiveChatGovernance reads the task status from Postgres on every call', () => {
    it('allows a write while the task is open and denies it once the task is completed', async () => {
        await setTaskStatus('IN_PROGRESS');
        const governance = new InteractiveChatGovernance(chatRegistry, 'AUTONOMOUS', { adminOperator: true, taskId });

        expect(await governance.evaluateTool(call('code_write_file'))).toEqual({ kind: 'allow' });

        await setTaskStatus('COMPLETED');

        expect(await governance.evaluateTool(call('code_write_file'))).toEqual({
            kind: 'deny',
            reason: 'Task is COMPLETED; capability code_write_file is not allowed.',
            userHint: 'The task is COMPLETED, so it can be read but not changed.',
        });
        expect(await governance.evaluateTool(call('code_read_file'))).toEqual({ kind: 'allow' });
    });

    it('asks for a resume before writes on a task put on hold', async () => {
        await setTaskStatus('ON_HOLD');
        const governance = new InteractiveChatGovernance(chatRegistry, 'AUTONOMOUS', { adminOperator: true, taskId });

        expect(await governance.evaluateTool(call('code_write_file'))).toEqual({
            kind: 'deny',
            reason: 'Task is ON_HOLD; resume it before calling code_write_file.',
            userHint: 'The task is on hold. Resume it before the agent continues.',
        });
    });

    it('does not see the task from another organization', async () => {
        await setTaskStatus('IN_PROGRESS');
        const governance = new InteractiveChatGovernance(chatRegistry, 'AUTONOMOUS', { adminOperator: true, taskId });

        expect(await governance.evaluateTool(call('code_write_file', { orgId: randomUUID() }))).toEqual({
            kind: 'deny',
            reason: 'Task not found in this organization.',
            userHint: 'The task may have been deleted or moved.',
        });
    });
});

describe('AgentGovernanceService against Postgres', () => {
    it('allows claim_task on a pending task in a running session', async () => {
        await setTaskStatus('PENDING');
        await setSessionStatus('RUNNING');

        expect(await new AgentGovernanceService().evaluateTool(call(CAPABILITY_NAMES.CLAIM_TASK))).toEqual({ kind: 'allow' });
    });

    it('allows reads and denies writes on a completed task', async () => {
        await setTaskStatus('COMPLETED');
        await setSessionStatus('RUNNING');
        const service = new AgentGovernanceService();

        expect(await service.evaluateTool(call(CAPABILITY_NAMES.LOG_EVENT))).toEqual({ kind: 'allow' });
        expect(await service.evaluateTool(call(CAPABILITY_NAMES.CLAIM_TASK))).toEqual({
            kind: 'deny',
            reason: 'Task is COMPLETED; capability claim_task is not allowed.',
            userHint: 'The task is COMPLETED, so it can be read but not changed.',
        });
    });

    it('denies a stale session everything but the recovery tools', async () => {
        await setTaskStatus('PENDING');
        await setSessionStatus('STALE');
        const service = new AgentGovernanceService();

        expect(await service.evaluateTool(call(CAPABILITY_NAMES.CLAIM_TASK))).toEqual({
            kind: 'deny',
            reason: 'Agent session is STALE.',
            userHint: 'Start a new run for this task.',
        });
        expect(await service.evaluateTool(call(CAPABILITY_NAMES.LOG_EVENT))).toEqual({ kind: 'allow' });
    });
});
