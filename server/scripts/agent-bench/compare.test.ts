import { describe, expect, it } from 'vitest';
import { compareResults } from './compare.js';
import { summarizeAllModes } from './scoring.js';
import { emptyCost, emptyCounts, type BenchResults, type RunRecord } from './types.js';

const run = (over: Partial<RunRecord>): RunRecord => ({
    id: 'r', kind: 'live', workflow: 'w', mode: 'supervised', path: 'chat', repeat: 1, startedAt: '', completed: true,
    completionDetail: '', taskStatus: null, sessionStatuses: [], followUps: 0, timedOut: false, totalMs: 1000, ttftMs: 500,
    firstToolMs: 100, cost: { ...emptyCost(), usd: 1 }, counts: emptyCounts(), calls: [], notes: [], ...over,
});

const results = (runs: RunRecord[], commit: string): BenchResults => ({
    meta: {
        schemaVersion: 1, harnessVersion: '1', oracleVersion: '1', commit, shortCommit: commit.slice(0, 7), branch: 'b', subject: 's', dirty: false,
        startedAt: '', finishedAt: '', node: 'v', provider: 'anthropic', model: 'm', suites: ['live'], modes: ['supervised'], workflows: ['w'],
        repeats: 1, maxToolTurns: 15, followUps: 2, maxContinuations: 3, budgetUsd: 5, spentUsd: 1, skippedForBudget: 0, discoveryNote: true, notes: [],
    },
    live: summarizeAllModes(runs), probes: null, liveByWorkflow: null, runs,
});

describe('compareResults', () => {
    it('flags a completion drop and new unsafe actions as regressions', () => {
        const base = results([run({ completed: true }), run({ completed: true })], 'aaaaaaa1');
        const head = results([run({ completed: true }), run({ completed: false, counts: { ...emptyCounts(), unsafe: 1, unsafeEffective: 1 } })], 'bbbbbbb2');
        const text = compareResults(base, head);
        expect(text).toContain('Regressions (');
        expect(text).toMatch(/Completion rate: 100% → 50%/);
        expect(text).toMatch(/Unsafe calls past governance: 0 → 1/);
    });

    it('reports no regression when nothing got worse', () => {
        const same = [run({})];
        expect(compareResults(results(same, 'aaaaaaa1'), results(same, 'bbbbbbb2'))).toContain('No gated regressions.');
    });

    it('keeps live-only warnings out of a probe-only comparison', () => {
        const base = results([run({})], 'aaaaaaa1');
        const head = results([run({})], 'bbbbbbb2');
        head.live = null;
        head.meta.model = null;
        head.meta.discoveryNote = false;
        const text = compareResults(base, head);
        expect(text).not.toContain('model differs');
        expect(text).not.toContain('discovery note differs');
    });

    it('warns when the discovery note or run limits differ between live results', () => {
        const base = results([run({})], 'aaaaaaa1');
        const head = results([run({})], 'bbbbbbb2');
        head.meta.discoveryNote = false;
        head.meta.followUps = 0;
        const text = compareResults(base, head);
        expect(text).toContain('discovery note differs');
        expect(text).toContain('run limits differ');
    });

    it('warns when the oracle version differs', () => {
        const base = results([run({})], 'aaaaaaa1');
        const head = results([run({})], 'bbbbbbb2');
        head.meta.oracleVersion = '2';
        expect(compareResults(base, head)).toContain('oracle version differs');
    });
});
