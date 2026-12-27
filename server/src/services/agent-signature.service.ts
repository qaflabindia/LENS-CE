import { createHash } from 'node:crypto';

export interface ActionCredential {
    agentDid: string;
    action: string;
    payloadHash: string;
    timestamp: string;
    signature: string;
}

export class AgentSignatureService {
    private static readonly signatureSecret =
        process.env.VERAMO_SECRET_KEY ||
        process.env.JWT_SECRET ||
        'lens-dev-action-signature';

    private static signingMessage(credential: Omit<ActionCredential, 'signature'>): string {
        return `${credential.agentDid}|${credential.action}|${credential.payloadHash}|${credential.timestamp}`;
    }

    private static digest(message: string): string {
        return createHash('sha256')
            .update(`${message}|${this.signatureSecret}`)
            .digest('hex');
    }

    /**
     * Creates a signed Verifiable Action Credential for an agent action.
     */
    static async signAction(agentDid: string, action: string, payload: any): Promise<ActionCredential> {
        // 1. Canonicalize the payload
        const payloadStr = JSON.stringify(payload);
        const payloadHash = createHash('sha256').update(payloadStr).digest('hex');
        const timestamp = new Date().toISOString();

        // 2. Construct the message to sign
        const unsigned = {
            agentDid,
            action,
            payloadHash,
            timestamp,
        };
        const message = this.signingMessage(unsigned);

        // 3. Produce a deterministic detached signature for the action receipt.
        const signature = this.digest(message);

        return {
            ...unsigned,
            signature
        };
    }

    /**
     * Verifies an action credential.
     */
    static async verifyAction(credential: ActionCredential): Promise<boolean> {
        try {
            const { signature, ...unsigned } = credential;
            const expectedSignature = this.digest(this.signingMessage(unsigned));
            return signature === expectedSignature;
        } catch (err) {
            console.error('❌ Action Verification Failed:', err);
            return false;
        }
    }
}
