/**
 * P1.5 — End-to-end integration test
 *
 * Verifies the full stack: Doer dispatch → QUEUED (orchestrator) →
 * RUNNING (control) → claim_task → submit_task → DONE (loop).
 *
 * What is real vs mocked:
 *   Real  — AgentRunControlService, ToolCallLoopRunner, AgentGovernanceService,
 *            ToolLoopGuardrail, MockAgentProvider (scripted turns)
 *   Mocked — Prisma (DB edge), AgentEventPublisherService (Socket.io edge),
 *             LensCapabilityExecutorService (TaskService edge),
 *             TenantAgentPolicyService (vault edge)
 *
 * Acceptance criterion (from tracker P1.5):
 *   "Doer pickup → delegate → QUEUED → RUNNING → claim_task → submit_task → task status"
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AgentRunControlService } from './control/agent-run-control.service.js';
import type { AgentRunJobPayload } from './control/agent-run-control.service.js';
import { ToolCallLoopRunner } from './cognition/tool-call-loop.js';
import { MockAgentProvider } from './cognition/mock-agent-provider.js';
import { AgentGovernanceService } from './governance/agent-governance.service.js';
import type { AgentCapabilityCall, AgentCapabilityResult } from './capabilities/capability.types.js';
import type { LensCapabilityExecutorService, CapabilityExecutionContext } from './collaboration/lens-capability-executor.service.js';
import type { AgentEventPublisherService } from './collaboration/agent-event-publisher.service.js';
import type { TenantAgentPolicy } from './governance/tenant-agent-policy.service.js';
import { ANTHROPIC_PROVIDER_KEY, DEFAULT_ANTHROPIC_MODEL } from './constants.js';
import { getTaskCapabilitiesForRole } from './index.js';

vi.mock('../services/hub-entitlement.service.js', () => ({
    getHubEntitlement: vi.fn().mockResolvedValue({
        tier: 'PRO',
        hasAgenticAccess: true,
        seatLimit: 10,
        trialDaysLeft: null,
        trialExpiresAt: null,
    }),
}));

vi.mock('../lib/prisma.js', () => ({
    default: {
        agentSession: {
            findFirst: vi.fn(async () => null),
            findUnique: vi.fn(async () => ({ runtimeConfigSnapshot: null })),
            updateMany: vi.fn(async () => ({ count: 0 })),
        },
        // ExecutionPolicyService.resolveForSession runs on the module singleton.
        executionPolicyProfile: {
            findFirst: vi.fn(async () => null),
            findMany: vi.fn(async () => []),
            create: vi.fn(async () => ({})),
            update: vi.fn(async () => ({})),
            updateMany: vi.fn(async () => ({ count: 0 })),
        },
        agentEvent: {
            create: vi.fn(async () => ({})),
            findMany: vi.fn(async () => []),
        },
        // AgentRunControlService.execute resolves task type/priority for the
        // execution policy, and the loop re-reads status each turn.
        task: {
            findUnique: vi.fn(async () => ({ status: 'IN_PROGRESS', staleAt: null })),
            findFirst: vi.fn(async () => ({
                status: 'IN_PROGRESS',
                staleAt: null,
                type: 'STANDARD',
                priority: 'MEDIUM',
            })),
        },
    },
}));

// ── Event builders ────────────────────────────────────────────────────────────

const now = () => new Date().toISOString();

const toolCallEvent = (name: string, id = `tc-${name}`, input: Record<string, unknown> = { taskId: 'task-e2e-1' }) => ({
    type: 'tool_call' as const,
    toolCall: { id, name, input },
    at: now(),
});

const doneEvent = (text?: string) => ({
    type: 'done' as const,
    response: { text: text ?? null, finishReason: 'end_turn' },
    at: now(),
});

const textEvent = (text: string) => ({
    type: 'text_delta' as const,
    text,
    at: now(),
});

// ── Shared doubles ────────────────────────────────────────────────────────────

const TASK_ID = 'task-e2e-1';
const ORG_ID = 'org-e2e-1';
const SESSION_KEY = 'agent:lens-e2e:doer:task-e2e-';
const AGENT_USER_ID = 'user-agent-doer-e2e';
const AGENT_EMAIL = 'agent-doer@org-e2e.agents.lens.local';

const makePayload = (overrides: Partial<AgentRunJobPayload> = {}): AgentRunJobPayload => ({
    taskId: TASK_ID,
    orgId: ORG_ID,
    agentRole: 'DOER',
    agentUserId: AGENT_USER_ID,
    sessionKey: SESSION_KEY,
    prompt: 'Claim and submit the task.',
    capabilities: getTaskCapabilitiesForRole('DOER'),
    ...overrides,
});

const makePolicy = (overrides: Partial<TenantAgentPolicy> = {}): TenantAgentPolicy => ({
    orgId: ORG_ID,
    providerKey: ANTHROPIC_PROVIDER_KEY,
    providerConfigId: 'config-e2e',
    model: DEFAULT_ANTHROPIC_MODEL,
    modelTier: 'SONNET',
    secretReference: 'ANTHROPIC_API_KEY',
    maxToolTurns: 20,
    maxRuntimeMs: 600000,
    maxRepeatedFailures: 3,
    humanCheckpointRequired: false,
    trustReceiptRequired: false,
    anchoringFailureMode: 'queue_for_retry',
    fallbackProviderKey: null,
    allowedModels: [DEFAULT_ANTHROPIC_MODEL],
    settings: {},
    source: 'agent-provider-config',
    ...overrides,
});

const makePrisma = () => ({
    user: {
        findUnique: vi.fn().mockResolvedValue({ email: AGENT_EMAIL }),
    },
    agentSession: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findFirst: vi.fn().mockResolvedValue({
            id: 'session-db-id',
            taskId: TASK_ID,
            agentRole: 'DOER',
            status: 'RUNNING',
        }),
    },
    task: {
        findFirst: vi.fn().mockResolvedValue({
            id: TASK_ID,
            orgId: ORG_ID,
            status: 'IN_PROGRESS',
        }),
        findUnique: vi.fn().mockResolvedValue({
            id: TASK_ID,
            orgId: ORG_ID,
            status: 'IN_PROGRESS',
        }),
    },
});

const makePolicyService = (policy = makePolicy()) => ({
    resolveProviderCredentials: vi.fn().mockResolvedValue({
        providerConfig: {
            providerKey: policy.providerKey,
            model: policy.model,
            modelTier: policy.modelTier,
            enabled: true,
            secretReference: policy.secretReference,
            settings: policy.settings,
            providerConfigId: policy.providerConfigId,
        },
        apiKey: 'sk-ant-test-e2e',
        secretReference: 'ANTHROPIC_API_KEY',
        source: 'tenant-vault' as const,
        policy,
    }),
    resolvePolicy: vi.fn().mockResolvedValue(policy),
} as any);

const makePublisher = (): AgentEventPublisherService => ({
    publishStatus: vi.fn().mockResolvedValue(undefined),
    publishTextDelta: vi.fn().mockResolvedValue(undefined),
    publishThinkingDelta: vi.fn().mockResolvedValue(undefined),
    publishToolRequested: vi.fn().mockResolvedValue(undefined),
    publishToolCompleted: vi.fn().mockResolvedValue(undefined),
    publishToolBlocked: vi.fn().mockResolvedValue(undefined),
    publishGovernanceAllowed: vi.fn().mockResolvedValue(undefined),
    publishProgress: vi.fn().mockResolvedValue(undefined),
    persistCheckpointState: vi.fn().mockResolvedValue(undefined),
    publishHumanCheckpointRequired: vi.fn().mockResolvedValue(undefined),
    publishDone: vi.fn().mockResolvedValue(undefined),
    publishError: vi.fn().mockResolvedValue(undefined),
    forwardProviderEvent: vi.fn().mockResolvedValue(undefined),
    publishCompaction: vi.fn().mockResolvedValue(undefined),
    publishContextTruncated: vi.fn().mockResolvedValue(undefined),
} as unknown as AgentEventPublisherService);

const makeExecutor = (): LensCapabilityExecutorService => ({
    execute: vi.fn().mockImplementation(async (call: AgentCapabilityCall, _ctx: CapabilityExecutionContext): Promise<AgentCapabilityResult> => {
        if (call.name === 'claim_task') {
            return { ok: true, output: { taskId: call.taskId, status: 'IN_PROGRESS' }, stateChanged: true };
        }
        if (call.name === 'submit_task') {
            return { ok: true, output: { taskId: call.taskId, status: 'PENDING_REVIEW' }, stateChanged: true };
        }
        return { ok: true, output: {}, stateChanged: false };
    }),
} as unknown as LensCapabilityExecutorService);

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('End-to-end: Doer run — QUEUED → RUNNING → claim_task → submit_task → DONE', () => {
    let prisma: ReturnType<typeof makePrisma>;
    let publisher: AgentEventPublisherService;
    let executor: LensCapabilityExecutorService;

    beforeEach(() => {
        prisma = makePrisma();
        publisher = makePublisher();
        executor = makeExecutor();
    });

    it('marks session RUNNING then executes claim_task and submit_task to completion', async () => {
        // Provider: turn 1 = claim + submit tool calls; turn 2 = text summary + done
        const provider = new MockAgentProvider([], [
            [toolCallEvent('claim_task', 'tc-claim'), toolCallEvent('submit_task', 'tc-submit'), doneEvent()],
            [textEvent('Task claimed and submitted.'), doneEvent('Task claimed and submitted.')],
        ]);

        const governance = new AgentGovernanceService({ prisma: prisma as any });

        const service = new AgentRunControlService({
            prisma: prisma as any,
            policyService: makePolicyService(),
            leaseManager: { activateBySessionKey: vi.fn().mockResolvedValue(undefined) },
            runnerFactory: (_apiKey) => new ToolCallLoopRunner({
                provider,
                executor,
                publisher,
                governance,
            }),
        });

        await service.execute(makePayload());

        // ── RUNNING transition ───────────────────────────────────────────────
        expect(prisma.agentSession.updateMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: expect.objectContaining({ sessionKey: SESSION_KEY }),
                data: expect.objectContaining({
                    status: 'RUNNING',
                    promptContextHash: expect.any(String),
                }),
            }),
        );

        // ── claim_task executed first ────────────────────────────────────────
        const executeCalls = (executor.execute as ReturnType<typeof vi.fn>).mock.calls;
        expect(executeCalls).toHaveLength(2);

        const claimCall = executeCalls[0][0] as AgentCapabilityCall;
        expect(claimCall.name).toBe('claim_task');
        expect(claimCall.orgId).toBe(ORG_ID);
        expect(claimCall.taskId).toBe(TASK_ID);
        expect(claimCall.agentRole).toBe('DOER');
        expect(claimCall.sessionKey).toBe(SESSION_KEY);

        // ── submit_task executed second ──────────────────────────────────────
        const submitCall = executeCalls[1][0] as AgentCapabilityCall;
        expect(submitCall.name).toBe('submit_task');

        // ── Publisher lifecycle ──────────────────────────────────────────────
        expect(publisher.publishStatus).toHaveBeenCalledWith(
            expect.any(Object), 'RUNNING', expect.any(String),
        );
        expect(publisher.publishToolRequested).toHaveBeenCalledTimes(2);
        expect(publisher.publishToolCompleted).toHaveBeenCalledTimes(2);
        expect(publisher.publishDone).toHaveBeenCalledOnce();
        expect(publisher.publishError).not.toHaveBeenCalled();
        expect(publisher.publishToolBlocked).not.toHaveBeenCalled();
    });

    it('governance blocks an unauthorised capability mid-run without halting the loop', async () => {
        // RECEIVER role attempting DOER-only claim_task → governance blocks it
        // submit_task also in turn 1 — should still execute (governance allows it for DOER)
        // Turn 2: provider ends cleanly after receiving the blocked result
        const provider = new MockAgentProvider([], [
            [toolCallEvent('claim_task', 'tc-claim'), doneEvent()],
            [doneEvent('Acknowledged block, stopping.')],
        ]);

        // Governance with a task that has wrong role mapping: RECEIVER calling claim_task
        const receiverPrisma = {
            ...prisma,
            agentSession: {
                ...prisma.agentSession,
                findFirst: vi.fn().mockResolvedValue({
                    id: 'session-db-id',
                    taskId: TASK_ID,
                    agentRole: 'RECEIVER', // mismatched role
                    status: 'RUNNING',
                }),
            },
        };

        const governance = new AgentGovernanceService({ prisma: receiverPrisma as any });

        const service = new AgentRunControlService({
            prisma: prisma as any,
            policyService: makePolicyService(makePolicy({ maxToolTurns: 5 })),
            leaseManager: { activateBySessionKey: vi.fn().mockResolvedValue(undefined) },
            runnerFactory: (_apiKey) => new ToolCallLoopRunner({
                provider,
                executor,
                publisher,
                governance,
            }),
        });

        await service.execute(makePayload({ agentRole: 'RECEIVER' }));

        // claim_task was blocked by governance (session role mismatch)
        expect(publisher.publishToolBlocked).toHaveBeenCalledOnce();
        // Executor never called for the blocked tool
        expect(executor.execute).not.toHaveBeenCalled();
        // Loop continued and ended cleanly
        expect(publisher.publishDone).toHaveBeenCalledOnce();
        expect(publisher.publishError).not.toHaveBeenCalled();
    });

    it('guardrail halts the run when the same tool call repeats with identical inputs', async () => {
        const repeatedInput = { taskId: TASK_ID };
        // Provider keeps emitting the same claim_task call indefinitely
        const repeatingProvider = new MockAgentProvider(
            [toolCallEvent('claim_task', 'tc-repeat', repeatedInput), doneEvent()],
        );

        const governance = new AgentGovernanceService({ prisma: prisma as any });

        const service = new AgentRunControlService({
            prisma: prisma as any,
            policyService: makePolicyService(),
            leaseManager: { activateBySessionKey: vi.fn().mockResolvedValue(undefined) },
            runnerFactory: (_apiKey) => new ToolCallLoopRunner({
                provider: repeatingProvider,
                executor,
                publisher,
                governance,
                guardrail: { maxIdenticalCalls: 3, maxConsecutiveFailures: 3 },
            }),
        });

        await service.execute(makePayload());

        // Guardrail triggers evolution prompts (not publishError) — run terminates
        // without publishDone once all MAX_EVOLUTIONS are exhausted.
        const executeCalls = (executor.execute as ReturnType<typeof vi.fn>).mock.calls.length;
        expect(executeCalls).toBeGreaterThan(3); // multiple repeats before halt
        expect(publisher.publishDone).not.toHaveBeenCalled();
        expect(publisher.publishError).not.toHaveBeenCalled();
    });

    it('pre-flight failure (missing user) does not reach RUNNING or execute any capability', async () => {
        const badPrisma = {
            ...prisma,
            user: { findUnique: vi.fn().mockResolvedValue(null) },
        };

        const service = new AgentRunControlService({
            prisma: badPrisma as any,
            policyService: makePolicyService(),
            runnerFactory: vi.fn() as any,
        });

        await expect(service.execute(makePayload())).rejects.toThrow(AGENT_USER_ID);

        expect(badPrisma.agentSession.updateMany).toHaveBeenCalledWith(
            expect.objectContaining({ data: expect.objectContaining({ status: 'FAILED' }) }),
        );
        // Never reached RUNNING
        const statusValues = (badPrisma.agentSession.updateMany as ReturnType<typeof vi.fn>).mock.calls
            .map((c: any) => c[0].data?.status);
        expect(statusValues).not.toContain('RUNNING');
        expect(executor.execute).not.toHaveBeenCalled();
    });
});
