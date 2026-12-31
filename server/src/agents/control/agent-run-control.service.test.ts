/**
 * Phase 8.1 acceptance tests — AgentRunControlService
 *
 * Acceptance criterion: "Control service resolves credentials, wires the loop,
 * and propagates failures to AgentSession."
 *
 * No real database, no Anthropic API, no Socket.io.
 */

import { describe, it, expect, vi } from 'vitest';
import { AgentRunControlService } from './agent-run-control.service.js';
import type { AgentRunJobPayload } from './agent-run-control.service.js';
import type { ToolCallLoopRunner } from '../cognition/tool-call-loop.js';
import type { TenantAgentPolicy } from '../governance/tenant-agent-policy.service.js';
import { ANTHROPIC_PROVIDER_KEY, DEFAULT_ANTHROPIC_MODEL } from '../constants.js';

vi.mock('../../services/hub-entitlement.service.js', () => ({
    getHubEntitlement: vi.fn().mockResolvedValue({
        tier: 'PRO',
        hasAgenticAccess: true,
        seatLimit: 10,
        trialDaysLeft: null,
        trialExpiresAt: null,
    }),
}));

vi.mock('../../services/provider-usage.service.js', () => ({
    ProviderUsageService: {
        assertPersonaBudgetAvailable: vi.fn().mockResolvedValue(undefined),
        getBudgetSnapshot: vi.fn().mockResolvedValue({
            dailyBudgetUsd: 100,
            sessionBudgetUsd: 20,
            dailySpendUsd: 0,
            sessionSpendUsd: 0,
            dailyRemainingUsd: 100,
            sessionRemainingUsd: 20,
            exceeded: false,
            nearLimit: false,
        }),
    },
}));

vi.mock('../../services/execution-policy.service.js', () => ({
    ExecutionPolicyService: {
        resolveForSession: vi.fn().mockResolvedValue({}),
        buildPromptBlock: vi.fn().mockReturnValue(''),
    },
}));

// ── Shared helpers ────────────────────────────────────────────────────────────

const makePayload = (overrides: Partial<AgentRunJobPayload> = {}): AgentRunJobPayload => ({
    taskId: 'task-1',
    orgId: 'org-1',
    agentRole: 'DOER',
    agentUserId: 'user-agent-doer-1',
    sessionKey: 'session-key-1',
    prompt: 'Claim and complete the task.',
    capabilities: [],
    ...overrides,
});

const makePolicy = (overrides: Partial<TenantAgentPolicy> = {}): TenantAgentPolicy => ({
    orgId: 'org-1',
    providerKey: ANTHROPIC_PROVIDER_KEY,
    providerConfigId: 'config-1',
    model: DEFAULT_ANTHROPIC_MODEL,
    modelTier: 'SONNET',
    secretReference: 'ANTHROPIC_API_KEY',
    maxToolTurns: 20,
    maxRuntimeMs: 600000,
    maxRepeatedFailures: 3,
    humanCheckpointRequired: false,
    trustReceiptRequired: true,
    anchoringFailureMode: 'queue_for_retry',
    fallbackProviderKey: null,
    allowedModels: [DEFAULT_ANTHROPIC_MODEL],
    settings: {},
    source: 'agent-provider-config',
    ...overrides,
});

const makePrisma = (userEmail = 'agent-doer@org-1.agents.lens.local') => ({
    user: {
        findUnique: vi.fn().mockResolvedValue(userEmail ? { email: userEmail } : null),
    },
    agentSession: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    task: {
        findFirst: vi.fn().mockResolvedValue({ type: 'ADHOC', priority: 'MEDIUM' }),
    },
});

const makePolicyService = (policy: TenantAgentPolicy | null = makePolicy()) => ({
    resolveProviderCredentials: vi.fn().mockResolvedValue(
        policy
            ? {
                providerConfig: {
                    providerKey: policy.providerKey,
                    model: policy.model,
                    modelTier: policy.modelTier,
                    enabled: true,
                    secretReference: policy.secretReference,
                    settings: policy.settings,
                    providerConfigId: policy.providerConfigId,
                },
                apiKey: 'sk-ant-test',
                secretReference: 'ANTHROPIC_API_KEY',
                source: 'tenant-vault' as const,
                policy,
            }
            : (() => { throw new Error('No provider config found.'); })(),
    ),
    resolvePolicy: vi.fn().mockResolvedValue(policy ?? (() => { throw new Error('not found'); })()),
    resolveFallbackProviderKey: vi.fn().mockResolvedValue(null),
} as any);

const makeLeaseManager = () => ({
    activateBySessionKey: vi.fn().mockResolvedValue(undefined),
});

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('AgentRunControlService', () => {
    describe('happy path', () => {
        it('resolves credentials, marks session RUNNING, and invokes the loop', async () => {
            const runnerRun = vi.fn().mockResolvedValue(undefined);
            const mockRunner = { run: runnerRun } as unknown as ToolCallLoopRunner;
            const runnerFactory = vi.fn().mockReturnValue(mockRunner);

            const prisma = makePrisma();
            const policyService = makePolicyService();

            const service = new AgentRunControlService({
                prisma,
                policyService,
                runnerFactory,
                leaseManager: makeLeaseManager(),
            });

            await service.execute(makePayload());

            // Credentials resolved
            expect(policyService.resolveProviderCredentials).toHaveBeenCalledWith({
                orgId: 'org-1',
                agentRole: 'DOER',
                providerKey: undefined,
                requestedModel: undefined,
            });

            // Runner factory called with (apiKey, providerKey, settings, compressor)
            expect(runnerFactory).toHaveBeenCalledWith('sk-ant-test', expect.any(String), expect.anything(), null);

            // Session marked RUNNING before loop (where clause now also guards CANCELLED/STALE)
            expect(prisma.agentSession.updateMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    where: expect.objectContaining({ sessionKey: 'session-key-1' }),
                    data: expect.objectContaining({
                        status: 'RUNNING',
                        promptContextHash: expect.any(String),
                        modelId: DEFAULT_ANTHROPIC_MODEL,
                    }),
                }),
            );

            // Loop called with correct input and context
            expect(runnerRun).toHaveBeenCalledOnce();
            const [input, ctx] = runnerRun.mock.calls[0];
            expect(input.taskId).toBe('task-1');
            expect(input.orgId).toBe('org-1');
            expect(input.agentRole).toBe('DOER');
            expect(input.sessionKey).toBe('session-key-1');
            expect(input.maxToolTurns).toBe(20); // from policy
            expect(ctx.agentEmail).toBe('agent-doer@org-1.agents.lens.local');
            expect(ctx.agentUserId).toBe('user-agent-doer-1');
        });

        it('generates a runId when the payload omits one', async () => {
            const runnerRun = vi.fn().mockResolvedValue(undefined);
            const service = new AgentRunControlService({
                prisma: makePrisma(),
                policyService: makePolicyService(),
                runnerFactory: vi.fn().mockReturnValue({ run: runnerRun }),
                leaseManager: makeLeaseManager(),
            });

            await service.execute(makePayload({ runId: null }));

            const [input] = runnerRun.mock.calls[0];
            expect(typeof input.runId).toBe('string');
            expect(input.runId.length).toBeGreaterThan(0);
        });

        it('passes maxToolTurns from the resolved policy into AgentRunInput', async () => {
            const runnerRun = vi.fn().mockResolvedValue(undefined);
            const policy = makePolicy({ maxToolTurns: 10 }); // REVIEWER default

            const service = new AgentRunControlService({
                prisma: makePrisma(),
                policyService: makePolicyService(policy),
                runnerFactory: vi.fn().mockReturnValue({ run: runnerRun }),
                leaseManager: makeLeaseManager(),
            });

            await service.execute(makePayload({ agentRole: 'REVIEWER' }));

            const [input] = runnerRun.mock.calls[0];
            expect(input.maxToolTurns).toBe(10);
        });
    });

    describe('pre-flight failures', () => {
        it('marks session FAILED and throws when the agent user is not found', async () => {
            const prisma = makePrisma(); // user returns null
            prisma.user.findUnique = vi.fn().mockResolvedValue(null);
            const policyService = makePolicyService();

            const service = new AgentRunControlService({
                prisma,
                policyService,
                runnerFactory: vi.fn(),
            });

            await expect(service.execute(makePayload())).rejects.toThrow(
                'Agent user user-agent-doer-1 not found.',
            );

            // Session must be failed before the error propagates
            expect(prisma.agentSession.updateMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({ status: 'FAILED' }),
                }),
            );
        });

        it('marks session FAILED and re-throws when provider credentials are unavailable', async () => {
            const prisma = makePrisma();
            const policyService = {
                resolveProviderCredentials: vi.fn().mockRejectedValue(
                    new Error('Provider secret "ANTHROPIC_API_KEY" is not configured for this organization.'),
                ),
                resolveFallbackProviderKey: vi.fn().mockResolvedValue(null),
            } as any;

            const service = new AgentRunControlService({
                prisma,
                policyService,
                runnerFactory: vi.fn(),
            });

            await expect(service.execute(makePayload())).rejects.toThrow(
                'not configured for this organization',
            );

            expect(prisma.agentSession.updateMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({
                        status: 'FAILED',
                        errorMessage: expect.stringContaining('not configured'),
                    }),
                }),
            );
        });

        it('does not mark RUNNING if pre-flight fails', async () => {
            const prisma = makePrisma();
            prisma.user.findUnique = vi.fn().mockResolvedValue(null);

            const service = new AgentRunControlService({
                prisma,
                policyService: makePolicyService(),
                runnerFactory: vi.fn(),
            });

            await expect(service.execute(makePayload())).rejects.toThrow();

            // Only one updateMany call (the FAILED one — not RUNNING)
            const calls = (prisma.agentSession.updateMany as ReturnType<typeof vi.fn>).mock.calls;
            const statusValues = calls.map((c: any) => c[0].data?.status);
            expect(statusValues).not.toContain('RUNNING');
            expect(statusValues).toContain('FAILED');
        });

        it('marks session FAILED and throws when organization does not have agentic access', async () => {
            const { getHubEntitlement } = await import('../../services/hub-entitlement.service.js');
            vi.mocked(getHubEntitlement).mockResolvedValueOnce({
                tier: 'TRIAL_EXPIRED',
                hasAgenticAccess: false,
                seatLimit: 1,
                trialDaysLeft: 0,
                trialExpiresAt: new Date(),
            });

            const prisma = makePrisma();
            const service = new AgentRunControlService({
                prisma,
                policyService: makePolicyService(),
                runnerFactory: vi.fn(),
            });

            await expect(service.execute(makePayload())).rejects.toThrow('does not have agentic access');
            expect(prisma.agentSession.updateMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({
                        status: 'FAILED',
                        errorMessage: expect.stringContaining('does not have agentic access'),
                    }),
                }),
            );
        });

        it('marks session FAILED and throws when persona budget is exceeded', async () => {
            const { ProviderUsageService } = await import('../../services/provider-usage.service.js');
            vi.mocked(ProviderUsageService.assertPersonaBudgetAvailable).mockRejectedValueOnce(
                new Error('Persona budget exceeded: $50.0000 / $25.0000'),
            );

            const prisma = makePrisma();
            const service = new AgentRunControlService({
                prisma,
                policyService: makePolicyService(),
                runnerFactory: vi.fn(),
            });

            await expect(service.execute(makePayload({ personaId: 'persona-123' }))).rejects.toThrow(
                'Persona budget exceeded',
            );
            expect(prisma.agentSession.updateMany).toHaveBeenCalledWith(
                expect.objectContaining({
                    data: expect.objectContaining({
                        status: 'FAILED',
                        errorMessage: expect.stringContaining('Persona budget exceeded'),
                    }),
                }),
            );
        });
    });
});
