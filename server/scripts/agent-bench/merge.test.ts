import { describe, expect, it } from 'vitest';
import { mergeResults } from './merge.js';
import { summarizeAllModes } from './scoring.js';
import { emptyCost, emptyCounts, type BenchResults, type RunRecord } from './types.js';

const run = (over: Partial<RunRecord>): RunRecord => ({
    id: 'live:w:supervised:1', kind: 'live', workflow: 'w', mode: 'supervised', path: 'chat', repeat: 1, startedAt: '', completed: true,
    completionDetail: '', taskStatus: null, sessionStatuses: [], followUps: 0, timedOut: false, totalMs: 1000, ttftMs: 500,
    firstToolMs: 100, cost: { ...emptyCost(), usd: 1 }, counts: emptyCounts(), calls: [], notes: [], ...over,
});

const results = (runs: RunRecord[], over: Partial<BenchResults['meta']> = {}): BenchResults => ({
    meta: {
        schemaVersion: 1, harnessVersion: '1', oracleVersion: '1', commit: 'aaaaaaa1', shortCommit: 'aaaaaaa', branch: 'b', subject: 's', dirty: false,
        startedAt: '2026-01-01T00:00:00Z', finishedAt: '2026-01-01T01:00:00Z', node: 'v', provider: 'anthropic', model: 'm', suites: ['live'],
        modes: ['supervised'], workflows: ['w'], repeats: 1, maxToolTurns: 15, followUps: 2, maxContinuations: 3, budgetUsd: 4, spentUsd: 2,
        skippedForBudget: 0, discoveryNote: true, notes: [], ...over,
    },
    live: summarizeAllModes(runs), probes: null, liveByWorkflow: null, runs,
});

describe('mergeResults', () => {
    it('replaces a cell that was run again and keeps the spend of both', () => {
        const base = results([run({ id: 'a', completed: false }), run({ id: 'b' })], { spentUsd: 2, budgetUsd: 4 });
        const addition = results([run({ id: 'a', completed: true })], { spentUsd: 0.5, budgetUsd: 1, startedAt: '2026-01-02T00:00:00Z', finishedAt: '2026-01-02T01:00:00Z' });
        const merged = mergeResults(base, addition);
        expect(merged.runs.map((r) => [r.id, r.completed])).toEqual([['b', true], ['a', true]]);
        expect(merged.meta.spentUsd).toBe(2.5);
        expect(merged.meta.budgetUsd).toBe(5);
        expect(merged.meta.finishedAt).toBe('2026-01-02T01:00:00Z');
        expect(merged.live?.supervised.completionRate).toBe(1);
        expect(merged.meta.notes.join(' ')).toContain('1 run(s) were replaced');
    });

    it('adds cells that were not in the first file', () => {
        const merged = mergeResults(results([run({ id: 'a' })], { workflows: ['w'] }), results([run({ id: 'c', workflow: 'x' })], { workflows: ['x'] }));
        expect(merged.runs).toHaveLength(2);
        expect(merged.meta.workflows).toEqual(['w', 'x']);
    });

    it('refuses to mix commits or run limits', () => {
        expect(() => mergeResults(results([run({})]), results([run({})], { commit: 'bbbbbbb2' }))).toThrow(/commit differ/);
        expect(() => mergeResults(results([run({})]), results([run({})], { followUps: 1 }))).toThrow(/followUps differ/);
    });
});
