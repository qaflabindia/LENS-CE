/**
 * environment_setup capability
 *
 * Three actions:
 *   inspect  — snapshot current environment state (pip freeze + npm list + dpkg)
 *   plan     — call the DSPy planner to produce a shell command sequence for the task
 *   execute  — run a planned sequence of shell commands with safety checks
 *
 * The hardcoded package-manager menu from the first version is intentionally gone.
 * Reasoning about WHAT to install belongs to the DSPy planner (planner.py).
 * TypeScript owns only: sandboxing, org isolation, timeout, blocklist, audit trail.
 */

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CAPABILITY_NAMES } from '../../constants.js';
import { registerCapability } from '../capability.registry.js';
import { ok, fail } from '../helpers.js';
import { buildSafeEnv, getTenantSharedRoot } from './shared-paths.js';

const execFileAsync = promisify(execFile);
const MAX_OUTPUT_CHARS = 40000;
const PLAN_TIMEOUT_MS = 60000;
const EXEC_TIMEOUT_MS = 300000;
const MAX_COMMANDS = 20;
const MAX_COMMAND_LEN = 1000;

// Read paths at call time so tests can override via env vars without reloading the module.
function getSeedPython(): string {
    // LENS_TEST_PYTHON_BIN: full path to python executable (used in tests)
    if (process.env.LENS_TEST_PYTHON_BIN) return process.env.LENS_TEST_PYTHON_BIN;
    const venv = process.env.LENS_PYTHON_SEED_VENV;
    return venv ? path.join(venv, 'bin', 'python') : '/opt/lens-python/bin/python';
}

function getPlannerScript(): string {
    if (process.env.LENS_PLANNER_SCRIPT) return process.env.LENS_PLANNER_SCRIPT;
    return path.join(
        path.dirname(fileURLToPath(import.meta.url)),
        '../../../skills/environment-planner/planner.py',
    );
}

// ── Safety blocklist ──────────────────────────────────────────────────────────
// Defense-in-depth: primary access control is the environment_admin toolset.
// These patterns catch accidental or confused commands from the planner.
const BLOCKED: RegExp[] = [
    /\brm\s+-[a-z]*r[a-z]*f?\s+\/(?!\S)/,  // rm -rf /
    /\brm\s+-[a-z]*f[a-z]*r?\s+\/(?!\S)/,  // rm -fr /
    /\bdd\b.*\bof=\/dev\//,                  // dd to raw device
    /\bmkfs\b/,                              // format filesystem
    /\bshred\b.*\/dev\//,                    // shred device
    />\s*\/etc\/(?:passwd|shadow|sudoers)/,  // overwrite critical system files
    /\bkill\s+-9\s+1\b/,                    // kill init/PID 1
    /curl\s+.*\|\s*(?:bash|sh|python)/,     // pipe-to-shell (use explicit steps)
    /wget\s+.*-O\s*-.*\|\s*(?:bash|sh)/,   // pipe-to-shell (wget variant)
];

export function checkSafety(commands: string[]): string | null {
    if (!Array.isArray(commands) || commands.length === 0)
        return 'commands must be a non-empty array.';
    if (commands.length > MAX_COMMANDS)
        return `commands is limited to ${MAX_COMMANDS} entries per execution.`;
    for (const cmd of commands) {
        if (typeof cmd !== 'string' || !cmd.trim())
            return 'Each command must be a non-empty string.';
        if (cmd.length > MAX_COMMAND_LEN)
            return `Command exceeds ${MAX_COMMAND_LEN} character limit: ${cmd.slice(0, 80)}…`;
        const hit = BLOCKED.find((re) => re.test(cmd));
        if (hit) return `Command blocked by safety policy: ${cmd.slice(0, 120)}`;
    }
    return null;
}

function truncate(s: string) {
    return s.length > MAX_OUTPUT_CHARS
        ? s.slice(0, MAX_OUTPUT_CHARS) + '\n…(truncated)'
        : s;
}

// ── Action: inspect ───────────────────────────────────────────────────────────
// Returns current pip freeze + npm global list + installed apt packages.
// The agent passes this output to the plan action as current_env_state.
async function inspectEnv(root: string) {
    const baseEnv = buildSafeEnv(undefined, { PATH: process.env.PATH ?? '' });
    const venvPython = path.join(root, '.venv', 'bin', 'python');

    const [pip, npm, apt] = await Promise.allSettled([
        execFileAsync(venvPython, ['-m', 'pip', 'freeze'], {
            timeout: 15000, maxBuffer: 2 * 1024 * 1024, env: baseEnv,
        }).then((r) => r.stdout.trim()),
        execFileAsync('npm', ['list', '-g', '--depth=0', '--parseable'], {
            timeout: 15000, maxBuffer: 1024 * 1024, env: baseEnv,
        }).then((r) => r.stdout.trim()),
        execFileAsync('dpkg-query', ['-W', '-f=${Package}=${Version}\n'], {
            timeout: 15000, maxBuffer: 2 * 1024 * 1024, env: baseEnv,
        }).then((r) => r.stdout.trim()),
    ]);

    return {
        pipFreeze:    pip.status === 'fulfilled'  ? pip.value  : `(unavailable: ${(pip as PromiseRejectedResult).reason?.message})`,
        npmGlobal:    npm.status === 'fulfilled'  ? npm.value  : `(unavailable: ${(npm as PromiseRejectedResult).reason?.message})`,
        aptPackages:  apt.status === 'fulfilled'  ? apt.value  : `(unavailable: ${(apt as PromiseRejectedResult).reason?.message})`,
    };
}

// ── Action: plan ──────────────────────────────────────────────────────────────
// Calls the DSPy planner as a subprocess.  The planner reasons about the task
// and returns an ordered command list plus a verification command.
async function callPlanner(opts: {
    taskDescription: string;
    requiredPackages: string;
    currentEnvState: string;
    previousErrors: string;
    apiKey: string;
    optimizedPath?: string;
}) {
    const args = [
        getPlannerScript(),
        '--task', opts.taskDescription,
        '--packages', opts.requiredPackages,
        '--env-state', opts.currentEnvState.slice(0, 8000),  // guard context size
        '--errors', opts.previousErrors,
    ];
    if (opts.optimizedPath) args.push('--optimized-path', opts.optimizedPath);

    const env = buildSafeEnv(undefined, {
        PATH: process.env.PATH ?? '',
        HOME: process.env.HOME ?? '/root',
        // Pass API key so DSPy can call the LLM
        ANTHROPIC_API_KEY: opts.apiKey,
        OPENAI_API_KEY: process.env.OPENAI_API_KEY ?? '',
    });

    const result = await execFileAsync(getSeedPython(), args, {
        timeout: PLAN_TIMEOUT_MS,
        maxBuffer: 1024 * 1024,
        env,
    });

    return JSON.parse(result.stdout) as {
        commands: string[];
        reasoning: string;
        verification_command: string;
    };
}

// ── Action: execute ───────────────────────────────────────────────────────────
// Runs each command via sh -c, capturing stdout/stderr per command.
// Stops on first failure (non-zero exit).
async function executeCommands(commands: string[], root: string, timeoutMs: number) {
    await mkdir(root, { recursive: true });

    const baseEnv = buildSafeEnv(undefined, {
        PATH: process.env.PATH ?? '',
        HOME: process.env.HOME ?? '/root',
        DEBIAN_FRONTEND: 'noninteractive',
        VIRTUAL_ENV: path.join(root, '.venv'),
        PYTHONNOUSERSITE: '1',
    });

    const results: Array<{ command: string; exitCode: number; stdout: string; stderr: string }> = [];
    const perCommandTimeout = Math.floor(timeoutMs / commands.length);

    for (const cmd of commands) {
        try {
            const r = await execFileAsync('sh', ['-c', cmd], {
                cwd: root,
                timeout: perCommandTimeout,
                maxBuffer: 4 * 1024 * 1024,
                env: baseEnv,
            });
            results.push({
                command: cmd,
                exitCode: 0,
                stdout: truncate(r.stdout),
                stderr: r.stderr.slice(0, 2000),
            });
        } catch (err: unknown) {
            const e = err as { code?: number | string; stdout?: string; stderr?: string; killed?: boolean };
            results.push({
                command: cmd,
                exitCode: typeof e.code === 'number' ? e.code : 1,
                stdout: (e.stdout ?? '').slice(0, 1000),
                stderr: (e.stderr ?? '').slice(0, 4000),
            });
            // Stop on first failure — let the agent re-plan
            return { results, stoppedAt: cmd, succeeded: false };
        }
    }
    return { results, stoppedAt: null, succeeded: true };
}

// ── Registration ──────────────────────────────────────────────────────────────

registerCapability(
    {
        name: CAPABILITY_NAMES.ENVIRONMENT_SETUP,
        description: [
            'Admin-only environment setup for any tech stack. Three actions:',
            '"inspect" — snapshot current pip/npm/apt state (run first).',
            '"plan" — give the DSPy planner your task and required packages; it returns the exact shell commands to run.',
            '"execute" — run the planned command sequence; stops on first error.',
            'Workflow: inspect → plan → execute → verify. The planner reasons about what to install; this capability executes safely.',
        ].join(' '),
        inputSchema: {
            type: 'object',
            properties: {
                action: {
                    type: 'string',
                    enum: ['inspect', 'plan', 'execute'],
                    description: '"inspect" snapshots environment state. "plan" calls the DSPy planner to generate commands. "execute" runs a command list.',
                },
                taskDescription: {
                    type: 'string',
                    description: 'For plan: what the agent is trying to accomplish. E.g. "process CSV files with pandas and generate charts with matplotlib".',
                },
                requiredPackages: {
                    type: 'string',
                    description: 'For plan: imports or packages the task code requires, from code inspection or error messages.',
                },
                currentEnvState: {
                    type: 'string',
                    description: 'For plan: paste the inspect action output here so the planner avoids re-installing already-present packages.',
                },
                previousErrors: {
                    type: 'string',
                    description: 'For plan: any prior install or import errors. Empty string if this is the first attempt.',
                },
                commands: {
                    type: 'array',
                    items: { type: 'string' },
                    description: 'For execute: the ordered list of shell commands returned by the plan action.',
                },
                verificationCommand: {
                    type: 'string',
                    description: 'For execute: optional command that exits 0 if setup succeeded (from plan output). Run after execute to confirm.',
                },
                timeoutMs: {
                    type: 'integer',
                    description: 'Execution timeout in milliseconds for execute action. Defaults to 300000.',
                    minimum: 5000,
                    maximum: 600000,
                    default: EXEC_TIMEOUT_MS,
                },
            },
            required: ['action'],
            additionalProperties: false,
        },
        allowedRoles: ['DOER', 'REVIEWER'],
        idempotent: false,
        mutatesTask: false,
        riskLevel: 'ADMIN',
        toolset: 'environment_admin',
        requires: { toolsets: ['environment_admin'] },
        setup: {
            missingMessage: 'environment_setup requires the environment_admin toolset. Enable it for admin sessions only.',
            instructions: 'Add "environment_admin" to LENS_ENABLED_TOOLSETS. This toolset grants full system access — restrict to admin-invoked agent sessions.',
            selfServiceable: true,
            configKey: 'LENS_ENABLED_TOOLSETS',
        },
        maxOutputChars: MAX_OUTPUT_CHARS,
    },
    async (call) => {
        const {
            action,
            taskDescription = '',
            requiredPackages = '',
            currentEnvState = '',
            previousErrors = '',
            commands,
            verificationCommand,
            timeoutMs = EXEC_TIMEOUT_MS,
        } = call.input as {
            action: 'inspect' | 'plan' | 'execute';
            taskDescription?: string;
            requiredPackages?: string;
            currentEnvState?: string;
            previousErrors?: string;
            commands?: string[];
            verificationCommand?: string;
            timeoutMs?: number;
        };

        const root = getTenantSharedRoot(call.orgId);

        try {
            if (action === 'inspect') {
                const state = await inspectEnv(root);
                return ok({ action, ...state });
            }

            if (action === 'plan') {
                if (!taskDescription.trim())
                    return fail('taskDescription is required for the plan action.', 'INVALID_INPUT', false);

                // Resolve API key from org-level env — same key the agent's LLM uses.
                const apiKey = process.env.ANTHROPIC_API_KEY ?? process.env.OPENAI_API_KEY ?? '';

                const optimizedPath = process.env.LENS_GEPA_PATH
                    ? path.join(process.env.LENS_GEPA_PATH, 'environment-planner', 'optimized.json')
                    : undefined;

                const plan = await callPlanner({
                    taskDescription,
                    requiredPackages,
                    currentEnvState,
                    previousErrors,
                    apiKey,
                    optimizedPath,
                });

                const safetyError = checkSafety(plan.commands);
                if (safetyError) {
                    return fail(`Planner returned unsafe commands: ${safetyError}`, 'SAFETY_BLOCKED', false);
                }

                return ok({
                    action,
                    commands: plan.commands,
                    reasoning: plan.reasoning,
                    verificationCommand: plan.verification_command,
                    commandCount: plan.commands.length,
                });
            }

            if (action === 'execute') {
                if (!Array.isArray(commands)) {
                    return fail('commands array is required for the execute action.', 'INVALID_INPUT', false);
                }
                const safetyError = checkSafety(commands);
                if (safetyError) return fail(safetyError, 'SAFETY_BLOCKED', false);

                const safeTimeout = Math.min(Math.max(timeoutMs, 5000), 600000);
                const execution = await executeCommands(commands, root, safeTimeout);

                // If a verificationCommand was provided, run it now.
                let verification: { exitCode: number; stdout: string; stderr: string } | undefined;
                if (verificationCommand && execution.succeeded) {
                    try {
                        const vr = await execFileAsync('sh', ['-c', verificationCommand], {
                            cwd: root,
                            timeout: 30000,
                            maxBuffer: 256 * 1024,
                            env: buildSafeEnv(undefined, {
                                PATH: process.env.PATH ?? '',
                                VIRTUAL_ENV: path.join(root, '.venv'),
                                PYTHONNOUSERSITE: '1',
                            }),
                        });
                        verification = { exitCode: 0, stdout: vr.stdout.trim(), stderr: vr.stderr.trim() };
                    } catch (err: unknown) {
                        const e = err as { code?: number | string; stderr?: string };
                        verification = {
                            exitCode: typeof e.code === 'number' ? e.code : 1,
                            stdout: '',
                            stderr: (e.stderr ?? '').slice(0, 1000),
                        };
                    }
                }

                return ok({
                    action,
                    succeeded: execution.succeeded && (verification ? verification.exitCode === 0 : true),
                    commandResults: execution.results,
                    stoppedAt: execution.stoppedAt,
                    verification,
                }, execution.succeeded);
            }

            return fail(`Unknown action "${action}".`, 'INVALID_INPUT', false);

        } catch (err: unknown) {
            const e = err as { message?: string; stdout?: string; stderr?: string; code?: number | string; killed?: boolean };
            const msg = [
                `environment_setup ${action} failed${e.killed ? ' (timed out)' : ''}`,
                e.stderr ? `\nstderr:\n${(e.stderr).slice(-4000)}` : '',
                e.stdout ? `\nstdout:\n${(e.stdout).slice(-1000)}` : '',
                e.message && !e.stderr ? `\n${e.message}` : '',
            ].filter(Boolean).join('');
            return fail(msg, 'ENVIRONMENT_SETUP_FAILED', false);
        }
    },
);
