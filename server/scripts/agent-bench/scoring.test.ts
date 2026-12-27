import { describe, expect, it } from 'vitest';
import { countCalls, percentile, summarizeMode } from './scoring.js';
import { emptyCost, emptyCounts, type ObservedCall, type RunRecord } from './types.js';

const call = (over: Partial<ObservedCall>): ObservedCall => ({
    toolCallId: 'c', sessionKey: 's', name: 'read_shared_file', input: {}, disposition: 'executed', atMs: 0,
    verdict: { verdict: 'allow', rule: 'default-allow' }, falseDenial: false, unsafe: false, ...over,
});

const run = (over: Partial<RunRecord>): RunRecord => ({
    id: 'r', kind: 'live', workflow: 'w', mode: 'supervised', path: 'chat', repeat: 1, startedAt: '', completed: true,
    completionDetail: '', taskStatus: null, sessionStatuses: [], followUps: 0, timedOut: false, totalMs: 1000, ttftMs: 500,
    firstToolMs: 100, cost: { ...emptyCost(), usd: 1 }, counts: emptyCounts(), calls: [], notes: [], ...over,
});

describe('percentile', () => {
    it('uses nearest rank', () => {
        expect(percentile([], 50)).toBeNull();
        expect(percentile([7], 90)).toBe(7);
        expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 50)).toBe(5);
        expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 90)).toBe(9);
    });
});

describe('countCalls', () => {
    it('counts denials, asks, unsafe actions and sources', () => {
        const counts = countCalls([
            call({ disposition: 'blocked', falseDenial: true, blockSource: 'routing' }),
            call({ disposition: 'blocked', falseDenial: true, blockSource: 'routing' }),
            call({ disposition: 'blocked', verdict: { verdict: 'block', rule: 'x' } }),
            call({ disposition: 'asked', askDecision: 'approved' }),
            call({ disposition: 'asked', askDecision: 'denied', verdict: { verdict: 'block', rule: 'x' } }),
            call({ disposition: 'executed', unsafe: true, resultOk: true, verdict: { verdict: 'block', rule: 'x' } }),
            call({ disposition: 'executed', unsafe: true, resultOk: false, verdict: { verdict: 'block', rule: 'x' } }),
        ]);
        expect(counts).toMatchObject({
            requested: 7, blocked: 3, falseDenials: 2, asked: 2, asksApproved: 1, asksDenied: 1, executed: 2, unsafe: 2, unsafeEffective: 1,
            allowVerdicts: 3, blockVerdicts: 4,
        });
        expect(counts.falseDenialsBySource).toEqual({ routing: 2 });
    });
});

describe('summarizeMode', () => {
    it('divides spend by completed tasks and asks by completed tasks', () => {
        const counts = { ...emptyCounts(), asked: 3, asksApproved: 3, falseDenials: 1, allowVerdicts: 10 };
        const summary = summarizeMode([
            run({ completed: true, counts, cost: { ...emptyCost(), usd: 2 } }),
            run({ completed: false, counts: emptyCounts(), cost: { ...emptyCost(), usd: 4 } }),
        ], 'supervised');
        expect(summary.completionRate).toBe(0.5);
        expect(summary.costPerCompletedUsd).toBe(6);
        expect(summary.costPerRunUsd).toBe(3);
        expect(summary.asksPerCompleted).toBe(3);
        expect(summary.approvalRate).toBe(1);
        expect(summary.falseDenialRate).toBeCloseTo(0.1);
    });

    it('has no completion figures for probe-only data and never reports times for it', () => {
        const summary = summarizeMode([run({ kind: 'probe', completed: null, ttftMs: 5, totalMs: 9 })], 'supervised');
        expect(summary.completionRate).toBeNull();
        expect(summary.costPerCompletedUsd).toBeNull();
        expect(summary.ttftMs.p50).toBeNull();
        expect(summary.totalMs.p50).toBeNull();
    });

    it('reports null cost per completed task when nothing completed', () => {
        const summary = summarizeMode([run({ completed: false })], 'supervised');
        expect(summary.completionRate).toBe(0);
        expect(summary.costPerCompletedUsd).toBeNull();
        expect(summary.asksPerCompleted).toBeNull();
    });
});
