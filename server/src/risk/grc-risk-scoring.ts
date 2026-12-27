// Scoring method v1: qualitative 5×5 (likelihood × impact), residual derived
// from the linked controls' live statuses. methodVersion is stamped on every
// assessment row — scores are only comparable within one method version.
export const RISK_METHOD_VERSION = '1.0.0';

export const MIN_SCALE = 1;
export const MAX_SCALE = 5;

// A fully operating control set reduces inherent risk by at most 75% — residual
// risk is irreducible, so a mitigated score never reaches zero.
export const MAX_MITIGATION = 0.75;

// 5×5 matrix: 1–25. Above this residual, acceptance requires a waiver
// justification and routes through the approver flow.
export const DEFAULT_APPETITE_THRESHOLD = 12;

export function inherentScore(likelihood: number, impact: number): number {
    if (!Number.isInteger(likelihood) || likelihood < MIN_SCALE || likelihood > MAX_SCALE) {
        throw new RangeError(`likelihood must be an integer in [${MIN_SCALE}, ${MAX_SCALE}]`);
    }
    if (!Number.isInteger(impact) || impact < MIN_SCALE || impact > MAX_SCALE) {
        throw new RangeError(`impact must be an integer in [${MIN_SCALE}, ${MAX_SCALE}]`);
    }
    return likelihood * impact;
}

export function controlMitigationWeight(controlStatus: string): number {
    if (controlStatus === 'OPERATING') return 1;
    if (controlStatus === 'NEEDS_EVIDENCE') return 0.5;
    return 0;
}

/**
 * Residual = inherent scaled down by the average mitigation weight of the
 * linked controls. No linked controls means nothing mitigates: residual =
 * inherent. Floor of 1 keeps residual risk irreducible.
 */
export function computeResidual(inherent: number, linkedControlStatuses: string[]): number {
    if (linkedControlStatuses.length === 0) return inherent;
    const avg = linkedControlStatuses.reduce((a, s) => a + controlMitigationWeight(s), 0)
        / linkedControlStatuses.length;
    return Math.max(1, Math.round(inherent * (1 - MAX_MITIGATION * avg)));
}

export function isAppetiteBreach(residual: number, threshold: number): boolean {
    return residual > threshold;
}
