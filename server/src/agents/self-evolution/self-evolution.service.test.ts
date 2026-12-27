/**
 * SelfEvolutionService smoke tests.
 *
 * Verifies the two behaviours that changed in Phase 3:
 *   1. A successful skill_manage call emits SKILL_EVOLUTION_APPLIED in the audit trail.
 *   2. A blocked skill_manage call (system skill write) does NOT emit SKILL_EVOLUTION_APPLIED.
 *   3. A disallowed capability is blocked and does NOT propagate to the executor.
 *
 * What is real vs mocked:
 *   Real   — SelfEvolutionService, ToolCallLoopRunner (runtimeMode: 'chat'),
 *             SelfEvolutionPublisher (internal), ProgressStateMachine, HistoryManager
 *   Mocked — prisma, createAgentProvider (MockAgentProvider), discoverCapabilityHandlers,
 *             taskCapabilityRegistry (fake READ capabilities), SkillService,
 *             LensCapabilityExecutorService
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SelfEvolutionService } from './self-evolution.service.js';
import { MockAgentProvider } from '../cognition/mock-agent-provider.js';
import type { AgentCapability } from '../capabilities/capability.types.js';

// ── Static mocks ──────────────────────────────────────────────────────────────

// vi.hoisted ensures mockPrisma is available when vi.mock() factory runs
// (vi.mock is hoisted to the top of the file before variable declarations).
const mockPrisma = vi.hoisted(() => ({
    agentEvent: {
        findFirst: vi.fn(),
        findMany: vi.fn(),
        create: vi.fn(),
    },
    agentSession: {
        findFirst: vi.fn(),
    },
}));
vi.mock('../../lib/prisma.js', () => ({ default: mockPrisma }));

let mockProvider: MockAgentProvider;
vi.mock('../providers/provider.factory.js', () => ({
    createAgentProvider: (..._args: unknown[]) => mockProvider,
}));

vi.mock('../capabilities/handler-discovery.js', () => ({
    discoverCapabilityHandlers: vi.fn().mockResolvedValue(undefined),
}));

const mockExecute = vi.fn();
vi.mock('../collaboration/lens-capability-executor.service.js', () => ({
    LensCapabilityExecutorService: class {
        execute = mockExecute;
    },
}));

const skillsListCap: AgentCapability = {
    name: 'skills_list',
    description: 'List skills',
    inputSchema: { type: 'object', properties: {} },
    allowedRoles: ['DOER'],
    idempotent: true,
    mutatesTask: false,
    riskLevel: 'READ',
    toolset: 'skills',
};
const skillViewCap: AgentCapability = {
    name: 'skill_view',
    description: 'View skill',
    inputSchema: { type: 'object', properties: {} },
    allowedRoles: ['DOER'],
    idempotent: true,
    mutatesTask: false,
    riskLevel: 'READ',
    toolset: 'skills',
};
const skillManageCap: AgentCapability = {
    name: 'skill_manage',
    description: 'Manage skill',
    inputSchema: { type: 'object', properties: {} },
    allowedRoles: ['DOER'],
    idempotent: false,
    mutatesTask: false,
    riskLevel: 'WRITE',
    toolset: 'skills',
};

vi.mock('../capabilities/capability.registry.js', () => ({
    taskCapabilityRegistry: {
        get: (name: string) => {
            const caps: Record<string, AgentCapability> = {
                skills_list: skillsListCap,
                skill_view: skillViewCap,
                skill_manage: skillManageCap,
            };
            return caps[name] ?? null;
        },
        getHandler: () => null,
    },
    discoverCapabilityHandlers: vi.fn(),
}));

vi.mock('../../services/skill.service.js', () => ({
    SkillService: {
        isAgentOwnedSkill: vi.fn().mockReturnValue(true),
    },
}));

// ── Event helpers ─────────────────────────────────────────────────────────────

const now = () => new Date().toISOString();
const doneEvent = () => ({ type: 'done' as const, response: { text: null, finishReason: 'end_turn' }, at: now() });
const toolCallEvent = (name: string, id: string, input: Record<string, unknown>) => ({
    type: 'tool_call' as const,
    toolCall: { id, name, input },
    at: now(),
});

// ── Config ────────────────────────────────────────────────────────────────────

const BASE_CONFIG = {
    orgId: 'org-test',
    userId: 'user-agent',
    userEmail: 'agent@test.lens.local',
    taskId: 'task-test',
    parentSessionKey: 'session:parent:key',
    providerKey: 'anthropic',
    apiKey: 'sk-test',
    model: 'claude-sonnet-4-6',
    settings: {},
    transcript: [],
};

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('SelfEvolutionService', () => {
    let service: SelfEvolutionService;

    beforeEach(() => {
        vi.clearAllMocks();
        service = new SelfEvolutionService();

        // Default: no recent run (rate limit passes), parent session exists.
        // The runner's cross-pod cancellation check queries for status='CANCELLED' — must return null.
        // emitEvolutionEvent queries by sessionKey (no status filter) — must return { id }.
        mockPrisma.agentEvent.findFirst.mockResolvedValue(null);
        // pollOperatorMessages queries operator NOTE events each tool turn.
        mockPrisma.agentEvent.findMany.mockResolvedValue([]);
        mockPrisma.agentSession.findFirst.mockImplementation(async (args: any) => {
            if (args?.where?.status === 'CANCELLED') return null;
            return { id: 'parent-session-db-id' };
        });
        mockPrisma.agentEvent.create.mockResolvedValue({});
    });

    it('emits SKILL_EVOLUTION_APPLIED after a successful skill_manage create call', async () => {
        // Provider: 1 turn — call skill_manage, then done
        mockProvider = new MockAgentProvider([], [
            [toolCallEvent('skill_manage', 'tc-manage-1', { action: 'create', name: 'my-new-skill', body: '---\nname: my-new-skill\n---\n' }), doneEvent()],
            [doneEvent()],
        ]);
        mockExecute.mockResolvedValue({ ok: true, output: { created: true } });

        // runBackgroundSkillReview is fire-and-forget; await the internal promise
        const reviewPromise = (service as any).runSkillReview(BASE_CONFIG);
        await reviewPromise;

        expect(mockPrisma.agentEvent.create).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    eventType: 'SKILL_EVOLUTION_APPLIED',
                    payload: expect.objectContaining({
                        action: 'create',
                        skillName: 'my-new-skill',
                        orgId: BASE_CONFIG.orgId,
                    }),
                }),
            }),
        );
    });

    it('does NOT emit SKILL_EVOLUTION_APPLIED when skill_manage is blocked (system skill)', async () => {
        const { SkillService } = await import('../../services/skill.service.js');
        (SkillService.isAgentOwnedSkill as ReturnType<typeof vi.fn>).mockReturnValue(false);

        mockProvider = new MockAgentProvider([], [
            [toolCallEvent('skill_manage', 'tc-manage-2', { action: 'edit', name: 'system-skill' }), doneEvent()],
            [doneEvent()],
        ]);
        mockExecute.mockResolvedValue({ ok: true, output: {} });

        await (service as any).runSkillReview(BASE_CONFIG);

        expect(mockPrisma.agentEvent.create).not.toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({ eventType: 'SKILL_EVOLUTION_APPLIED' }),
            }),
        );
    });

    it('does NOT call executor for disallowed capabilities', async () => {
        // Provider tries to call a capability not in the allowlist
        mockProvider = new MockAgentProvider([], [
            [toolCallEvent('code_run_script', 'tc-bad', { script: 'rm -rf /' }), doneEvent()],
            [doneEvent()],
        ]);

        await (service as any).runSkillReview(BASE_CONFIG);

        expect(mockExecute).not.toHaveBeenCalled();
    });

    it('skips the review when rate-limited (recent SKILL_EVOLUTION_APPLIED within 30 min)', async () => {
        mockPrisma.agentEvent.findFirst.mockResolvedValue({ id: 'recent-run' });

        await (service as any).runSkillReview(BASE_CONFIG);

        expect(mockExecute).not.toHaveBeenCalled();
        expect(mockPrisma.agentEvent.create).not.toHaveBeenCalled();
    });
});
