import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@prisma/client';

import type { AgentCapability, AgentCapabilityCall, AgentCapabilityResult } from '../capabilities/capability.types.js';
import { PrismaAgentActionJournal } from '../cognition/agent-action-journal.service.js';

const db = new PrismaClient();
const sessionKeys: string[] = [];
let orgId: string;
let projectId: string;
let taskId: string;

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

const externalWriteCapability: AgentCapability = {
    name: 'code_write_file',
    description: 'Write a file.',
    inputSchema: { type: 'object', properties: {} },
    allowedRoles: ['DOER'],
    idempotent: false,
    mutatesTask: false,
    riskLevel: 'WRITE',
    toolset: 'coding',
};

beforeAll(async () => {
    orgId = randomUUID();
    projectId = randomUUID();
    taskId = randomUUID();
    await db.organization.create({ data: { id: orgId, name: `Action Journal Test ${orgId.slice(0, 8)}` } });
    await db.project.create({ data: { id: projectId, orgId, name: 'Action Journal Test Project' } });
    await db.task.create({
        data: { id: taskId, orgId, projectId, title: 'Action journal durability', type: 'ADHOC', status: 'PENDING' },
    });
});

afterAll(async () => {
    await db.agentSession.deleteMany({ where: { sessionKey: { in: sessionKeys } } });
    await db.task.deleteMany({ where: { id: taskId } });
    await db.project.deleteMany({ where: { id: projectId } });
    await db.organization.deleteMany({ where: { id: orgId } });
    await db.$disconnect();
});

const createCall = async (toolCallId: string, input: Record<string, unknown>): Promise<AgentCapabilityCall> => {
    const sessionKey = randomUUID();
    sessionKeys.push(sessionKey);
    await db.agentSession.create({
        data: { taskId, sessionKey, agentRole: 'DOER', status: 'RUNNING' },
    });
    return {
        id: toolCallId,
        name: capability.name,
        input,
        orgId,
        taskId,
        agentRole: 'DOER',
        sessionKey,
        workspaceRootId: 'workspace',
    };
};

describe('PrismaAgentActionJournal against live Postgres', () => {
    it('replays an atomically committed result without opening another action', async () => {
        const journal = new PrismaAgentActionJournal();
        const call = await createCall('tool-commit', { taskId, evidence: 'complete' });
        const started = await journal.begin(call, capability);
        expect(started.execute).toBe(true);
        if (!started.execute) throw new Error('Expected a new durable action.');
        const result: AgentCapabilityResult = {
            ok: true,
            output: { taskId, status: 'PENDING_REVIEW' },
            stateChanged: true,
        };

        await journal.commit(started.actionId, result);
        const replay = await journal.begin(call, capability);

        expect(replay).toEqual({ execute: false, actionId: started.actionId, result });
        expect(await db.agentAction.count({ where: { sessionKey: call.sessionKey! } })).toBe(1);
    });

    it('converts an interrupted non-idempotent mutation into OUTCOME_UNKNOWN across sessions', async () => {
        const journal = new PrismaAgentActionJournal();
        const input = { taskId, evidence: 'uncertain' };
        const firstCall = await createCall('tool-interrupted', input);
        const first = await journal.begin(firstCall, capability);
        expect(first.execute).toBe(true);
        if (!first.execute) throw new Error('Expected a new durable action.');
        const secondCall = await createCall('tool-recovered', input);

        const recovered = await journal.begin(secondCall, capability);

        expect(recovered.execute).toBe(false);
        if (recovered.execute) throw new Error('Expected an outcome-unknown decision.');
        expect(recovered.result.error?.code).toBe('ACTION_OUTCOME_UNKNOWN');
        expect(await db.agentAction.findUnique({ where: { id: first.actionId } })).toMatchObject({
            status: 'OUTCOME_UNKNOWN',
        });
        expect(await db.agentAction.count({ where: { sessionKey: secondCall.sessionKey! } })).toBe(0);
    });

    it('does not replay an interrupted non-idempotent external write across sessions', async () => {
        const journal = new PrismaAgentActionJournal();
        const input = { filePath: 'reports/risk.md', content: 'durable result' };
        const firstCall = await createCall('external-write-interrupted', input);
        firstCall.name = externalWriteCapability.name;
        const first = await journal.begin(firstCall, externalWriteCapability);
        expect(first.execute).toBe(true);
        if (!first.execute) throw new Error('Expected the initial external write to start.');

        const recoveredCall = await createCall('external-write-recovered', input);
        recoveredCall.name = externalWriteCapability.name;
        const recovered = await journal.begin(recoveredCall, externalWriteCapability);

        expect(recovered.execute).toBe(false);
        if (recovered.execute) throw new Error('Interrupted external write was scheduled twice.');
        expect(recovered.result.error?.code).toBe('ACTION_OUTCOME_UNKNOWN');
        expect(await db.agentAction.count({
            where: { taskId, capabilityName: externalWriteCapability.name, inputHash: { not: '' } },
        })).toBe(1);
    });
});
