import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgenticLedgerService, type TrustStateTransitionInput } from './agentic-ledger.service.js';
import { connectFabricGateway } from './fabric-gateway-client.js';

vi.mock('./fabric-gateway-client.js', () => ({ connectFabricGateway: vi.fn() }));

const input: TrustStateTransitionInput = {
    id: 'receipt-1',
    orgId: 'org-1',
    taskId: 'task-1',
    sessionHex: '0xABC',
    delegationId: 'DIRECT_ASSIGNMENT',
    previousState: 'PENDING_REVIEW',
    newState: 'COMPLETED',
    eventType: 'CHECKER_APPROVAL',
    parentHash: 'GENESIS',
    makerAgent: 'did:test:maker',
    checkerAgent: 'did:test:checker',
    authorityScope: [],
    riskLevel: 'LOW',
    policyVersion: 'V1.0',
    policyHash: 'policy',
    datasetHash: 'data',
    actor: 'AI_AGENT',
    signatures: [],
};

describe('AgenticLedgerService chaincode arguments', () => {
    const newProposal = vi.fn((_name: string, _options: { arguments: string[] }) => ({
        getTransactionId: () => 'tx-1',
        endorse: async () => ({ submit: async () => ({ getStatus: async () => ({ successful: true }) }) }),
    }));

    const sentArguments = async (values: Partial<TrustStateTransitionInput>) => {
        await AgenticLedgerService.recordStateTransition({ ...input, ...values });
        const args = newProposal.mock.calls[0]![1].arguments;
        return { modelVersion: args[16], confidenceScore: args[17] };
    };

    beforeEach(() => {
        vi.stubEnv('ENABLE_LEDGER_MOCK', 'false');
        newProposal.mockClear();
        vi.mocked(connectFabricGateway).mockReturnValue({ contract: { newProposal }, close: vi.fn() } as any);
    });

    afterEach(() => {
        vi.unstubAllEnvs();
    });

    it('sends an unknown model and confidence as empty, not as a value', async () => {
        expect(await sentArguments({})).toEqual({ modelVersion: '', confidenceScore: '' });
    });

    it('sends a confidence of 0 as 0', async () => {
        expect(await sentArguments({ modelVersion: 'model-under-test', confidenceScore: 0 }))
            .toEqual({ modelVersion: 'model-under-test', confidenceScore: '0' });
    });
});
