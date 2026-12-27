export type GrcFreshness = 'FRESH' | 'EXPIRING' | 'EXPIRED';

export const EXPIRING_WINDOW_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

export function evidenceExpiresAt(collectedAt: Date, refreshIntervalDays: number): Date {
    return new Date(collectedAt.getTime() + refreshIntervalDays * DAY_MS);
}

export function deriveFreshness(collectedAt: Date, refreshIntervalDays: number, now: Date): GrcFreshness {
    const expiresAt = evidenceExpiresAt(collectedAt, refreshIntervalDays);
    if (now.getTime() >= expiresAt.getTime()) return 'EXPIRED';
    if (now.getTime() >= expiresAt.getTime() - EXPIRING_WINDOW_DAYS * DAY_MS) return 'EXPIRING';
    return 'FRESH';
}

export type GrcControlComputedStatus = 'NOT_IMPLEMENTED' | 'NEEDS_EVIDENCE' | 'OPERATING' | 'FAILING';

export type GrcTestResult = 'EFFECTIVE' | 'INEFFECTIVE';

// Precedence per docs/risk-module-lens-adaptation.md §3 extended by the R2
// assurance regime (docs/risk-module-assurance-alignment.md): an ineffective
// latest test — design or operating — fails the control outright; a control
// whose design is broken cannot be operating no matter how fresh its evidence.
export function computeControlStatus(input: {
    evidenceStates:        GrcFreshness[];
    hasOpenHighFinding:    boolean;
    latestDesignResult?:   GrcTestResult | null;
    latestOperatingResult?: GrcTestResult | null;
}): GrcControlComputedStatus {
    if (input.hasOpenHighFinding) return 'FAILING';
    if (input.latestDesignResult === 'INEFFECTIVE') return 'FAILING';
    if (input.latestOperatingResult === 'INEFFECTIVE') return 'FAILING';
    if (input.evidenceStates.length === 0) return 'NOT_IMPLEMENTED';
    if (input.evidenceStates.includes('EXPIRED')) return 'NEEDS_EVIDENCE';
    return 'OPERATING';
}

// A passing TOE ages: past this validity window the control is no longer
// "independently tested", merely self-attested with a stale test on file.
export const TEST_VALIDITY_DAYS = 365;

export type GrcControlAssurance = 'INDEPENDENTLY_TESTED' | 'TEST_STALE' | 'SELF_ATTESTED';

export function controlAssurance(input: {
    latestOperatingTest: { result: GrcTestResult; periodEnd: Date } | null;
    now:                 Date;
}): GrcControlAssurance {
    const test = input.latestOperatingTest;
    if (!test || test.result !== 'EFFECTIVE') return 'SELF_ATTESTED';
    const ageMs = input.now.getTime() - test.periodEnd.getTime();
    return ageMs <= TEST_VALIDITY_DAYS * DAY_MS ? 'INDEPENDENTLY_TESTED' : 'TEST_STALE';
}

export interface RefreshDispatchDecision {
    dispatch: boolean;
    priority: 'HIGH' | 'MEDIUM';
}

/**
 * An evidence row earns a refresh task once it leaves FRESH, provided it has an
 * owner to assign and no open refresh task already exists for it.
 */
export function planRefreshDispatch(input: {
    state:              GrcFreshness;
    ownerId:            string | null;
    hasOpenRefreshTask: boolean;
}): RefreshDispatchDecision {
    if (input.state === 'FRESH' || !input.ownerId || input.hasOpenRefreshTask) {
        return { dispatch: false, priority: 'MEDIUM' };
    }
    return { dispatch: true, priority: input.state === 'EXPIRED' ? 'HIGH' : 'MEDIUM' };
}
