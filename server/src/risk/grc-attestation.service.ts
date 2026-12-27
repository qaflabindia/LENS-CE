import { createHash, randomUUID } from 'node:crypto';
import prisma from '../lib/prisma.js';
import { AgenticLedgerService, type TrustStateTransitionInput } from '../ledger/agentic-ledger.service.js';
import {
    ANCHOR_REQUIRED_EVENTS,
    grcSubjectKey,
    type GrcLedgerEvent,
    type GrcSubjectEntity,
} from './constants.js';
import { enqueueGrcAnchorJob } from './grc-anchor.queue.js';
import { setGrcAnchorState, type GrcAnchorJobData, type GrcAnchorTarget, type GrcAttestationDb } from './grc-anchor.jobs.js';
import { isRiskModuleEnabled } from './risk-flag.js';

export interface GrcAttestParams {
    orgId:         string;
    eventType:     GrcLedgerEvent;
    subject:       { entity: GrcSubjectEntity; id: string };
    previousState: string;
    newState:      string;
    maker:         string;
    checker?:      string;
    actor:         'AI_AGENT' | 'HUMAN_PROXY';
    riskLevel?:    'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
    payloadHash?:  string;
    policyVersion?: string;
    policyHash?:   string;
    parentHash?:   string;
    /** LENS dispatch task id when the transition rode a task; falls back to the grc: subject key. */
    taskId?:       string;
    /** Row that receives anchorState/dltTxId as the receipt lands. */
    anchorTarget?: GrcAnchorTarget;
}

export type GrcAttestResult =
    | { mode: 'direct'; receiptId: string; dltTxId: string | null }
    | { mode: 'queued'; receiptId: string };

// A JSON.stringify array-form replacer only allowlists property names at
// every nesting level it recurses into — it does not sort per-level, and a
// nested object whose own keys aren't in the top-level allowlist serializes
// as {} instead of throwing, silently dropping its content from the hash.
// Recursing manually avoids both: every level gets its own sorted key order,
// and nothing is filtered out.
function sortKeysDeep(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(sortKeysDeep);
    if (value !== null && typeof value === 'object') {
        return Object.keys(value as Record<string, unknown>).sort().reduce<Record<string, unknown>>((acc, key) => {
            acc[key] = sortKeysDeep((value as Record<string, unknown>)[key]);
            return acc;
        }, {});
    }
    return value;
}

/** sha256 over deep key-sorted JSON so semantically equal payloads hash identically. */
export function hashCanonical(payload: Record<string, unknown>): string {
    const canonical = JSON.stringify(sortKeysDeep(payload));
    return createHash('sha256').update(canonical).digest('hex');
}

export class GrcAttestationService {
    constructor(
        private readonly db: GrcAttestationDb = prisma,
        private readonly enqueue: (data: GrcAnchorJobData) => Promise<void> = enqueueGrcAnchorJob,
    ) {}

    /**
     * Attests a GRC state transition on the agentic ledger.
     * Returns null when the org has the risk module disabled — the flag gate
     * that keeps the module at zero effect when off.
     */
    async attest(params: GrcAttestParams): Promise<GrcAttestResult | null> {
        if (!(await isRiskModuleEnabled(params.orgId, this.db))) return null;

        const receipt = this.buildReceipt(params);

        if (ANCHOR_REQUIRED_EVENTS.has(params.eventType)) {
            if (params.anchorTarget) {
                await setGrcAnchorState(this.db, params.anchorTarget, 'PENDING');
            }
            await this.enqueue({ receipt, target: params.anchorTarget });
            return { mode: 'queued', receiptId: receipt.id };
        }

        const dltTxId = await AgenticLedgerService.recordStateTransition(receipt);
        if (dltTxId && params.anchorTarget) {
            await setGrcAnchorState(this.db, params.anchorTarget, 'ANCHORED', dltTxId);
        }
        return { mode: 'direct', receiptId: receipt.id, dltTxId };
    }

    private buildReceipt(p: GrcAttestParams): TrustStateTransitionInput {
        return {
            id:            randomUUID(),
            orgId:         p.orgId,
            taskId:        p.taskId ?? grcSubjectKey(p.subject.entity, p.subject.id),
            sessionHex:    '',
            delegationId:  '',
            previousState: p.previousState,
            newState:      p.newState,
            eventType:     p.eventType,
            parentHash:    p.parentHash ?? '',
            makerAgent:    p.maker,
            checkerAgent:  p.checker ?? '',
            authorityScope: [],
            riskLevel:     p.riskLevel ?? 'MEDIUM',
            policyVersion: p.policyVersion ?? '',
            policyHash:    p.policyHash ?? '',
            datasetHash:   p.payloadHash ?? '',
            modelVersion:  '',
            confidenceScore: 0,
            actor:         p.actor,
            signatures:    [],
        };
    }
}
