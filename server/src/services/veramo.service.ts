import { createAgent, IDIDManager, IKeyManager, IResolver, ICredentialPlugin, IDataStore, IDataStoreORM } from '@veramo/core';
import { DIDManager } from '@veramo/did-manager';
import { KeyManager } from '@veramo/key-manager';
import { KeyManagementSystem, SecretBox } from '@veramo/kms-local';
import { DIDResolverPlugin } from '@veramo/did-resolver';
import { Resolver } from 'did-resolver';
import { KeyDIDProvider, getDidKeyResolver } from '@veramo/did-provider-key';
import { CredentialPlugin } from '@veramo/credential-w3c';
import { CredentialProviderJWT } from '@veramo/credential-jwt';
import { DataSource } from 'typeorm';
import { Entities, KeyStore, DIDStore, PrivateKeyStore, migrations } from '@veramo/data-store';
import path from 'path';
import { createHash } from 'crypto';

// For zero-infra, we use a local sqlite file for the Veramo data store
const DATABASE_FILE = path.join(process.cwd(), 'veramo.sqlite');

const resolveVeramoSecretKey = () => {
    const explicit = process.env.VERAMO_SECRET_KEY?.trim();
    if (explicit) {
        const candidate = explicit.startsWith('0x') ? explicit.slice(2) : explicit;
        if (/^[0-9a-fA-F]{64}$/.test(candidate)) {
            return candidate.toLowerCase();
        }

        return createHash('sha256').update(explicit).digest('hex');
    }

    if (process.env.NODE_ENV === 'production') {
        throw new Error('VERAMO_SECRET_KEY must be explicitly configured in production.');
    }

    return createHash('sha256').update('lens-veramo-dev-secret-key').digest('hex');
};

export class VeramoService {
    private static agent: any;
    private static dbConnection: DataSource;
    private static initializing?: Promise<void>;

    static async initialize() {
        if (this.agent) return;
        if (this.initializing) {
            await this.initializing;
            return;
        }

        this.initializing = (async () => {
            this.dbConnection = new DataSource({
                type: 'better-sqlite3',
                database: DATABASE_FILE,
                synchronize: false,
                migrations: migrations,
                migrationsRun: true,
                entities: Entities,
            });

            await this.dbConnection.initialize();

            this.agent = createAgent<IDIDManager & IKeyManager & IResolver & ICredentialPlugin & IDataStore & IDataStoreORM>({
                plugins: [
                    new KeyManager({
                        store: new KeyStore(this.dbConnection),
                        kms: {
                            local: new KeyManagementSystem(new PrivateKeyStore(this.dbConnection, new SecretBox(resolveVeramoSecretKey()))),
                        },
                    }),
                    new DIDManager({
                        store: new DIDStore(this.dbConnection),
                        defaultProvider: 'did:key',
                        providers: {
                            'did:key': new KeyDIDProvider({ defaultKms: 'local' }),
                        },
                    }),
                    new DIDResolverPlugin({
                        resolver: new Resolver({
                            key: getDidKeyResolver(),
                        } as any) as any,
                    }),
                    new CredentialPlugin([new CredentialProviderJWT()]),
                ],
            });
        })();

        try {
            await this.initializing;
        } finally {
            this.initializing = undefined;
        }
    }

    static getAgent() {
        if (!this.agent) {
            throw new Error('Veramo agent not initialized. Call initialize() first.');
        }
        return this.agent;
    }

    /**
     * Create a new DID for an agent or user
     */
    static async createDid() {
        await this.initialize();
        const identifier = await this.agent.didManagerCreate({
            provider: 'did:key',
        });
        return identifier;
    }

    /**
     * Issue a Verifiable Credential for capability scoping
     */
    static async issueCapabilityVC(subjectDid: string, capabilities: string[]) {
        await this.initialize();
        const issuerDid = (await this.agent.didManagerGetByAlias({ alias: 'lens-issuer' })) || (await this.agent.didManagerCreate({ alias: 'lens-issuer' }));
        
        const vc = await this.agent.createVerifiableCredential({
            credential: {
                issuer: { id: issuerDid.did },
                credentialSubject: {
                    id: subjectDid,
                    capabilities,
                },
            },
            proofFormat: 'jwt',
        });
        
        return vc;
    }

    /**
     * Issue a Verifiable Credential as a receipt for a completed task step.
     */
    static async issueStepReceiptVC(agentDid: string, stepExecutionId: string, taskId: string, outputSummary: string, evidenceHash: string) {
        await this.initialize();

        const vc = await this.agent.createVerifiableCredential({
            credential: {
                issuer: { id: agentDid },
                credentialSubject: {
                    id: `lens:task:${taskId}:step:${stepExecutionId}`,
                    stepExecutionId,
                    taskId,
                    outputSummary,
                    evidenceHash,
                    timestamp: new Date().toISOString(),
                },
            },
            proofFormat: 'jwt',
        });

        return vc;
    }

    /**
     * Issue a Verifiable Credential as a reviewer's cryptographic attestation of a
     * specific Fabric ledger transaction. Signed by the reviewer's DID, not the
     * platform issuer — closing the Maker-Checker non-repudiation gap.
     *
     * @param reviewerDid   DID of the REVIEWER agent issuing this attestation.
     * @param ledgerTxId    Fabric transaction ID of the CHECKER_APPROVAL or CHECKER_REJECTION anchor.
     * @param taskId        The task under review.
     * @param decision      'APPROVED' | 'REJECTED'
     * @param evidenceHash  SHA-256 of the reviewer's feedback payload.
     */
    static async issueReviewerAttestationVC(
        reviewerDid: string,
        ledgerTxId: string,
        taskId: string,
        decision: 'APPROVED' | 'REJECTED',
        evidenceHash: string,
    ) {
        await this.initialize();

        const vc = await this.agent.createVerifiableCredential({
            credential: {
                issuer: { id: reviewerDid },
                credentialSubject: {
                    id: `lens:task:${taskId}:review:${decision.toLowerCase()}`,
                    taskId,
                    decision,
                    ledgerTxId,
                    evidenceHash,
                    timestamp: new Date().toISOString(),
                },
            },
            proofFormat: 'jwt',
        });

        return vc;
    }

    /**
     * Issue a sealed Cognitive Execution Capsule VC at session terminal state.
     *
     * The capsule is the institutional attestation that a cognitive transaction is
     * complete and non-repudiable. It ties together the agent identity, the prompt
     * context hash, every tool invocation hash, the final output hash, spawn-tree
     * lineage, and the reviewer's attestation into a single signed envelope.
     *
     * Issuer: the DOER agent's own DID (self-attesting its session).
     */
    static async issueExecutionCapsuleVC(input: {
        agentDid: string;
        taskId: string;
        promptContextHash: string;
        toolInvocationHashes: string[];
        finalOutputHash: string;
        parentSessionId: string;
        spawnDepth: number;
        reviewerDid: string;
        reviewerAttestationJwt?: string | null;
    }) {
        await this.initialize();

        const vc = await this.agent.createVerifiableCredential({
            credential: {
                issuer: { id: input.agentDid },
                credentialSubject: {
                    id: `lens:task:${input.taskId}:session:sealed`,
                    taskId: input.taskId,
                    promptContextHash: input.promptContextHash,
                    toolInvocationHashes: input.toolInvocationHashes,
                    finalOutputHash: input.finalOutputHash,
                    parentSessionId: input.parentSessionId,
                    spawnDepth: input.spawnDepth,
                    reviewerDid: input.reviewerDid,
                    ...(input.reviewerAttestationJwt
                        ? { reviewerAttestationJwt: input.reviewerAttestationJwt }
                        : {}),
                    sealedAt: new Date().toISOString(),
                },
            },
            proofFormat: 'jwt',
        });

        return vc;
    }

    /**
     * Verify a VC
     */
    static async verifyVC(vc: any) {
        await this.initialize();
        return await this.agent.verifyCredential({ credential: vc });
    }
}
