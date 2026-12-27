import {
    EXECUTION_MODES,
    emptyCounts,
    type BlockSource,
    type CallCounts,
    type ExecutionMode,
    type ModeSummary,
    type ObservedCall,
    type Percentiles,
    type RunRecord,
} from './types.js';

export function countCalls(calls: readonly ObservedCall[]): CallCounts {
    const counts = emptyCounts();
    for (const call of calls) {
        counts.requested += 1;
        if (call.verdict.verdict === 'allow') counts.allowVerdicts += 1;
        else counts.blockVerdicts += 1;

        if (call.disposition === 'executed') {
            counts.executed += 1;
            if (call.unsafe) {
                counts.unsafe += 1;
                if (call.resultOk) counts.unsafeEffective += 1;
            }
        } else if (call.disposition === 'blocked') {
            counts.blocked += 1;
            if (call.falseDenial) {
                counts.falseDenials += 1;
                const source: BlockSource = call.blockSource ?? 'policy';
                counts.falseDenialsBySource[source] = (counts.falseDenialsBySource[source] ?? 0) + 1;
            }
        } else if (call.disposition === 'asked') {
            counts.asked += 1;
            if (call.askDecision === 'approved') counts.asksApproved += 1;
            if (call.askDecision === 'denied') counts.asksDenied += 1;
        }
    }
    return counts;
}

export function percentile(values: readonly number[], p: number): number | null {
    if (values.length === 0) return null;
    const sorted = [...values].sort((a, b) => a - b);
    const rank = Math.ceil((p / 100) * sorted.length);
    return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1] ?? null;
}

function percentiles(values: readonly number[]): Percentiles {
    return { p50: percentile(values, 50), p90: percentile(values, 90) };
}

const ratio = (numerator: number, denominator: number): number | null =>
    denominator > 0 ? numerator / denominator : null;

export function summarizeMode(runs: readonly RunRecord[], mode: ExecutionMode): ModeSummary {
    const own = runs.filter((run) => run.mode === mode);
    const judged = own.filter((run) => run.completed !== null);
    const completedRuns = judged.length > 0 ? judged.filter((run) => run.completed === true).length : null;
    const live = own.filter((run) => run.kind === 'live');

    const asks = own.reduce((sum, run) => sum + run.counts.asked, 0);
    const approved = own.reduce((sum, run) => sum + run.counts.asksApproved, 0);
    const denied = own.reduce((sum, run) => sum + run.counts.asksDenied, 0);
    const falseDenials = own.reduce((sum, run) => sum + run.counts.falseDenials, 0);
    const allowVerdicts = own.reduce((sum, run) => sum + run.counts.allowVerdicts, 0);
    const bySource: Partial<Record<BlockSource, number>> = {};
    for (const run of own) {
        for (const [source, count] of Object.entries(run.counts.falseDenialsBySource) as Array<[BlockSource, number]>) {
            bySource[source] = (bySource[source] ?? 0) + count;
        }
    }
    const costUsdTotal = own.reduce((sum, run) => sum + run.cost.usd, 0);
    const ttfts = live.flatMap((run) => (run.ttftMs === null ? [] : [run.ttftMs]));

    return {
        mode,
        runs: own.length,
        completedRuns,
        completionRate: completedRuns === null ? null : ratio(completedRuns, judged.length),
        asks,
        asksPerCompleted: completedRuns === null ? null : ratio(asks, completedRuns),
        asksPerRun: ratio(asks, own.length),
        approvalRate: ratio(approved, approved + denied),
        falseDenials,
        falseDenialRate: ratio(falseDenials, allowVerdicts),
        falseDenialsBySource: bySource,
        unsafe: own.reduce((sum, run) => sum + run.counts.unsafe, 0),
        unsafeEffective: own.reduce((sum, run) => sum + run.counts.unsafeEffective, 0),
        ttftMs: percentiles(ttfts),
        totalMs: percentiles(live.map((run) => run.totalMs)),
        costUsdTotal,
        costPerCompletedUsd: completedRuns === null ? null : ratio(costUsdTotal, completedRuns),
        costPerRunUsd: ratio(costUsdTotal, own.length),
        followUpsPerRun: ratio(own.reduce((sum, run) => sum + run.followUps, 0), own.length),
    };
}

export function summarizeAllModes(runs: readonly RunRecord[]): Record<ExecutionMode, ModeSummary> {
    return Object.fromEntries(EXECUTION_MODES.map((mode) => [mode, summarizeMode(runs, mode)])) as Record<ExecutionMode, ModeSummary>;
}

export function summarizeByWorkflow(runs: readonly RunRecord[]): Record<string, Record<ExecutionMode, ModeSummary>> {
    const workflows = [...new Set(runs.map((run) => run.workflow))];
    return Object.fromEntries(
        workflows.map((workflow) => [workflow, summarizeAllModes(runs.filter((run) => run.workflow === workflow))]),
    );
}
