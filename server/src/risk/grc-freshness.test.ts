import { describe, expect, it } from 'vitest';
import {
    computeControlStatus,
    controlAssurance,
    deriveFreshness,
    evidenceExpiresAt,
    planRefreshDispatch,
    TEST_VALIDITY_DAYS,
} from './grc-freshness.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const collected = new Date('2026-01-01T00:00:00Z');

describe('deriveFreshness', () => {
    it('is FRESH while more than 30 days remain', () => {
        expect(deriveFreshness(collected, 90, new Date(collected.getTime() + 59 * DAY_MS))).toBe('FRESH');
    });

    it('enters EXPIRING exactly at T-30', () => {
        expect(deriveFreshness(collected, 90, new Date(collected.getTime() + 60 * DAY_MS))).toBe('EXPIRING');
    });

    it('is EXPIRED at and after the expiry instant', () => {
        expect(deriveFreshness(collected, 90, new Date(collected.getTime() + 90 * DAY_MS))).toBe('EXPIRED');
        expect(deriveFreshness(collected, 90, new Date(collected.getTime() + 400 * DAY_MS))).toBe('EXPIRED');
    });

    it('a short-interval evidence can be born EXPIRING', () => {
        expect(deriveFreshness(collected, 14, collected)).toBe('EXPIRING');
    });

    it('expiry date is collectedAt plus the interval', () => {
        expect(evidenceExpiresAt(collected, 90).getTime()).toBe(collected.getTime() + 90 * DAY_MS);
    });
});

describe('computeControlStatus precedence', () => {
    it('an open HIGH finding forces FAILING regardless of evidence', () => {
        expect(computeControlStatus({ evidenceStates: ['FRESH'], hasOpenHighFinding: true })).toBe('FAILING');
    });

    it('no evidence at all reads NOT_IMPLEMENTED', () => {
        expect(computeControlStatus({ evidenceStates: [], hasOpenHighFinding: false })).toBe('NOT_IMPLEMENTED');
    });

    it('any expired evidence reads NEEDS_EVIDENCE', () => {
        expect(computeControlStatus({ evidenceStates: ['FRESH', 'EXPIRED'], hasOpenHighFinding: false })).toBe('NEEDS_EVIDENCE');
    });

    it('fresh or expiring evidence reads OPERATING', () => {
        expect(computeControlStatus({ evidenceStates: ['FRESH', 'EXPIRING'], hasOpenHighFinding: false })).toBe('OPERATING');
    });

    it('an ineffective design test fails the control despite fresh evidence', () => {
        expect(computeControlStatus({
            evidenceStates: ['FRESH'], hasOpenHighFinding: false,
            latestDesignResult: 'INEFFECTIVE',
        })).toBe('FAILING');
    });

    it('an ineffective operating test fails the control', () => {
        expect(computeControlStatus({
            evidenceStates: ['FRESH'], hasOpenHighFinding: false,
            latestDesignResult: 'EFFECTIVE', latestOperatingResult: 'INEFFECTIVE',
        })).toBe('FAILING');
    });

    it('effective tests leave the evidence-driven status in charge', () => {
        expect(computeControlStatus({
            evidenceStates: ['FRESH'], hasOpenHighFinding: false,
            latestDesignResult: 'EFFECTIVE', latestOperatingResult: 'EFFECTIVE',
        })).toBe('OPERATING');
        expect(computeControlStatus({
            evidenceStates: ['EXPIRED'], hasOpenHighFinding: false,
            latestOperatingResult: 'EFFECTIVE',
        })).toBe('NEEDS_EVIDENCE');
    });
});

describe('controlAssurance', () => {
    const now = new Date('2026-07-17T00:00:00Z');

    it('is SELF_ATTESTED without a passing operating test', () => {
        expect(controlAssurance({ latestOperatingTest: null, now })).toBe('SELF_ATTESTED');
        expect(controlAssurance({
            latestOperatingTest: { result: 'INEFFECTIVE', periodEnd: now }, now,
        })).toBe('SELF_ATTESTED');
    });

    it('is INDEPENDENTLY_TESTED inside the validity window', () => {
        expect(controlAssurance({
            latestOperatingTest: { result: 'EFFECTIVE', periodEnd: new Date(now.getTime() - DAY_MS) }, now,
        })).toBe('INDEPENDENTLY_TESTED');
    });

    it('degrades to TEST_STALE past the validity window', () => {
        const stale = new Date(now.getTime() - (TEST_VALIDITY_DAYS + 1) * DAY_MS);
        expect(controlAssurance({
            latestOperatingTest: { result: 'EFFECTIVE', periodEnd: stale }, now,
        })).toBe('TEST_STALE');
    });
});

describe('planRefreshDispatch', () => {
    it('never dispatches for fresh evidence', () => {
        expect(planRefreshDispatch({ state: 'FRESH', ownerId: 'u1', hasOpenRefreshTask: false }).dispatch).toBe(false);
    });

    it('never dispatches without an owner', () => {
        expect(planRefreshDispatch({ state: 'EXPIRED', ownerId: null, hasOpenRefreshTask: false }).dispatch).toBe(false);
    });

    it('dedupes when an open refresh task already exists', () => {
        expect(planRefreshDispatch({ state: 'EXPIRING', ownerId: 'u1', hasOpenRefreshTask: true }).dispatch).toBe(false);
    });

    it('dispatches MEDIUM at expiring and HIGH at expired', () => {
        expect(planRefreshDispatch({ state: 'EXPIRING', ownerId: 'u1', hasOpenRefreshTask: false }))
            .toEqual({ dispatch: true, priority: 'MEDIUM' });
        expect(planRefreshDispatch({ state: 'EXPIRED', ownerId: 'u1', hasOpenRefreshTask: false }))
            .toEqual({ dispatch: true, priority: 'HIGH' });
    });
});
