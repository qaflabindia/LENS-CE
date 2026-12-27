import { randomUUID } from 'node:crypto';
import type { AgentSessionStatus } from '@prisma/client';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import prisma from '../../lib/prisma.js';
import {
    AgentChatAdmissionService,
    type ChatEntry,
    type ChatEntryRequest,
} from '../../services/agent-chat-admission.service.js';
import { AgentSessionService } from '../../services/agent-session.service.js';
import { CapabilityRegistry } from '../capabilities/capability.registry.js';
import type { AgentCapability, AgentCapabilityResult } from '../capabilities/capability.types.js';
import type { LensCapabilityExecutorService } from '../collaboration/lens-capability-executor.service.js';
import type { AgentEventPublisherService } from '../collaboration/agent-event-publisher.service.js';
import type { AgentProvider } from '../cognition/agent-provider.js';
import { ToolCallLoopRunner } from '../cognition/tool-call-loop.js';
import { resolveAuthorityMode } from '../governance/authority-mode.js';
import { InteractiveChatGovernance } from '../governance/interactive-chat-governance.js';
import type { AgentRunInput, ConversationMessage } from '../types.js';

const orgId = randomUUID();
const projectId = randomUUID();
const taskId = randomUUID();
const personId = randomUUID();
const otherPersonId = randomUUID();

const chatKey = (userId: string, run = 'unbound') => `chat:${userId}:${taskId}:run:${run}`;
const autopilotKey = () => `task:${taskId}:doer:${randomUUID()}`;

const openSession = (sessionKey: string, status: AgentSessionStatus = 'RUNNING', startedAt = new Date()) =>
    prisma.agentSession.create({ data: { taskId, sessionKey, agentRole: 'DOER', status, startedAt } });

const sessionRow = (sessionKey: string) =>
    prisma.agentSession.findUnique({ where: { sessionKey }, select: { status: true, errorMessage: true } });

const entryRequest = (overrides: Partial<ChatEntryRequest> = {}): ChatEntryRequest => ({
    orgId,
    userId: personId,
    taskId,
    sessionKey: chatKey(personId),
    message: 'Check the March totals.',
    takeOver: false,
    readOnly: false,
    ...overrides,
});

const started = (entry: ChatEntry) => {
    if (entry.kind !== 'start') throw new Error(`Expected the chat to start, got ${entry.kind}.`);
    return entry.run;
};

const clearSessions = async () => {
    const sessions = await prisma.agentSession.findMany({ where: { taskId }, select: { id: true } });
    const sessionIds = sessions.map((session) => session.id);
    await prisma.agentEvent.deleteMany({ where: { agentSessionId: { in: sessionIds } } });
    await prisma.agentSession.deleteMany({ where: { id: { in: sessionIds } } });
};

beforeAll(async () => {
    await prisma.organization.create({ data: { id: orgId, name: `Chat Admission Test ${orgId.slice(0, 8)}` } });
    await prisma.user.createMany({
        data: [
            { id: personId, orgId, email: `doer-${personId}@lens.test`, passwordHash: 'unused', firstName: 'Ana', lastName: 'Doer', role: 'DOER' },
            { id: otherPersonId, orgId, email: `reviewer-${otherPersonId}@lens.test`, passwordHash: 'unused', firstName: 'Bo', lastName: 'Reviewer', role: 'REVIEWER' },
        ],
    });
    await prisma.project.create({ data: { id: projectId, orgId, name: 'Chat Admission Test Project' } });
    await prisma.task.create({
        data: {
            id: taskId,
            orgId,
            projectId,
            title: 'Chat admission',
            type: 'ADHOC',
            status: 'IN_PROGRESS',
            agentAuthorityMode: 'SUPERVISED',
        },
    });
});

beforeEach(clearSessions);

afterAll(async () => {
    await clearSessions();
    await prisma.auditLog.deleteMany({ where: { userId: { in: [personId, otherPersonId] } } });
    await prisma.task.deleteMany({ where: { id: taskId } });
    await prisma.project.deleteMany({ where: { id: projectId } });
    await prisma.user.deleteMany({ where: { id: { in: [personId, otherPersonId] } } });
    await prisma.organization.deleteMany({ where: { id: orgId } });
    await prisma.$disconnect();
});

describe('Agent chat admission against Postgres', () => {
    it("asks before taking a task from another person's chat", async () => {
        const theirs = await openSession(chatKey(otherPersonId), 'RUNNING', new Date('2026-11-07T08:00:00.000Z'));

        const entry = await new AgentChatAdmissionService().enter(entryRequest());

        expect(entry).toEqual({
            kind: 'takeover_required',
            holders: [{ kind: 'chat', name: 'Bo Reviewer', since: '2026-11-07T08:00:00.000Z' }],
        });
        expect((await sessionRow(theirs.sessionKey))?.status).toBe('RUNNING');
    });

    it('asks before taking a task from an auto-pilot run', async () => {
        await openSession(autopilotKey(), 'WAITING_FOR_TOOL', new Date('2026-11-07T07:30:00.000Z'));

        const entry = await new AgentChatAdmissionService().enter(entryRequest());

        expect(entry).toEqual({
            kind: 'takeover_required',
            holders: [{ kind: 'autopilot', name: null, since: '2026-11-07T07:30:00.000Z' }],
        });
    });

    it("replaces the person's own earlier chat without asking", async () => {
        const earlier = await openSession(chatKey(personId, 'run-earlier'));

        const run = started(await new AgentChatAdmissionService().enter(entryRequest()));
        run.release();

        expect(await sessionRow(earlier.sessionKey)).toEqual({
            status: 'CANCELLED',
            errorMessage: 'Replaced by a newer chat from the same person.',
        });
    });

    it('cancels the other chats and auto-pilot runs when the person takes over', async () => {
        const admission = new AgentChatAdmissionService();
        const theirRun = started(await admission.enter(entryRequest({ userId: otherPersonId, sessionKey: chatKey(otherPersonId) })));
        await openSession(chatKey(otherPersonId));
        const autopilot = await openSession(autopilotKey(), 'QUEUED');

        const run = started(await admission.enter(entryRequest({ takeOver: true })));
        run.release();
        theirRun.release();

        expect(theirRun.abort.signal.aborted).toBe(true);
        expect(theirRun.abort.signal.reason).toBe('TAKEN_OVER');
        expect(await sessionRow(chatKey(otherPersonId))).toEqual({
            status: 'CANCELLED',
            errorMessage: 'Taken over from the agent chat.',
        });
        expect((await sessionRow(autopilot.sessionKey))?.status).toBe('CANCELLED');
    });

    it('starts a Manual chat beside the others without asking or cancelling them', async () => {
        const theirs = await openSession(chatKey(otherPersonId));

        const run = started(await new AgentChatAdmissionService().enter(entryRequest({ readOnly: true })));
        run.release();

        expect((await sessionRow(theirs.sessionKey))?.status).toBe('RUNNING');
    });

    it('does not count sessions that are waiting for a person or have ended', async () => {
        await openSession(chatKey(otherPersonId), 'BLOCKED');
        await openSession(autopilotKey(), 'COMPLETED');
        await openSession(autopilotKey(), 'CANCELLED');

        const run = started(await new AgentChatAdmissionService().enter(entryRequest()));
        run.release();
    });

    it('steers a working chat and holds an approval answer until the chat stops', async () => {
        const admission = new AgentChatAdmissionService();
        const run = started(await admission.enter(entryRequest()));

        expect(await admission.enter(entryRequest({ message: 'Use the March file.' }))).toEqual({ kind: 'steered' });
        expect(await admission.enter(entryRequest({ message: null }))).toEqual({ kind: 'busy' });
        expect(await run.steering.drain()).toEqual(['Use the March file.']);

        const unread = await run.close();
        const next = admission.enter(entryRequest({ message: 'And April.' }));
        run.release();
        const nextRun = started(await next);
        nextRun.release();

        expect(unread).toEqual([]);
        expect(nextRun).not.toBe(run);
    });

    it("reads console messages sent to the chat's session after the chat started", async () => {
        const session = await openSession(chatKey(personId));
        await prisma.agentEvent.create({
            data: {
                agentSessionId: session.id,
                eventType: 'NOTE',
                payload: { kind: 'operator_message', message: 'An earlier note.' },
            },
        });
        const run = started(await new AgentChatAdmissionService().enter(entryRequest()));

        await AgentSessionService.sendOperatorMessage(orgId, session.id, otherPersonId, 'Use the March file.');
        await prisma.agentEvent.create({
            data: {
                agentSessionId: session.id,
                eventType: 'NOTE',
                payload: { kind: 'approval_decision', outcome: 'approved' },
            },
        });

        expect(await run.steering.drain()).toEqual([
            '[OPERATOR EVENT] Sent from the Command Center console:\nUse the March file.',
        ]);
        expect(await run.steering.drain()).toEqual([]);
        run.release();
    });
});

describe('A Supervised approval answered after the task changed mode', () => {
    const completeStep: AgentCapability = {
        name: 'complete_step',
        description: 'Complete the active workflow step.',
        inputSchema: { type: 'object', properties: {} },
        allowedRoles: ['DOER'],
        idempotent: false,
        mutatesTask: true,
        riskLevel: 'WRITE',
        toolset: 'task',
    };
    const registry = new CapabilityRegistry([completeStep]);

    const governanceForTaskNow = async () => {
        const task = await prisma.task.findFirstOrThrow({ where: { id: taskId, orgId }, select: { agentAuthorityMode: true } });
        return new InteractiveChatGovernance(registry, resolveAuthorityMode(task.agentAuthorityMode), { taskId });
    };

    const publisher = () => new Proxy({}, {
        get: (target: Record<string, unknown>, method: string) => {
            target[method] ??= vi.fn().mockResolvedValue(undefined);
            return target[method];
        },
    }) as unknown as AgentEventPublisherService;

    const input = (overrides: Partial<AgentRunInput> = {}): AgentRunInput => ({
        runId: 'run-1',
        orgId,
        taskId,
        agentRole: 'DOER',
        sessionKey: chatKey(personId),
        prompt: 'Complete the step.',
        messages: [{ role: 'user', content: [{ type: 'text', text: 'Complete the step.' }] }],
        capabilities: [completeStep],
        providerConfig: { providerKey: 'mock', model: 'mock-model' },
        ...overrides,
    });

    const ctx = {
        agentUserId: personId,
        agentEmail: 'doer@lens.test',
        agentDid: 'did:key:test-person',
        orgId,
        taskId,
        agentRole: 'DOER' as const,
        sessionKey: chatKey(personId),
        anchoringFailureMode: 'queue_for_retry' as const,
    };

    it('checks the call against the task as it is now and does not run it in Manual mode', async () => {
        await prisma.task.update({ where: { id: taskId }, data: { agentAuthorityMode: 'SUPERVISED' } });
        const executor = {
            execute: vi.fn(async (): Promise<AgentCapabilityResult> => ({ ok: true, output: {}, stateChanged: true })),
        } as unknown as LensCapabilityExecutorService;
        const asking = {
            run: vi.fn(async function* () {
                yield { type: 'tool_call' as const, toolCall: { id: 'tc-complete', name: 'complete_step', input: {} }, at: new Date().toISOString() };
                yield { type: 'done' as const, response: { text: null, finishReason: 'tool_use' }, at: new Date().toISOString() };
            }),
        } as unknown as AgentProvider;
        const paused = new ToolCallLoopRunner({
            provider: asking,
            executor,
            publisher: publisher(),
            governance: await governanceForTaskNow(),
            runtimeMode: 'chat',
            lazyToolLoading: false,
        });
        await paused.run(input(), ctx);
        expect(paused.getFinalProgressState()?.pendingApproval?.toolCallId).toBe('tc-complete');

        await prisma.task.update({ where: { id: taskId }, data: { agentAuthorityMode: 'DEFAULT' } });
        const seen: ConversationMessage[][] = [];
        const replying = {
            run: vi.fn(async function* (runInput: AgentRunInput) {
                seen.push(structuredClone(runInput.messages ?? []));
                yield { type: 'done' as const, response: { text: 'The task is in Manual mode now.', finishReason: 'end_turn' }, at: new Date().toISOString() };
            }),
        } as unknown as AgentProvider;
        const resumedPublisher = publisher();
        const resumed = new ToolCallLoopRunner({
            provider: replying,
            executor,
            publisher: resumedPublisher,
            governance: await governanceForTaskNow(),
            runtimeMode: 'chat',
            lazyToolLoading: false,
        });
        await resumed.run(input({
            messages: paused.getFinalHistory(),
            metadata: { progressState: paused.getFinalProgressState() },
            approval: { toolCallId: 'tc-complete', decision: 'approve', scope: 'once' },
        }), ctx);

        expect(executor.execute).not.toHaveBeenCalled();
        expect(resumedPublisher.publishToolBlocked).toHaveBeenCalledWith(
            expect.any(Object),
            'tc-complete',
            'complete_step',
            'This task is in Manual mode, so the agent is a read-only assistant and cannot run complete_step.',
        );
        expect(seen[0]?.at(-1)?.content).toEqual([
            expect.objectContaining({ toolCallId: 'tc-complete', isError: true }),
        ]);
    });
});
