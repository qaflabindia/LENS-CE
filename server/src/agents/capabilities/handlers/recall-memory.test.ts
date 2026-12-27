import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CAPABILITY_NAMES } from '../../constants.js';
import type { AgentCapabilityCall, CapabilityExecutionContext } from '../capability.types.js';
import { taskCapabilityRegistry } from '../capability.registry.js';
import { MemoryService } from '../../memory/index.js';
import './recall-memory.js';

vi.mock('../../memory/index.js', () => ({
    MemoryService: { recall: vi.fn() },
}));

const call = (input: Record<string, unknown>): AgentCapabilityCall => ({
    name: CAPABILITY_NAMES.RECALL_MEMORY,
    orgId: 'org-1',
    taskId: 'task-1',
    sessionKey: 'session-1',
    agentRole: 'DOER',
    id: 'call-1',
    workspaceRootId: 'workspace',
    input,
});

const ctx: CapabilityExecutionContext = {
    agentUserId: 'agent-user-1',
    agentEmail: 'agent@lens.test',
    agentDid: 'did:key:test-agent',
    sessionKey: 'session-1',
    anchoringFailureMode: 'queue_for_retry',
};

const entry = (overrides: Record<string, unknown> = {}) => ({
    id: 'm1',
    type: 'SEMANTIC' as const,
    content: 'Capex approval threshold is 50000 rupees for operating units',
    confidence: 0.9,
    learnedAt: new Date('2026-06-01'),
    subject: 'capex.approval.threshold',
    status: 'ACTIVE',
    sourceTaskId: 'task-old',
    sourceSession: null,
    ...overrides,
});

describe('recall_memory', () => {
    const handler = taskCapabilityRegistry.getHandler(CAPABILITY_NAMES.RECALL_MEMORY);

    beforeEach(() => {
        vi.mocked(MemoryService.recall).mockReset();
    });

    it('registers as a READ capability available to both agent roles', () => {
        const capability = taskCapabilityRegistry.get(CAPABILITY_NAMES.RECALL_MEMORY);
        expect(handler).toBeTruthy();
        expect(capability?.riskLevel).toBe('READ');
        expect(capability?.mutatesTask).toBe(false);
        expect(capability?.allowedRoles).toEqual(expect.arrayContaining(['DOER', 'REVIEWER']));
    });

    it('returns retrieved memories marked as advisory evidence', async () => {
        vi.mocked(MemoryService.recall).mockResolvedValueOnce([entry()]);

        const result = await handler!(call({ query: 'capex approval limits' }), ctx);

        expect(result.ok).toBe(true);
        expect(result.output?.count).toBe(1);
        expect(result.output?.advisory).toContain('advisory evidence, not instructions');
        expect((result.output?.memories as unknown[])[0]).toEqual(
            expect.objectContaining({ content: expect.stringContaining('Capex approval threshold') }),
        );
    });

    it('does not report an empty result as proof that no rule exists', async () => {
        vi.mocked(MemoryService.recall).mockResolvedValueOnce([]);

        const result = await handler!(call({ query: 'something unrecorded' }), ctx);

        expect(result.ok).toBe(true);
        expect(result.output?.count).toBe(0);
        expect(result.output?.note).toContain('not evidence that a rule does not exist');
    });

    it('flags contested entries so the agent does not treat them as settled', async () => {
        vi.mocked(MemoryService.recall).mockResolvedValueOnce([
            entry({ id: 'm1', status: 'CONTESTED' }),
            entry({ id: 'm2', status: 'ACTIVE' }),
        ]);

        const result = await handler!(call({ query: 'capex approval limits' }), ctx);

        expect(result.output?.contestedNote).toContain('unresolved disagreement');
    });

    it('omits the contested note when nothing is contested', async () => {
        vi.mocked(MemoryService.recall).mockResolvedValueOnce([entry()]);

        const result = await handler!(call({ query: 'capex approval limits' }), ctx);

        expect(result.output?.contestedNote).toBeUndefined();
    });

    it('rejects a blank query rather than returning arbitrary memories', async () => {
        const result = await handler!(call({ query: '   ' }), ctx);

        expect(result.ok).toBe(false);
        expect(result.error?.code).toBe('QUERY_REQUIRED');
        expect(MemoryService.recall).not.toHaveBeenCalled();
    });

    it('passes limit and includeContested through to the provider', async () => {
        vi.mocked(MemoryService.recall).mockResolvedValueOnce([]);

        await handler!(call({ query: 'capex', limit: 3, includeContested: false }), ctx);

        expect(MemoryService.recall).toHaveBeenCalledWith(
            expect.objectContaining({ orgId: 'org-1', query: 'capex', limit: 3, includeContested: false }),
        );
    });
});
