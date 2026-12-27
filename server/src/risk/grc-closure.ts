export interface ClosureTask {
    status:     string;
    assignedTo: string | null;
}

export type ClosureVerdict =
    | { ok: true }
    | { ok: false; reason: string };

/**
 * R7 closure invariant (docs/risk-module-lens-adaptation.md §2): a finding
 * closes only when every dispatched remediation task is COMPLETED and the
 * verifier — who must not own any of the remediation work — signs off.
 */
export function evaluateFindingClosure(input: {
    callerId:      string;
    verifierId:    string | null;
    findingStatus: string;
    tasks:         ClosureTask[];
}): ClosureVerdict {
    if (input.findingStatus === 'CLOSED') {
        return { ok: false, reason: 'Finding is already closed' };
    }
    if (!input.verifierId) {
        return { ok: false, reason: 'Finding has no verifier assigned' };
    }
    if (input.callerId !== input.verifierId) {
        return { ok: false, reason: 'Only the assigned verifier can close a finding' };
    }
    if (input.tasks.some((t) => t.assignedTo === input.verifierId)) {
        return { ok: false, reason: 'Verifier cannot own remediation work on the finding they verify' };
    }
    const open = input.tasks.filter((t) => t.status !== 'COMPLETED').length;
    if (open > 0) {
        return { ok: false, reason: `${open} remediation task(s) are not completed` };
    }
    return { ok: true };
}
