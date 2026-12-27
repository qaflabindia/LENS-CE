#!/usr/bin/env node
/**
 * lens-doctor — LENS platform health, log diagnosis, ETA alerts, and admin ops CLI.
 *
 * Usage:
 *   npx tsx src/cli/doctor/index.ts dev|prod [flags]
 *
 * See: /docs/lens-doctor.md for full reference.
 */

import { createInterface } from 'readline';
import type { DoctorArgs, Env, FixItem } from './types.js';
import { devProfile } from './profiles/dev.js';
import { prodProfile } from './profiles/prod.js';
import { checkApi }      from './checks/api.js';
import { checkPostgres } from './checks/postgres.js';
import { checkRedis }    from './checks/redis.js';
import { checkBullMQ }   from './checks/bullmq.js';
import { checkKafka }    from './checks/kafka.js';
import { checkKuzu }     from './checks/kuzu.js';
import { checkDlt }      from './checks/dlt.js';
import { checkAgents }   from './checks/agents.js';
import { checkSecurity } from './checks/security.js';
import { analyzeLogs }   from './checks/logs.js';
import { runEta }        from './checks/eta.js';
import { buildSessionFixes, buildLeaseFixes } from './fix/sessions.js';
import { buildJobFixes }       from './fix/jobs.js';
import { buildMigrationFixes } from './fix/migrations.js';
import { runContainerConfig }  from './config/compose.js';
import { runVmResize, showCurrentVmConfig } from './config/vm.js';
import {
    renderDashboard, renderEta, renderLogs, renderFixPlan, renderFixResult,
} from './reporter.js';

// ── Args parser ───────────────────────────────────────────────────────────────

function parseArgs(argv: string[]): DoctorArgs {
    const args: DoctorArgs = {
        env:               'dev',
        security:          false,
        fix:               false,
        config:            false,
        deep:              false,
        json:              false,
        logs:              false,
        eta:               false,
        watch:             false,
        since:             '24h',
        errorsOnly:        false,
        apply:             false,
        confirmVmRestart:  false,
        runMigrations:     false,
        stuckThresholdMin: 120,
    };

    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        const next = argv[i + 1];

        if (a === 'dev' || a === 'prod') { args.env = a as Env; continue; }
        if (a === '--security')          { args.security = true; continue; }
        if (a === '--fix')               { args.fix = true; continue; }
        if (a === '--config')            { args.config = true; continue; }
        if (a === '--deep')              { args.deep = true; continue; }
        if (a === '--json')              { args.json = true; continue; }
        if (a === '--logs')              { args.logs = true; continue; }
        if (a === '--eta')               { args.eta = true; continue; }
        if (a === '--watch')             { args.watch = true; continue; }
        if (a === '--errors-only')       { args.errorsOnly = true; continue; }
        if (a === '--apply')             { args.apply = true; continue; }
        if (a === '--confirm-vm-restart'){ args.confirmVmRestart = true; continue; }
        if (a === '--run-migrations')    { args.runMigrations = true; continue; }
        if (a === '--since' && next)     { args.since = next; i++; continue; }
        if (a === '--service' && next)   { args.service = next; i++; continue; }
        if (a === '--container' && next) { args.container = next; i++; continue; }
        if (a === '--mem' && next)       { args.mem = next; i++; continue; }
        if (a === '--cpus' && next)      { args.cpus = parseFloat(next); i++; continue; }
        if (a === '--vm-cpu' && next)    { args.vmCpu = parseInt(next, 10); i++; continue; }
        if (a === '--vm-ram' && next)    { args.vmRam = parseInt(next, 10); i++; continue; }
        if (a === '--threshold' && next) { args.stuckThresholdMin = parseInt(next, 10); i++; continue; }
        if (a === '--help' || a === '-h') { printHelp(); process.exit(0); }
    }

    // --deep implies --logs and --eta
    if (args.deep) { args.logs = true; args.eta = true; }

    return args;
}

// ── Readline helper for confirmations ─────────────────────────────────────────

function makeReadline(): (question: string) => Promise<string> {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    return (q: string) => new Promise((res) => rl.question(q, (a) => res(a)));
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
    const args    = parseArgs(process.argv.slice(2));
    const profile = args.env === 'prod' ? prodProfile() : devProfile();
    const rl      = makeReadline();

    // ── Config mode (show current + apply changes) ────────────────────────────
    if (args.config) {
        await showCurrentVmConfig(profile);

        if (args.vmCpu && args.vmRam) {
            await runVmResize(profile, {
                vmCpu:          args.vmCpu,
                vmRamGb:        args.vmRam,
                confirmRestart: args.confirmVmRestart,
                readline:       rl,
            });
            return;
        }

        if (args.container && (args.mem || args.cpus !== undefined)) {
            await runContainerConfig(
                profile,
                [{ container: args.container, mem: args.mem, cpus: args.cpus }],
                args.apply,
                rl,
            );
        }
        return;
    }

    // ── Health checks (always runs) ───────────────────────────────────────────
    console.log(
        args.json
            ? ''
            : `\nRunning ${args.env} health checks...`,
    );

    const [
        apiResult,
        pgResults,
        redisResults,
        bullmqResults,
        kafkaResults,
        kuzuResults,
        dltResults,
        agentResults,
    ] = await Promise.all([
        checkApi(profile).then((r) => [r]),
        checkPostgres(profile),
        checkRedis(profile),
        checkBullMQ(profile),
        checkKafka(profile),
        checkKuzu(profile),
        checkDlt(profile),
        checkAgents(profile, args.stuckThresholdMin),
    ]);

    let allResults = [
        ...apiResult,
        ...pgResults,
        ...redisResults,
        ...bullmqResults,
        ...kafkaResults,
        ...kuzuResults,
        ...dltResults,
        ...agentResults,
    ];

    if (args.security) {
        const secResults = await checkSecurity(profile);
        allResults = [...allResults, ...secResults];
    }

    renderDashboard(allResults, args.env, args.json);

    // ── Log analysis ──────────────────────────────────────────────────────────
    if (args.logs) {
        if (!args.json) console.log(`Analysing logs (--since ${args.since})...`);
        const logAnalysis = await analyzeLogs(
            profile,
            args.since,
            args.service,
            args.errorsOnly,
        );
        renderLogs(logAnalysis.digests, logAnalysis.causalChains, args.since, args.json);
    }

    // ── ETA alerts ────────────────────────────────────────────────────────────
    if (args.eta) {
        if (!args.json) console.log('Computing ETA projections...');
        const etaAlerts = await runEta(profile);
        renderEta(etaAlerts, args.json);
    }

    // ── Fix mode ──────────────────────────────────────────────────────────────
    if (args.fix) {
        const fixItems: FixItem[] = [
            ...await buildSessionFixes(profile, args.stuckThresholdMin),
            ...await buildLeaseFixes(profile),
            ...await buildJobFixes(profile),
            ...await buildMigrationFixes(profile, args.runMigrations),
        ];

        renderFixPlan(fixItems.map((f) => ({ id: f.id, description: f.description, impact: f.impact })));

        if (fixItems.length > 0) {
            const ans = await rl('\nProceed? [y/N] ');
            if (ans.trim().toLowerCase() === 'y') {
                console.log('\nApplying fixes...');
                for (const item of fixItems) {
                    const result = await item.execute();
                    renderFixResult(item.id, result);
                }
                console.log('\nRe-running affected checks...');
                const recheck = [
                    ...await checkAgents(profile, args.stuckThresholdMin),
                    ...await checkBullMQ(profile),
                ];
                renderDashboard(recheck, args.env, args.json);
            } else {
                console.log('Fix aborted.');
            }
        }
    }

    // Exit code: 1 if any critical, 0 otherwise
    const hasCritical = allResults.some((r) => r.severity === 'critical');
    process.exit(hasCritical ? 1 : 0);
}

// ── Help ──────────────────────────────────────────────────────────────────────

function printHelp(): void {
    console.log(`
lens-doctor  —  LENS platform health, log diagnosis, ETA alerts, and admin ops

Usage:
  npx tsx src/cli/doctor/index.ts <env> [flags]

Environments:
  dev          Target local docker-compose stack (default)
  prod         Target GCP lens-vm via gcloud compute ssh (needs GCP_PROJECT)

Mode flags (combinable):
  --security       Run security audit checks
  --fix            Auto-remediate safe issues (plan → confirm → execute)
  --config         Enter resource configuration mode
  --deep           Full trace: --logs + --eta + all checks
  --logs           Log digest for all services
  --eta            ETA projections for capacity metrics
  --watch          Live log tail with pattern alerts

Options:
  --since <T>      Log window: 1h, 4h, 24h (default), 7d
  --service <S>    Filter log analysis to one service
  --errors-only    Suppress WARN lines in log output
  --threshold <N>  Stuck-session age in minutes (default 120)
  --json           Machine-readable JSON output

Config flags (use with --config):
  --vm-cpu <N>              Set VM vCPU count (requires --confirm-vm-restart)
  --vm-ram <N>              Set VM RAM in GB (requires --confirm-vm-restart)
  --confirm-vm-restart      Required to execute VM resize (causes downtime)
  --container <NAME>        Target container for resource limits
  --mem <SIZE>              Memory limit: 512m, 2g, etc.
  --cpus <N>                CPU limit (decimal: 0.5, 1.5, 2.0)
  --apply                   Write changes and recreate containers

Fix flags:
  --run-migrations          Allow prisma migrate deploy in --fix mode

Examples:
  lens-doctor dev                                 # Morning dashboard
  lens-doctor prod --deep                         # Full trace
  lens-doctor prod --logs --since 4h             # Last 4h logs
  lens-doctor prod --security                     # Security audit
  lens-doctor prod --fix                          # Fix detected issues
  lens-doctor prod --config                       # Show current resources
  lens-doctor prod --config --container lens_api --mem 2g --apply
  lens-doctor prod --config --vm-cpu 4 --vm-ram 16 --confirm-vm-restart

Documentation: /docs/lens-doctor.md
`);
}

// ── Entrypoint ────────────────────────────────────────────────────────────────

main().catch((err) => {
    console.error(`\nlens-doctor: fatal error — ${err.message}`);
    if (process.env.DEBUG) console.error(err.stack);
    process.exit(2);
});
