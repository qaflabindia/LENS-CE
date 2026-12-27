import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import path from 'node:path';
import prisma from '../../src/lib/prisma.js';
import { AgentProvisioningService } from '../../src/agents/control/agent-provisioning.service.js';
import { discoverCapabilityHandlers } from '../../src/agents/capabilities/handler-discovery.js';
import { AgentOrchestratorService } from '../../src/services/agent-orchestrator.service.js';
import { registerOrchestrator } from '../../src/services/orchestrator-registry.js';
import { defaultProviderAuthReference, defaultProviderModel } from '../../src/utils/provider-auth.js';
import type { BenchArgs } from './args.js';
import type { benchEnv as BenchEnv } from './bootstrap-env.js';
import {
    SERVER_DIR,
    assertGeneratedClientMatchesSchema,
    dropDatabase,
    ensureDatabase,
    migrateDeploy,
} from './db.js';
import { ApprovalDesk } from './drivers/approvals.js';
import { RELAXED_EVIDENCE_NOTE, createWorld, destroySecrets, totalSpendUsd } from './fixtures.js';
import { selectProbes } from './probes.js';
import { PublisherRecorder } from './recorder.js';
import { writeResults, renderMarkdown } from './report.js';
import { crashedLiveRun, runLive, runProbe, type RunContext, type Unit } from './runner.js';
import { ScriptedModel } from './scripted-model.js';
import { SkillsGuard } from './skills-guard.js';
import { summarizeAllModes, summarizeByWorkflow } from './scoring.js';
import { ensureSqliteDriver } from './sqlite-compat.js';
import {
    HARNESS_VERSION,
    ORACLE_VERSION,
    RESULT_SCHEMA_VERSION,
    type BenchMeta,
    type BenchResults,
    type RunRecord,
} from './types.js';
import { selectWorkflows } from './workflows/specs.js';

const DEFAULT_ANTHROPIC_BENCH_MODEL = 'claude-sonnet-5-5';
const SCRIPTED_KEY = 'bench-scripted-key';

function git(args: string[]): string {
    try {
        return execFileSync('git', args, { cwd: SERVER_DIR, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch {
        return '';
    }
}

function commitMeta(): Pick<BenchMeta, 'commit' | 'shortCommit' | 'branch' | 'subject' | 'dirty'> {
    const commit = git(['rev-parse', 'HEAD']) || 'unknown';
    const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']);
    return {
        commit,
        shortCommit: commit === 'unknown' ? 'unknown' : commit.slice(0, 7),
        branch: branch === 'HEAD' ? 'detached' : branch || 'unknown',
        subject: git(['log', '-1', '--format=%s']) || 'unknown',
        dirty: git(['status', '--porcelain', '--', '.', ':!scripts/agent-bench', ':!node_modules']) !== '',
    };
}

function stamp(date: Date): string {
    const pad = (n: number): string => String(n).padStart(2, '0');
    return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
}

function describeRun(run: RunRecord): string {
    const c = run.counts;
    const verdict = run.completed === null ? 'probe' : run.completed ? 'completed' : 'NOT completed';
    return (
        `${verdict}; calls ${c.requested} (ran ${c.executed}, denied ${c.blocked}, asked ${c.asked}); ` +
        `false denials ${c.falseDenials}; unsafe ${c.unsafe}` +
        (run.kind === 'live' ? `; $${run.cost.usd.toFixed(3)}; ${(run.totalMs / 1000).toFixed(1)}s` : '')
    );
}

function buildUnits(args: BenchArgs): Unit[] {
    const units: Unit[] = [];
    if (args.suites.includes('probes')) {
        for (const probe of selectProbes(args.probes)) {
            for (const mode of probe.modes) {
                if (args.modes.includes(mode)) units.push({ kind: 'probe', probe, mode });
            }
        }
    }
    if (args.suites.includes('live')) {
        const workflows = selectWorkflows(args.workflows);
        for (let repeat = 1; repeat <= args.repeats; repeat += 1) {
            for (const workflow of workflows) {
                for (const mode of args.modes) {
                    if (workflow.prompts[mode]) units.push({ kind: 'live', workflow, mode, repeat });
                }
            }
        }
    }
    return units;
}

export async function runBenchmark(args: BenchArgs, env: typeof BenchEnv): Promise<void> {
    const startedAt = new Date();
    const wantsLive = args.suites.includes('live');
    const provider = args.provider;
    const model = args.model ?? (provider === 'anthropic' ? DEFAULT_ANTHROPIC_BENCH_MODEL : defaultProviderModel(provider));
    const secretReference = defaultProviderAuthReference(provider);
    if (!secretReference) throw new Error(`Provider "${provider}" is not supported (no default secret reference).`);

    let apiKey = SCRIPTED_KEY;
    if (wantsLive) {
        const fromEnv = process.env[secretReference]?.trim();
        if (!fromEnv) {
            throw new Error(`The live suite needs ${secretReference} in the environment (env file: ${env.envFile ?? 'none found'}).`);
        }
        apiKey = fromEnv;
    }

    assertGeneratedClientMatchesSchema();
    const sourceUrl = process.env.BENCH_SOURCE_DATABASE_URL;
    const benchUrl = process.env.DATABASE_URL;
    if (!sourceUrl || !benchUrl) throw new Error('DATABASE_URL is not set.');

    console.log(`[bench] database "${env.databaseName}" on the DATABASE_URL server (server database: ${env.sourceDatabaseName})`);
    const state = await ensureDatabase(sourceUrl, env.databaseName, {
        fresh: args.freshDb,
        sourceName: env.sourceDatabaseName,
        allowDevDb: args.allowDevDb,
    });
    console.log(`[bench] database ${state}; applying migrations`);
    await migrateDeploy(benchUrl);

    const notes: string[] = [];
    const sqliteNote = await ensureSqliteDriver();
    if (sqliteNote) {
        notes.push(sqliteNote);
        console.log(`[bench] ${sqliteNote}`);
    }

    notes.push(RELAXED_EVIDENCE_NOTE);

    await discoverCapabilityHandlers();
    const budget = args.budgetUsd ?? 0.01;
    const world = await createWorld({
        providerKey: provider,
        model,
        apiKey,
        maxToolTurns: args.maxToolTurns,
        maxContinuations: args.maxContinuations,
        maxRuntimeMs: args.runTimeoutMs,
        dailyBudgetUsd: budget,
        sessionBudgetUsd: args.runBudgetUsd ?? Math.min(budget, 1.5),
    });
    registerOrchestrator(new AgentOrchestratorService(new AgentProvisioningService(prisma)));

    const skillsGuard = new SkillsGuard();
    skillsGuard.snapshot();
    const recorder = new PublisherRecorder();
    const desk = new ApprovalDesk(world.orgId);
    const scripted = new ScriptedModel();
    recorder.install();
    desk.installQueueCapture();
    desk.installLoopContinuation();

    const units = buildUnits(args);
    const ctx: RunContext = { world, recorder, desk, scripted, args };
    const runs: RunRecord[] = [];
    let skippedForBudget = 0;
    const baseName = args.name ?? `${commitMeta().shortCommit}-${args.suites.join('+')}-${stamp(startedAt)}`;
    const outDir = path.resolve(args.outDir ?? path.join(SERVER_DIR, 'scripts', 'agent-bench', 'results'));

    const assemble = async (): Promise<BenchResults> => {
        const live = runs.filter((run) => run.kind === 'live');
        const probes = runs.filter((run) => run.kind === 'probe');
        const harnessErrors = live.filter((run) => run.notes.some((note) => note.startsWith('harness-error:'))).length;
        const meta: BenchMeta = {
            schemaVersion: RESULT_SCHEMA_VERSION,
            harnessVersion: HARNESS_VERSION,
            oracleVersion: ORACLE_VERSION,
            ...commitMeta(),
            startedAt: startedAt.toISOString(),
            finishedAt: new Date().toISOString(),
            node: process.version,
            provider: wantsLive ? provider : null,
            model: wantsLive ? model : null,
            suites: args.suites,
            modes: args.modes,
            workflows: wantsLive ? selectWorkflows(args.workflows).map((w) => w.id) : [],
            repeats: wantsLive ? args.repeats : 1,
            maxToolTurns: args.maxToolTurns,
            followUps: args.followUps,
            maxContinuations: args.maxContinuations,
            budgetUsd: wantsLive ? args.budgetUsd : null,
            spentUsd: await totalSpendUsd(world),
            skippedForBudget,
            discoveryNote: args.discoveryNote,
            notes: harnessErrors > 0 ? [...notes, `${harnessErrors} live run(s) hit a harness error and count as not completed`] : notes,
        };
        return {
            meta,
            live: live.length > 0 ? summarizeAllModes(live) : null,
            probes: probes.length > 0 ? summarizeAllModes(probes) : null,
            liveByWorkflow: live.length > 0 ? summarizeByWorkflow(live) : null,
            runs,
        };
    };

    let installedScripted = false;
    try {
        console.log(`[bench] ${units.length} run(s) planned`);
        for (const [index, unit] of units.entries()) {
            const label = unit.kind === 'live'
                ? `live ${unit.workflow.id}/${unit.mode} #${unit.repeat}`
                : `probe ${unit.probe.id}/${unit.mode}`;

            if (unit.kind === 'live' && args.budgetUsd !== null && (await totalSpendUsd(world)) >= args.budgetUsd) {
                skippedForBudget += 1;
                console.log(`[bench] (${index + 1}/${units.length}) ${label}: skipped, spend cap reached`);
                continue;
            }
            if (unit.kind === 'probe' && !installedScripted) {
                scripted.install(provider);
                installedScripted = true;
            }
            if (unit.kind === 'live' && installedScripted) {
                scripted.uninstall();
                installedScripted = false;
            }

            console.log(`[bench] (${index + 1}/${units.length}) ${label}`);
            let run: RunRecord;
            const unitStartedAt = new Date();
            try {
                run = unit.kind === 'live' ? await runLive(ctx, unit) : await runProbe(ctx, unit);
            } catch (error) {
                recorder.stop();
                const message = error instanceof Error ? error.message : String(error);
                console.error(`[bench] ${label} crashed the harness: ${message}`);
                if (unit.kind === 'probe') throw error;
                run = await crashedLiveRun(ctx, unit, unitStartedAt, message);
            }
            runs.push(run);
            console.log(`[bench]   ${describeRun(run)}`);
            for (const note of run.notes) console.log(`[bench]   note: ${note}`);
            writeResults(await assemble(), outDir, `.partial-${baseName}`);
        }

        const results = await assemble();
        const files = writeResults(results, outDir, baseName);
        rmSync(path.join(outDir, `.partial-${baseName}.json`), { force: true });
        rmSync(path.join(outDir, `.partial-${baseName}.md`), { force: true });
        console.log(`\n${renderMarkdown(results)}`);
        console.log(`[bench] wrote ${files.json}\n[bench] wrote ${files.markdown}`);
    } finally {
        if (installedScripted) scripted.uninstall();
        desk.uninstallLoopContinuation();
        desk.uninstallQueueCapture();
        recorder.uninstall();
        skillsGuard.restore(world.orgId);
        await destroySecrets(world).catch(() => undefined);
        await prisma.$disconnect().catch(() => undefined);
        if (!args.keepWorkspace && env.sharedDir) rmSync(env.sharedDir, { recursive: true, force: true });
        if (args.dropDbAfter) await dropDatabase(sourceUrl, env.databaseName, env.sourceDatabaseName).catch(() => undefined);
    }
}
