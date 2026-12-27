import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CAPABILITY_NAMES } from '../../constants.js';
import type { AgentCapabilityCall, CapabilityExecutionContext } from '../capability.types.js';
import { taskCapabilityRegistry } from '../capability.registry.js';
import { ccrGet } from '../../context/ccr-store.js';
import './retrieve-output.js';

vi.mock('../../context/ccr-store.js', () => ({
    ccrGet: vi.fn(),
}));

const call = (input: Record<string, unknown>): AgentCapabilityCall => ({
    name: CAPABILITY_NAMES.RETRIEVE_OUTPUT,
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

describe('retrieve_output', () => {
    const handler = taskCapabilityRegistry.getHandler(CAPABILITY_NAMES.RETRIEVE_OUTPUT);

    beforeEach(() => {
        vi.mocked(ccrGet).mockReset();
    });

    it('registers the native CCR retrieval capability', () => {
        expect(handler).toBeTruthy();
        expect(taskCapabilityRegistry.get(CAPABILITY_NAMES.RETRIEVE_OUTPUT)?.toolset).toBe('data');
    });

    it('retrieves the full original content by bare hash', async () => {
        vi.mocked(ccrGet).mockResolvedValueOnce({
            content: 'full original output',
            tokens: 7,
            sourceTool: 'code_search',
            originalChars: 20,
        });

        const result = await handler!(call({ ref: 'abcdef123456abcdef123456' }), ctx);

        expect(ccrGet).toHaveBeenCalledWith('org-1', 'abcdef123456abcdef123456');
        expect(result.ok).toBe(true);
        expect(result.output).toEqual({
            ref: 'abcdef123456abcdef123456',
            content: 'full original output',
            originalTokens: 7,
            sourceTool: 'code_search',
            originalChars: 20,
        });
    });

    it('accepts the whole marker and searches matching JSON chunks', async () => {
        vi.mocked(ccrGet).mockResolvedValueOnce({
            content: JSON.stringify([
                { file: 'src/auth.ts', text: 'authentication middleware validates JWT' },
                { file: 'src/billing.ts', text: 'invoice workflow' },
                { file: 'src/login.ts', text: 'auth form posts credentials' },
            ]),
            tokens: 40,
            sourceTool: 'code_search',
        });

        const result = await handler!(call({
            ref: '<<ccr:abcdef123456abcdef123456>>',
            query: 'auth jwt',
        }), ctx);

        expect(result.ok).toBe(true);
        expect(result.output?.ref).toBe('abcdef123456abcdef123456');
        expect(result.output?.query).toBe('auth jwt');
        expect(result.output?.count).toBe(2);
        expect(result.output?.matches).toEqual([
            expect.objectContaining({
                label: '$[0]',
                content: expect.stringContaining('authentication middleware'),
            }),
            expect.objectContaining({
                label: '$[2]',
                content: expect.stringContaining('auth form'),
            }),
        ]);
    });

    it('searches line chunks for plain text originals', async () => {
        vi.mocked(ccrGet).mockResolvedValueOnce({
            content: [
                'INFO boot',
                'ERROR auth middleware failed',
                'stack line one',
                'INFO done',
            ].join('\n'),
            tokens: 20,
            sourceTool: 'code_run_script',
        });

        const result = await handler!(call({
            ref: 'abcdef123456',
            query: 'middleware',
        }), ctx);

        expect(result.ok).toBe(true);
        expect(result.output?.matches).toEqual([
            expect.objectContaining({
                label: 'lines 1-4',
                content: expect.stringContaining('ERROR auth middleware failed'),
            }),
        ]);
    });

    it('rejects malformed refs without touching the store', async () => {
        const result = await handler!(call({ ref: '../nope' }), ctx);

        expect(result.ok).toBe(false);
        expect(result.error?.code).toBe('INVALID_INPUT');
        expect(ccrGet).not.toHaveBeenCalled();
    });

    it('returns a recoverable miss when the stored original is absent', async () => {
        vi.mocked(ccrGet).mockResolvedValueOnce(null);

        const result = await handler!(call({ ref: 'abcdef123456' }), ctx);

        expect(result.ok).toBe(false);
        expect(result.error?.code).toBe('NOT_FOUND');
        expect(result.safeMessage).toContain('re-run the command');
    });

    it('requires a query before returning very large originals', async () => {
        vi.mocked(ccrGet).mockResolvedValueOnce({
            content: 'x'.repeat(30_000),
            tokens: 10_000,
            sourceTool: 'code_run_script',
            originalChars: 30_000,
        });

        const result = await handler!(call({ ref: 'abcdef123456' }), ctx);

        expect(result.ok).toBe(false);
        expect(result.error?.code).toBe('QUERY_REQUIRED');
        expect(result.safeMessage).toContain('literal query');
        expect(result.output).toEqual(expect.objectContaining({
            ref: 'abcdef123456',
            originalChars: 30_000,
        }));
    });
});
