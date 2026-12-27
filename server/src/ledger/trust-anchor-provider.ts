import { createHash } from 'node:crypto';
import { AgenticLedgerService, type TrustStateTransitionInput } from './agentic-ledger.service.js';

export type TrustAnchorProviderKind = 'fabric' | 'mock';

export interface TrustAnchorReceipt {
    provider: TrustAnchorProviderKind;
    transactionId: string | null;
    anchoredAt: string;
}

export interface TrustAnchorProvider {
    readonly kind: TrustAnchorProviderKind;
    anchorStateTransition(input: TrustStateTransitionInput): Promise<TrustAnchorReceipt>;
}

class FabricTrustAnchorProvider implements TrustAnchorProvider {
    readonly kind = 'fabric' as const;

    async anchorStateTransition(input: TrustStateTransitionInput): Promise<TrustAnchorReceipt> {
        const transactionId = await AgenticLedgerService.recordStateTransition(input);
        return {
            provider: this.kind,
            transactionId,
            anchoredAt: new Date().toISOString(),
        };
    }
}

class MockTrustAnchorProvider implements TrustAnchorProvider {
    readonly kind = 'mock' as const;

    async anchorStateTransition(input: TrustStateTransitionInput): Promise<TrustAnchorReceipt> {
        const digest = createHash('sha256')
            .update(JSON.stringify(input))
            .digest('hex')
            .slice(0, 16);

        return {
            provider: this.kind,
            transactionId: `mock-anchor-${digest}`,
            anchoredAt: new Date().toISOString(),
        };
    }
}

export class TrustAnchorProviderRegistry {
    private static readonly fabricProvider = new FabricTrustAnchorProvider();
    private static readonly mockProvider = new MockTrustAnchorProvider();

    static current(): TrustAnchorProvider {
        if (process.env.ENABLE_LEDGER_MOCK === 'true') {
            return this.mockProvider;
        }

        if (process.env.ENABLE_LEDGER_MOCK !== 'false' && !process.env.FABRIC_CONNECTION_PROFILE) {
            return this.mockProvider;
        }

        return this.fabricProvider;
    }

    static async anchorStateTransition(input: TrustStateTransitionInput): Promise<TrustAnchorReceipt> {
        return this.current().anchorStateTransition(input);
    }
}
