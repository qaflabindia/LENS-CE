// Assurance-practice rules (docs/risk-module-assurance-alignment.md):
// severity-graded remediation SLAs, and time-bound risk acceptance so an
// accepted risk can never quietly become permanent.

const DAY_MS = 24 * 60 * 60 * 1000;

export const REMEDIATION_SLA_DAYS: Record<'HIGH' | 'MEDIUM' | 'LOW', number> = {
    HIGH:   30,
    MEDIUM: 60,
    LOW:    90,
};

export function remediationDueDate(severity: 'HIGH' | 'MEDIUM' | 'LOW', now: Date): Date {
    return new Date(now.getTime() + REMEDIATION_SLA_DAYS[severity] * DAY_MS);
}

export const DEFAULT_ACCEPTANCE_DAYS = 365;

export function acceptanceExpiry(now: Date, acceptUntilDays?: number): Date {
    const days = acceptUntilDays && acceptUntilDays > 0 ? acceptUntilDays : DEFAULT_ACCEPTANCE_DAYS;
    return new Date(now.getTime() + days * DAY_MS);
}

export function isAcceptanceExpired(acceptedUntil: Date | null, now: Date): boolean {
    return acceptedUntil !== null && now.getTime() >= acceptedUntil.getTime();
}

export const RISK_TREATMENTS = ['MITIGATE', 'ACCEPT', 'TRANSFER', 'AVOID'] as const;
export type GrcTreatment = typeof RISK_TREATMENTS[number];

export function needsSovereignAcceptance(residual: number, band: number | null): boolean {
    return band !== null && residual > band;
}

// 5×5 reporting bands (R7): 1–25 partitioned for the posture pack.
export function riskBand(score: number): 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' {
    if (score >= 20) return 'CRITICAL';
    if (score >= 13) return 'HIGH';
    if (score >= 6) return 'MEDIUM';
    return 'LOW';
}
