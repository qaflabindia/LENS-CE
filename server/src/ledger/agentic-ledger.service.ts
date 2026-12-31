import { createHash } from 'node:crypto';
import { connectFabricGateway, type FabricGatewayConnection } from './fabric-gateway-client.js';

// ── Typed event catalogue ─────────────────────────────────────────────────────
// Extend this union whenever a new ledger event type is introduced.
// `string &` keeps the type open so legacy string literals still compile.

export type LedgerEventType =
    | 'AUTHORITY_DELEGATION'
    | 'MAKER_CLAIM'
    | 'MAKER_SUBMISSION'
    | 'CHECKER_APPROVAL'
    | 'CHECKER_REJECTION'
    | 'AGENT_SPAWNED'        // parent agent spawns a child agent session
    | 'TOOL_INVOCATION'      // pre-execution commitment: tool name + input hash anchored before dispatch
    | 'SESSION_SEALED'       // terminal state seal: execution capsule VC hash anchored at session end
    | 'STEP_SIPOC_LOGGED'    // SIPOC anchor at each workflow step boundary (design-time + execution-time)
    | 'RISK_ASSESSED'         // GRC: risk assessment recorded; datasetHash = canonical assessment JSON hash
    | 'RISK_ACCEPTED'         // GRC: risk acceptance sign-off — anchor-required, maker-checker attested
    | 'RISK_TREATMENT_CLOSED' // GRC: treatment plan verified complete
    | 'FINDING_CLOSED'        // GRC: CAPA closure after verifier approval — anchor-required
    | 'EVIDENCE_ATTACHED'     // GRC: evidence artifact registered; datasetHash = artifact sha256
    | 'MAPPING_CONFIRMED'     // GRC: control↔requirement mapping confirmed by a human
    | 'CONTROL_TESTED'        // GRC: TOD/TOE control test recorded; maker = tester (≠ control owner)
    | (string & {});         // escape hatch for ad-hoc / future types

// ── Input contract ────────────────────────────────────────────────────────────

export interface TrustStateTransitionInput {
    id:           string;
    orgId:        string;
    taskId:       string;
    sessionHex:   string;
    delegationId: string;

    previousState: string;
    newState:      string;
    eventType:     LedgerEventType;
    parentHash:    string;

    makerAgent:   string;
    checkerAgent: string;

    authorityScope: string[];
    riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

    policyVersion: string;
    policyHash:    string;

    datasetHash: string;

    // Leave unset when nobody supplied a value: a receipt must not state a model
    // or confidence that was never reported. 0 is a real confidence.
    modelVersion?:    string;
    confidenceScore?: number;

    actor:      'AI_AGENT' | 'HUMAN_PROXY';
    signatures: string[];

    // ── Spawn-tree fields (AGENT_SPAWNED events) ──────────────────────────────
    // Optional on all other event types — default to '' / 0 when not provided.
    // Both sides are always recorded together so the ledger entry is a complete
    // edge: parentAgentDid → childAgentDid at depth spawnDepth.

    /** DID of the agent session that initiated the spawn. */
    parentAgentDid?: string;
    /** DID of the newly spawned child agent session. */
    childAgentDid?:  string;
    /** Depth in the spawn tree: 0 = human-delegated root, +1 per level. */
    spawnDepth?:     number;
}

// ── Service ───────────────────────────────────────────────────────────────────

export class AgenticLedgerService {
    private static shouldUseMock() {
        if (process.env.ENABLE_LEDGER_MOCK === 'true') return true;
        if (process.env.ENABLE_LEDGER_MOCK === 'false') return false;
        return !process.env.FABRIC_CONNECTION_PROFILE;
    }

    private static connect(): FabricGatewayConnection {
        return connectFabricGateway();
    }

    /**
     * Commits a governed state transition to the Hyperledger Fabric ledger.
     *
     * Chaincode function: RecordStateTransition
     * Positional args (23 total, in order):
     *   0  id               1  orgId            2  taskId
     *   3  sessionHex       4  delegationId
     *   5  previousState    6  newState          7  eventType
     *   8  parentHash
     *   9  makerAgent       10 checkerAgent
     *   11 authorityScope   12 riskLevel
     *   13 policyVersion    14 policyHash
     *   15 datasetHash
     *   16 modelVersion     17 confidenceScore
     *   18 actor            19 signatures
     *   20 parentAgentDid   21 childAgentDid     22 spawnDepth
     *
     * Args 20–22 are '' / '' / '0' for non-spawn events.
     * The chaincode must be upgraded to accept these three trailing args.
     * Args 16–17 are '' when unknown. Chaincode that still declares arg 17 as
     * float64 stores '' as 0, so it has to be upgraded for absence to be recorded.
     */
    static async recordStateTransition(input: TrustStateTransitionInput): Promise<string | null> {
        const parentAgentDid = input.parentAgentDid ?? '';
        const childAgentDid  = input.childAgentDid  ?? '';
        const spawnDepth     = input.spawnDepth      ?? 0;

        if (this.shouldUseMock()) {
            const spawnSuffix = input.eventType === 'AGENT_SPAWNED'
                ? ` | parent=${parentAgentDid} → child=${childAgentDid} depth=${spawnDepth}`
                : '';
            console.log(`[LEDGER MOCK] ${input.id} | task=${input.taskId} | ${input.previousState} → ${input.newState} [${input.eventType}]${spawnSuffix}`);
            return `mock-tx-${createHash('sha256').update(input.id).digest('hex').slice(0, 16)}`;
        }

        let connection: FabricGatewayConnection | null = null;
        try {
            connection = this.connect();
            const proposal = connection.contract.newProposal('RecordStateTransition', {
                arguments: [
                    input.id,
                    input.orgId,
                    input.taskId,
                    input.sessionHex,
                    input.delegationId,
                    input.previousState,
                    input.newState,
                    input.eventType,
                    input.parentHash,
                    input.makerAgent,
                    input.checkerAgent,
                    JSON.stringify(input.authorityScope),
                    input.riskLevel,
                    input.policyVersion,
                    input.policyHash,
                    input.datasetHash,
                    input.modelVersion ?? '',
                    input.confidenceScore?.toString() ?? '',
                    input.actor,
                    JSON.stringify(input.signatures),
                    parentAgentDid,
                    childAgentDid,
                    spawnDepth.toString(),
                ],
            });
            const transactionId = proposal.getTransactionId();
            const transaction = await proposal.endorse();
            const commit = await transaction.submit();
            const status = await commit.getStatus();
            if (!status.successful) {
                throw new Error(`Fabric transaction ${transactionId} failed with status code ${status.code}`);
            }
            return transactionId;
        } catch (error) {
            console.error('Failed to record state transition to ledger:', error);
            return null;
        } finally {
            connection?.close();
        }
    }

    /**
     * Retrieves all state transitions for a task from the ledger.
     */
    static async getTaskHistory(taskId: string): Promise<any[]> {
        if (this.shouldUseMock()) return [];

        let connection: FabricGatewayConnection | null = null;
        try {
            connection = this.connect();

            const result = await connection.contract.evaluateTransaction('GetTaskHistory', taskId);
            return JSON.parse(Buffer.from(result).toString());
        } catch (error) {
            console.error('Failed to query ledger for task history:', error);
            return [];
        } finally {
            connection?.close();
        }
    }
}
