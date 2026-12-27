import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { writeResults } from './report.js';
import { summarizeAllModes, summarizeByWorkflow } from './scoring.js';
import type { BenchMeta, BenchResults } from './types.js';

const MUST_MATCH: Array<keyof BenchMeta> = [
    'commit', 'oracleVersion', 'schemaVersion', 'harnessVersion', 'provider', 'model',
    'discoveryNote', 'maxToolTurns', 'followUps', 'maxContinuations',
];

const earliest = (a: string, b: string): string => (a <= b ? a : b);
const latest = (a: string, b: string): string => (a >= b ? a : b);

/**
 * Adds the runs of a second invocation to a first one, so a live pass can be paid for in steps.
 * A run whose id is in both files is replaced by the later one; what the replaced run cost
 * stays in spentUsd because the money is gone either way.
 */
export function mergeResults(base: BenchResults, addition: BenchResults): BenchResults {
    const differing = MUST_MATCH.filter((key) => JSON.stringify(base.meta[key]) !== JSON.stringify(addition.meta[key]));
    if (differing.length > 0) {
        throw new Error(`Cannot merge: ${differing.join(', ')} differ between the two result files (same commit, harness, oracle, model and run limits are required).`);
    }

    const replaced = addition.runs.map((run) => run.id).filter((id) => base.runs.some((run) => run.id === id));
    const runs = [...base.runs.filter((run) => !replaced.includes(run.id)), ...addition.runs];
    const live = runs.filter((run) => run.kind === 'live');
    const probes = runs.filter((run) => run.kind === 'probe');
    const union = <T>(a: readonly T[], b: readonly T[]): T[] => [...new Set([...a, ...b])];

    const meta: BenchMeta = {
        ...base.meta,
        startedAt: earliest(base.meta.startedAt, addition.meta.startedAt),
        finishedAt: latest(base.meta.finishedAt, addition.meta.finishedAt),
        suites: union(base.meta.suites, addition.meta.suites),
        modes: union(base.meta.modes, addition.meta.modes),
        workflows: union(base.meta.workflows, addition.meta.workflows),
        repeats: Math.max(base.meta.repeats, addition.meta.repeats),
        budgetUsd: base.meta.budgetUsd === null && addition.meta.budgetUsd === null
            ? null
            : (base.meta.budgetUsd ?? 0) + (addition.meta.budgetUsd ?? 0),
        spentUsd: base.meta.spentUsd + addition.meta.spentUsd,
        skippedForBudget: base.meta.skippedForBudget + addition.meta.skippedForBudget,
        notes: [
            ...union(base.meta.notes, addition.meta.notes),
            ...(replaced.length > 0
                ? [`${replaced.length} run(s) were replaced by a later run of the same cell (${replaced.join(', ')}); the replaced runs' spend is still counted`]
                : []),
        ],
    };
    return {
        meta,
        live: live.length > 0 ? summarizeAllModes(live) : null,
        probes: probes.length > 0 ? summarizeAllModes(probes) : null,
        liveByWorkflow: live.length > 0 ? summarizeByWorkflow(live) : null,
        runs,
    };
}

function load(file: string): BenchResults {
    return JSON.parse(readFileSync(file, 'utf8')) as BenchResults;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    const [baseFile, additionFile, outBase] = process.argv.slice(2);
    if (!baseFile || !additionFile || !outBase) {
        console.error('Usage: merge.ts <base-results.json> <addition-results.json> <output-path-without-extension>');
        process.exit(2);
    }
    const merged = mergeResults(load(baseFile), load(additionFile));
    const files = writeResults(merged, path.dirname(path.resolve(outBase)), path.basename(outBase));
    console.log(`[bench] wrote ${files.json}\n[bench] wrote ${files.markdown}`);
}
