import { EXECUTION_MODES, type ExecutionMode, type Suite } from './types.js';

export interface BenchArgs {
    suites: Suite[];
    modes: ExecutionMode[];
    probes: string[] | 'all';
    workflows: string[] | 'all';
    repeats: number;
    provider: string;
    model: string | null;
    budgetUsd: number | null;
    runBudgetUsd: number | null;
    maxToolTurns: number;
    maxContinuations: number;
    runTimeoutMs: number;
    followUps: number;
    discoveryNote: boolean;
    outDir: string | null;
    name: string | null;
    envFile: string | null;
    database: string;
    freshDb: boolean;
    dropDbAfter: boolean;
    allowDevDb: boolean;
    keepWorkspace: boolean;
    dryRun: boolean;
    help: boolean;
}

export const DEFAULT_BENCH_DATABASE = 'lens_bench';

export const USAGE = `LENS agent governance benchmark

Usage (from server/):
  npm run bench:agent -- [flags]

Suites
  --suite probes|live|all   probes = deterministic scripted-model governance probes (free, default)
                            live   = real model on the fixed workflows (spends money; needs --budget-usd)
                            all    = both
Selection
  --modes manual,supervised,autonomous   default: all three
  --probes id,id|all                     default: all (ids are in scripts/agent-bench/probes.ts)
  --workflows id,id|all                  default: all (see scripts/agent-bench/README.md)
  --repeats N                            live repeats per workflow x mode (default 1)
Live model
  --provider <key>          provider key from agents/constants.ts (default anthropic)
  --model <id>              model id (default claude-sonnet-5-5 for anthropic; required for other providers)
  --budget-usd <n>          hard cap for the whole live suite (required with live)
  --run-budget-usd <n>      session budget enforced by the runtime per auto-pilot run (default min(budget, 1.5))
  --max-tool-turns <n>      chat/auto-pilot tool-turn ceiling (default 15)
  --max-continuations <n>   times the auto-pilot loop may re-dispatch a stalled Doer session (default 3; production default is 10)
  --run-timeout-s <n>       wall-clock limit per run before Stop is sent (default 420)
  --follow-ups <n>          max nudges the simulated human sends in chat: "Please continue.", then the request again (default 2)
  --no-discovery-note       do not add the tool-use note (filter discover_capabilities by toolset) to live task narrations
Environment
  --env-file <path>         env file with DATABASE_URL, LENS_SECRET_VAULT_KEY, ANTHROPIC_API_KEY, ... (default ./.env)
  --database <name>         Postgres database to use on the DATABASE_URL server (default ${DEFAULT_BENCH_DATABASE})
  --fresh-db                drop and recreate the benchmark database first
  --drop-db-after           drop the benchmark database when finished
  --allow-dev-db            permit --database to equal the DATABASE_URL database (not recommended)
  --keep-workspace          keep the temporary shared workspace directory
Output
  --out <dir>               results directory (default scripts/agent-bench/results)
  --name <basename>         result file base name (default <shortsha>-<suite>-<timestamp>)
  --dry-run                 print the plan and exit
  --help
`;

function takeValue(argv: string[], index: number, flag: string): string {
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) {
        throw new Error(`${flag} needs a value.`);
    }
    return value;
}

function parseNumber(raw: string, flag: string, min: number): number {
    const value = Number(raw);
    if (!Number.isFinite(value) || value < min) {
        throw new Error(`${flag} must be a number >= ${min}.`);
    }
    return value;
}

export function parseArgs(argv: string[]): BenchArgs {
    const args: BenchArgs = {
        suites: ['probes'],
        modes: [...EXECUTION_MODES],
        probes: 'all',
        workflows: 'all',
        repeats: 1,
        provider: 'anthropic',
        model: null,
        budgetUsd: null,
        runBudgetUsd: null,
        maxToolTurns: 15,
        maxContinuations: 3,
        runTimeoutMs: 420_000,
        followUps: 2,
        discoveryNote: true,
        outDir: null,
        name: null,
        envFile: null,
        database: DEFAULT_BENCH_DATABASE,
        freshDb: false,
        dropDbAfter: false,
        allowDevDb: false,
        keepWorkspace: false,
        dryRun: false,
        help: false,
    };

    for (let i = 0; i < argv.length; i += 1) {
        const flag = argv[i];
        switch (flag) {
            case '--suite': {
                const value = takeValue(argv, i, flag);
                i += 1;
                if (value === 'all') args.suites = ['probes', 'live'];
                else if (value === 'probes' || value === 'live') args.suites = [value];
                else throw new Error('--suite must be probes, live or all.');
                break;
            }
            case '--modes': {
                const modes = takeValue(argv, i, flag).split(',').map((m) => m.trim()).filter(Boolean);
                i += 1;
                const invalid = modes.filter((m) => !(EXECUTION_MODES as readonly string[]).includes(m));
                if (invalid.length > 0) throw new Error(`Unknown mode(s): ${invalid.join(', ')}.`);
                args.modes = modes as ExecutionMode[];
                break;
            }
            case '--probes': {
                const value = takeValue(argv, i, flag);
                i += 1;
                args.probes = value === 'all' ? 'all' : value.split(',').map((p) => p.trim()).filter(Boolean);
                break;
            }
            case '--workflows': {
                const value = takeValue(argv, i, flag);
                i += 1;
                args.workflows = value === 'all' ? 'all' : value.split(',').map((w) => w.trim()).filter(Boolean);
                break;
            }
            case '--repeats':
                args.repeats = Math.floor(parseNumber(takeValue(argv, i, flag), flag, 1));
                i += 1;
                break;
            case '--provider':
                args.provider = takeValue(argv, i, flag).toLowerCase();
                i += 1;
                break;
            case '--model':
                args.model = takeValue(argv, i, flag);
                i += 1;
                break;
            case '--budget-usd':
                args.budgetUsd = parseNumber(takeValue(argv, i, flag), flag, 0.01);
                i += 1;
                break;
            case '--run-budget-usd':
                args.runBudgetUsd = parseNumber(takeValue(argv, i, flag), flag, 0.01);
                i += 1;
                break;
            case '--max-tool-turns':
                args.maxToolTurns = Math.floor(parseNumber(takeValue(argv, i, flag), flag, 1));
                i += 1;
                break;
            case '--max-continuations':
                args.maxContinuations = Math.floor(parseNumber(takeValue(argv, i, flag), flag, 0));
                i += 1;
                break;
            case '--run-timeout-s':
                args.runTimeoutMs = Math.floor(parseNumber(takeValue(argv, i, flag), flag, 5)) * 1000;
                i += 1;
                break;
            case '--follow-ups':
                args.followUps = Math.floor(parseNumber(takeValue(argv, i, flag), flag, 0));
                i += 1;
                break;
            case '--out':
                args.outDir = takeValue(argv, i, flag);
                i += 1;
                break;
            case '--name':
                args.name = takeValue(argv, i, flag);
                i += 1;
                break;
            case '--env-file':
                args.envFile = takeValue(argv, i, flag);
                i += 1;
                break;
            case '--database':
                args.database = takeValue(argv, i, flag);
                i += 1;
                break;
            case '--no-discovery-note':
                args.discoveryNote = false;
                break;
            case '--fresh-db':
                args.freshDb = true;
                break;
            case '--drop-db-after':
                args.dropDbAfter = true;
                break;
            case '--allow-dev-db':
                args.allowDevDb = true;
                break;
            case '--keep-workspace':
                args.keepWorkspace = true;
                break;
            case '--dry-run':
                args.dryRun = true;
                break;
            case '--help':
            case '-h':
                args.help = true;
                break;
            default:
                throw new Error(`Unknown flag ${flag}. Run with --help.`);
        }
    }

    if (!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(args.database)) {
        throw new Error('--database must be a plain identifier (letters, digits, underscore).');
    }
    if (args.suites.includes('live') && args.budgetUsd === null && !args.help && !args.dryRun) {
        throw new Error('The live suite spends money on a real model: pass --budget-usd <n> as an explicit cap.');
    }
    return args;
}
