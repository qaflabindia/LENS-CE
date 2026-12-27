import prisma from '../lib/prisma.js';
import { AgenticLedgerService, type TrustStateTransitionInput } from '../ledger/agentic-ledger.service.js';
import type { RiskFlagDb } from './risk-flag.js';

export type GrcAnchorTargetModel = 'riskAssessment' | 'finding';

export interface GrcAnchorTarget {
    model: GrcAnchorTargetModel;
    id:    string;
}

export interface GrcAnchorJobData {
    receipt: TrustStateTransitionInput;
    target?: GrcAnchorTarget;
}

type GrcAnchorState = 'NOT_REQUIRED' | 'PENDING' | 'ANCHORED' | 'FAILED';

interface AnchorStateDelegate {
    update(args: {
        where: { id: string };
        data:  { anchorState: GrcAnchorState; dltTxId?: string };
    }): Promise<unknown>;
}

export interface GrcAttestationDb extends RiskFlagDb {
    grcRiskAssessment: AnchorStateDelegate;
    grcFinding:        AnchorStateDelegate;
}

export async function setGrcAnchorState(
    db: GrcAttestationDb,
    target: GrcAnchorTarget,
    anchorState: GrcAnchorState,
    dltTxId?: string,
): Promise<void> {
    const delegate = target.model === 'riskAssessment' ? db.grcRiskAssessment : db.grcFinding;
    await delegate.update({
        where: { id: target.id },
        data:  { anchorState, ...(dltTxId ? { dltTxId } : {}) },
    });
}

// Throws when the ledger did not accept the receipt so BullMQ retries; a silent
// null is not acceptable for anchor-required events (§5d of the adaptation plan).
export async function processGrcAnchorJob(
    data: GrcAnchorJobData,
    db: GrcAttestationDb = prisma,
): Promise<string> {
    const dltTxId = await AgenticLedgerService.recordStateTransition(data.receipt);
    if (!dltTxId) {
        throw new Error(`Ledger did not accept GRC receipt ${data.receipt.id} (${data.receipt.eventType})`);
    }
    if (data.target) {
        await setGrcAnchorState(db, data.target, 'ANCHORED', dltTxId);
    }
    return dltTxId;
}

export async function markGrcAnchorFailed(
    data: GrcAnchorJobData,
    db: GrcAttestationDb = prisma,
): Promise<void> {
    if (data.target) {
        await setGrcAnchorState(db, data.target, 'FAILED');
    }
}
