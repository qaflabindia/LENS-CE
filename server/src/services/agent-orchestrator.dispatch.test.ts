import { describe, expect, it, vi } from 'vitest';

const createSession = vi.hoisted(() => vi.fn(async (_args: { data: Record<string, unknown> }) => ({
    id: 'db-session-1',
    workspaceRootId: null,
})));

vi.mock('../lib/prisma.js', () => ({
    default: {
        user: { findUnique: vi.fn(async () => ({ did: 'did:test:agent' })) },
        agentSession: { count: vi.fn(async () => 0), create: createSession },
        agentEvent: { create: vi.fn(async () => ({})) },
    },
}));
vi.mock('../lib/socket.js', () => ({ emitToOrganization: vi.fn() }));
vi.mock('./queue.service.js', () => ({ QueueService: { addAgentTask: vi.fn(async () => undefined) } }));
vi.mock('./lease-manager.service.js', () => ({ leaseManagerService: { createForSession: vi.fn(async () => undefined) } }));
vi.mock('./agent-wakeup.service.js', () => ({ agentWakeupService: {} }));
vi.mock('./agent-prompt.service.js', () => ({
    AgentPromptService: class { render = vi.fn(async () => 'prompt'); },
}));
vi.mock('./skill.service.js', () => ({
    SkillService: { buildRelevantIndexPrompt: vi.fn(async () => ''), listSkills: vi.fn(async () => []) },
}));
vi.mock('../agents/memory/index.js', () => ({
    MemoryService: { prefetch: vi.fn(async () => []), formatForPrompt: vi.fn(() => '') },
}));
vi.mock('../agents/index.js', () => ({ getTaskCapabilitiesForRole: vi.fn(() => []) }));
vi.mock('../agents/capabilities/handler-discovery.js', () => ({ discoverCapabilityHandlers: vi.fn(async () => undefined) }));
vi.mock('../agents/capabilities/capability-index.js', () => ({ buildCapabilityIndexPrompt: vi.fn(() => '') }));

const { AgentOrchestratorService } = await import('./agent-orchestrator.service.js');

describe('AgentOrchestratorService.dispatch', () => {
    it('queues the session without a model, so a job ID is never recorded as one', async () => {
        const service = new AgentOrchestratorService({} as any);

        const session = await service.dispatch(
            { id: 'task-12345678', orgId: 'org-12345678', title: 'Task' },
            'agent-user-1',
            'DOER',
            { wakeupRequestId: 'wakeup-1' },
        );

        expect(session.runtimeSessionId).toBe('job-task-123');
        expect(createSession).toHaveBeenCalledOnce();
        expect(createSession.mock.calls[0]![0].data).not.toHaveProperty('modelId');
    });
});
