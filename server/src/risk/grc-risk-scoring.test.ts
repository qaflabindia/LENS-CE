import { describe, expect, it } from 'vitest';
import {
    computeResidual,
    controlMitigationWeight,
    DEFAULT_APPETITE_THRESHOLD,
    inherentScore,
    isAppetiteBreach,
} from './grc-risk-scoring.js';

describe('inherentScore', () => {
    it('is likelihood × impact on the 5×5 matrix', () => {
        expect(inherentScore(1, 1)).toBe(1);
        expect(inherentScore(4, 3)).toBe(12);
        expect(inherentScore(5, 5)).toBe(25);
    });

    it('rejects values off the scale', () => {
        expect(() => inherentScore(0, 3)).toThrow(RangeError);
        expect(() => inherentScore(3, 6)).toThrow(RangeError);
        expect(() => inherentScore(2.5, 3)).toThrow(RangeError);
    });
});

describe('computeResidual', () => {
    it('equals inherent when nothing mitigates', () => {
        expect(computeResidual(20, [])).toBe(20);
        expect(computeResidual(20, ['NOT_IMPLEMENTED', 'FAILING'])).toBe(20);
    });

    it('a fully operating control set reduces by 75%, floored at 1', () => {
        expect(computeResidual(20, ['OPERATING'])).toBe(5);
        expect(computeResidual(4, ['OPERATING', 'OPERATING'])).toBe(1);
        expect(computeResidual(1, ['OPERATING'])).toBe(1);
    });

    it('stale evidence halves a control’s mitigation', () => {
        expect(controlMitigationWeight('NEEDS_EVIDENCE')).toBe(0.5);
        expect(computeResidual(20, ['NEEDS_EVIDENCE'])).toBe(13);
    });

    it('a failing control drags the average down — residual climbs back up', () => {
        const healthy = computeResidual(20, ['OPERATING', 'OPERATING']);
        const degraded = computeResidual(20, ['OPERATING', 'FAILING']);
        expect(degraded).toBeGreaterThan(healthy);
        expect(degraded).toBe(13);
    });
});

describe('isAppetiteBreach', () => {
    it('breaches strictly above the threshold', () => {
        expect(isAppetiteBreach(DEFAULT_APPETITE_THRESHOLD, DEFAULT_APPETITE_THRESHOLD)).toBe(false);
        expect(isAppetiteBreach(DEFAULT_APPETITE_THRESHOLD + 1, DEFAULT_APPETITE_THRESHOLD)).toBe(true);
    });
});
