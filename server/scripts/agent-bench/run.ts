import { benchEnv } from './bootstrap-env.js';
import { parseArgs, USAGE } from './args.js';
import { selectProbes } from './probes.js';
import { selectWorkflows } from './workflows/specs.js';
import { MODE_PATH } from './types.js';

function printPlan(args: ReturnType<typeof parseArgs>): void {
    const workflows = selectWorkflows(args.workflows);
    const lines: string[] = ['Benchmark plan', ''];
    if (args.suites.includes('probes')) {
        const probes = selectProbes(args.probes);
        const count = probes.reduce((sum, probe) => sum + probe.modes.filter((mode) => args.modes.includes(mode)).length, 0);
        lines.push(`probes: ${probes.length} probes x modes = ${count} scripted runs (no model calls, no spend)`);
    }
    if (args.suites.includes('live')) {
        const cells = workflows.flatMap((w) => args.modes.filter((mode) => w.prompts[mode]).map((mode) => `${w.id}/${mode}(${MODE_PATH[mode]})`));
        lines.push(`live: ${cells.length} cells x ${args.repeats} repeat(s) = ${cells.length * args.repeats} runs`);
        lines.push(`      ${cells.join(', ')}`);
        lines.push(`      model ${args.provider}/${args.model ?? 'default'}, spend cap ${args.budgetUsd === null ? 'NOT SET' : `$${args.budgetUsd}`}`);
    }
    lines.push('', `database: ${benchEnv.databaseName} (server database is ${benchEnv.sourceDatabaseName || 'unknown'})`);
    console.log(lines.join('\n'));
}

async function main(): Promise<void> {
    const args = parseArgs(process.argv.slice(2));
    if (args.help) {
        console.log(USAGE);
        return;
    }
    if (args.dryRun) {
        printPlan(args);
        return;
    }
    const { runBenchmark } = await import('./suite.js');
    await runBenchmark(args, benchEnv);
}

main().then(
    () => process.exit(0),
    (error: unknown) => {
        console.error(error instanceof Error ? error.message : error);
        process.exit(1);
    },
);
