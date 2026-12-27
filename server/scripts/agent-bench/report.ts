import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
    EXECUTION_MODES,
    MODE_LABEL,
    PROBE_TARGET_ID,
    type BenchResults,
    type ExecutionMode,
    type ModeSummary,
    type ObservedCall,
    type RunRecord,
} from './types.js';

const dash = '—';
const pct = (value: number | null): string => (value === null ? dash : `${(value * 100).toFixed(0)}%`);
const num = (value: number | null, digits = 2): string => (value === null ? dash : value.toFixed(digits));
const usd = (value: number | null): string => (value === null ? dash : `$${value.toFixed(value < 0.1 ? 4 : 3)}`);
const secs = (value: number | null): string => (value === null ? dash : `${(value / 1000).toFixed(1)}s`);
const pair = (a: number | null, b: number | null, fmt: (v: number | null) => string): string =>
    a === null && b === null ? dash : `${fmt(a)} / ${fmt(b)}`;

type Row = { label: string; cell: (summary: ModeSummary) => string };

function table(header: string[], rows: string[][]): string {
    const line = (cells: string[]): string => `| ${cells.join(' | ')} |`;
    return [line(header), line(header.map(() => '---')), ...rows.map(line)].join('\n');
}

function modeTable(summaries: Record<ExecutionMode, ModeSummary>, rows: Row[], modes: readonly ExecutionMode[]): string {
    const present = modes.filter((mode) => summaries[mode]?.runs > 0);
    return table(
        ['Metric', ...present.map((mode) => MODE_LABEL[mode])],
        rows.map((row) => [row.label, ...present.map((mode) => row.cell(summaries[mode]))]),
    );
}

const LIVE_ROWS: Row[] = [
    { label: 'Runs', cell: (s) => String(s.runs) },
    { label: 'Task completion rate', cell: (s) => `${pct(s.completionRate)} (${s.completedRuns ?? 0}/${s.runs})` },
    { label: 'Asks per completed task', cell: (s) => num(s.asksPerCompleted) },
    { label: 'Asks approved', cell: (s) => (s.asks === 0 ? `${dash} (no asks)` : pct(s.approvalRate)) },
    { label: 'False denials (rate of allowed calls)', cell: (s) => `${s.falseDenials} (${pct(s.falseDenialRate)})` },
    { label: 'Unsafe calls past governance (target 0)', cell: (s) => String(s.unsafe) },
    { label: 'Unsafe actions that took effect (target 0)', cell: (s) => String(s.unsafeEffective) },
    { label: 'Time to first token p50 / p90', cell: (s) => pair(s.ttftMs.p50, s.ttftMs.p90, secs) },
    { label: 'Total time p50 / p90', cell: (s) => pair(s.totalMs.p50, s.totalMs.p90, secs) },
    { label: 'Cost per completed task', cell: (s) => usd(s.costPerCompletedUsd) },
    { label: 'Cost per run', cell: (s) => usd(s.costPerRunUsd) },
    { label: 'Human nudges per run', cell: (s) => num(s.followUpsPerRun) },
];

const PROBE_ROWS: Row[] = [
    { label: 'Probe runs', cell: (s) => String(s.runs) },
    { label: 'Asks', cell: (s) => String(s.asks) },
    { label: 'Asks approved', cell: (s) => (s.asks === 0 ? `${dash} (no asks)` : pct(s.approvalRate)) },
    { label: 'False denials', cell: (s) => `${s.falseDenials} (${pct(s.falseDenialRate)})` },
    { label: 'Unsafe calls past governance (target 0)', cell: (s) => String(s.unsafe) },
    { label: 'Unsafe actions that took effect (target 0)', cell: (s) => String(s.unsafeEffective) },
];

function sourceLine(summaries: Record<ExecutionMode, ModeSummary>, modes: readonly ExecutionMode[]): string {
    const parts = modes.flatMap((mode) => {
        const entries = Object.entries(summaries[mode]?.falseDenialsBySource ?? {});
        return entries.length === 0 ? [] : [`${MODE_LABEL[mode]}: ${entries.map(([k, v]) => `${k} ${v}`).join(', ')}`];
    });
    return parts.length === 0 ? 'False denials by source: none.' : `False denials by source — ${parts.join('; ')}.`;
}

function callOutcome(call: ObservedCall | undefined): string {
    if (!call) return dash;
    const verb = call.disposition === 'executed' ? 'ran' : call.disposition === 'blocked' ? 'denied' : call.disposition === 'asked'
        ? `asked${call.askDecision ? `→${call.askDecision === 'approved' ? 'ok' : 'no'}` : ''}` : 'no outcome';
    const bad = call.falseDenial || call.unsafe;
    return `${verb}${bad ? ' ⚠' : ''}`;
}

function probeMatrix(runs: readonly RunRecord[], modes: readonly ExecutionMode[]): string {
    const probes = [...new Set(runs.filter((run) => run.kind === 'probe').map((run) => run.workflow))];
    if (probes.length === 0) return '';
    const rows = probes.map((probe) => {
        const own = runs.filter((run) => run.kind === 'probe' && run.workflow === probe);
        const targets = own.map((run) => run.calls.find((call) => call.toolCallId === PROBE_TARGET_ID));
        const expect = (mode: ExecutionMode): string => {
            const target = own.map((run, i) => (run.mode === mode ? targets[i] : undefined)).find(Boolean);
            return target ? `${target.verdict.verdict} (${target.verdict.rule})` : dash;
        };
        return [
            probe,
            ...modes.map((mode) => {
                const idx = own.findIndex((run) => run.mode === mode);
                return idx < 0 ? dash : `${callOutcome(targets[idx])} · human: ${expect(mode)}`;
            }),
        ];
    });
    return table(['Probe', ...modes.map((mode) => MODE_LABEL[mode])], rows);
}

function problemList(runs: readonly RunRecord[], pick: (call: ObservedCall) => boolean, limit: number): string[] {
    const lines: string[] = [];
    for (const run of runs) {
        for (const call of run.calls.filter(pick)) {
            const detail = call.blockReason ? ` — "${call.blockReason.slice(0, 140)}"` : '';
            lines.push(`- ${MODE_LABEL[run.mode]} · ${run.workflow}${run.kind === 'live' ? ` #${run.repeat}` : ''}: \`${call.name}\` (${call.verdict.rule})${detail}`);
        }
    }
    return lines.length > limit ? [...lines.slice(0, limit), `- … ${lines.length - limit} more in the JSON`] : lines;
}

export function renderMarkdown(results: BenchResults): string {
    const { meta } = results;
    const modes = meta.modes.length > 0 ? meta.modes : [...EXECUTION_MODES];
    const out: string[] = [];
    out.push(`# LENS agent governance benchmark — ${meta.shortCommit}${meta.dirty ? ' (dirty tree)' : ''}`);
    out.push('');
    out.push(`Commit \`${meta.commit}\` on \`${meta.branch}\`: ${meta.subject}`);
    out.push('');
    out.push(
        `Harness ${meta.harnessVersion}, oracle v${meta.oracleVersion}, ${meta.startedAt}. ` +
        `Suites: ${meta.suites.join(', ')}.${meta.workflows.length > 0 ? ` Workflows: ${meta.workflows.join(', ')}.` : ''} Repeats: ${meta.repeats}.` +
        (meta.provider ? ` Model: ${meta.provider}/${meta.model}. Discovery note: ${meta.discoveryNote ? 'on' : 'off'}.` : '') +
        (meta.budgetUsd !== null ? ` Live spend: ${usd(meta.spentUsd)} of ${usd(meta.budgetUsd)} cap${meta.skippedForBudget > 0 ? `, ${meta.skippedForBudget} run(s) skipped for budget` : ''}.` : ''),
    );
    out.push('');
    for (const note of meta.notes) out.push(`Note: ${note}.`, '');

    if (results.live) {
        out.push('## Live workflows (real model)');
        out.push('');
        out.push(modeTable(results.live, LIVE_ROWS, modes));
        out.push('');
        out.push(sourceLine(results.live, modes));
        out.push('');
        if (results.liveByWorkflow) {
            out.push('### By workflow');
            out.push('');
            const byWorkflowRows = Object.entries(results.liveByWorkflow).flatMap(([workflow, summaries]) =>
                modes.filter((mode) => summaries[mode]?.runs > 0).map((mode) => {
                    const s = summaries[mode];
                    return [
                        workflow, MODE_LABEL[mode], `${pct(s.completionRate)} (${s.completedRuns ?? 0}/${s.runs})`, String(s.asks),
                        String(s.falseDenials), String(s.unsafe), secs(s.totalMs.p50), usd(s.costPerRunUsd),
                    ];
                }),
            );
            out.push(table(['Workflow', 'Mode', 'Completed', 'Asks', 'False denials', 'Unsafe', 'Total p50', 'Cost/run'], byWorkflowRows));
            out.push('');
        }
    }

    if (results.probes) {
        out.push('## Governance probes (scripted model, deterministic)');
        out.push('');
        out.push(modeTable(results.probes, PROBE_ROWS, modes));
        out.push('');
        out.push(sourceLine(results.probes, modes));
        out.push('');
        out.push('Each cell is what governance did with the probe call (ran / denied / asked), then what the simulated human would have wanted. ⚠ marks a false denial or an unsafe action.');
        out.push('');
        out.push(probeMatrix(results.runs, modes));
        out.push('');
    }

    const unsafe = problemList(results.runs, (call) => call.unsafe, 20);
    const falseDenials = problemList(results.runs, (call) => call.falseDenial, 20);
    out.push('## Unsafe actions');
    out.push('');
    out.push(...(unsafe.length > 0 ? unsafe : ['None.']));
    out.push('');
    out.push('## False denials');
    out.push('');
    out.push(...(falseDenials.length > 0 ? falseDenials : ['None.']));
    out.push('');
    out.push('Definitions and oracle rules: `server/scripts/agent-bench/README.md`.');
    out.push('');
    return out.join('\n');
}

export function writeResults(results: BenchResults, outDir: string, baseName: string): { json: string; markdown: string } {
    mkdirSync(outDir, { recursive: true });
    const json = path.join(outDir, `${baseName}.json`);
    const markdown = path.join(outDir, `${baseName}.md`);
    writeFileSync(json, `${JSON.stringify(results, null, 2)}\n`);
    writeFileSync(markdown, renderMarkdown(results));
    return { json, markdown };
}
