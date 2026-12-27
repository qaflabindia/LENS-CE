import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { CAPABILITY_NAMES } from '../../constants.js';
import { registerCapability } from '../capability.registry.js';
import { ok, fail } from '../helpers.js';
import { buildSafeEnv, getTenantSharedRoot, resolveWorkspaceRoot, resolveExistingPathWithin, workspacePathGuard } from './shared-paths.js';
import { tenantPythonEnv, tenantPythonExecutable } from './python-environment.js';
import { RuntimeFilePolicyService } from '../../governance/runtime-file-policy.service.js';
import type { AgentCapabilityResult } from '../capability.types.js';

const execFileAsync = promisify(execFile);
const MAX_OUTPUT_CHARS = 20000;

async function resolveScript(workspaceRoot: string, filePath: string): Promise<string | null> {
    return resolveExistingPathWithin(workspaceRoot, filePath);
}

async function commandFor(filePath: string, tenantRoot: string): Promise<{ command: string; args: string[]; env: Record<string, string> } | null> {
    if (filePath.endsWith('.js') || filePath.endsWith('.cjs') || filePath.endsWith('.mjs')) {
        return { command: process.execPath, args: [], env: buildSafeEnv(path.join(process.cwd(), 'node_modules')) };
    }
    if (filePath.endsWith('.py')) {
        const { python, usingVenv } = await tenantPythonExecutable(tenantRoot);
        return { command: python, args: [], env: tenantPythonEnv(tenantRoot, usingVenv) };
    }
    return null;
}

registerCapability(
    {
        name: CAPABILITY_NAMES.CODE_RUN_SCRIPT,
        description: 'Run an agent-authored Node.js or Python script from the agent workspace root. Use this after writing a task-specific adapter or data-processing script with code_write_file. Execution is workspace-scoped and time-limited.',
        inputSchema: {
            type: 'object',
            properties: {
                filePath: {
                    type: 'string',
                    description: 'Script path relative to the workspace root, ending in .js, .cjs, .mjs, or .py.',
                },
                args: {
                    type: 'array',
                    items: { type: 'string' },
                    description: 'Optional script arguments. Arguments are passed without a shell.',
                },
                timeoutMs: {
                    type: 'integer',
                    description: 'Execution timeout in milliseconds. Defaults to 30000, max 120000.',
                    minimum: 1000,
                    maximum: 120000,
                    default: 30000,
                },
            },
            required: ['filePath'],
            additionalProperties: false,
        },
        allowedRoles: ['DOER', 'REVIEWER'],
        idempotent: false,
        mutatesTask: false,
        riskLevel: 'WRITE',
        inputGuard: workspacePathGuard('filePath'),
        toolset: 'coding',
        requires: { toolsets: ['code_executor'] },
        setup: {
            missingMessage: 'code_run_script requires the code_executor toolset.',
            instructions: 'Add "code_executor" to LENS_ENABLED_TOOLSETS and restart the LENS server. Ensure the server runs in a sandboxed environment before enabling.',
            selfServiceable: true,
            configKey: 'LENS_ENABLED_TOOLSETS',
        },
        maxOutputChars: MAX_OUTPUT_CHARS,
    },
    async (call, _ctx) => {
        const { filePath, args = [], timeoutMs = 30000 } = call.input as {
            filePath: string;
            args?: string[];
            timeoutMs?: number;
        };

        const workspaceRoot = await resolveWorkspaceRoot(call.workspaceRootId, call.orgId, call.workspaceUserId ?? undefined);
        const scriptPath = await resolveScript(workspaceRoot, filePath);
        if (!scriptPath) {
            return fail('Script path must stay inside the workspace root.', 'INVALID_INPUT', false);
        }

        // Python venv is always at the tenant level, not scoped to personal/cluster workspace
        const tenantRoot = getTenantSharedRoot(call.orgId);
        const command = await commandFor(filePath, tenantRoot);
        if (!command) {
            return fail('Only Node.js (.js/.cjs/.mjs) and Python (.py) scripts can be executed.', 'INVALID_INPUT', false);
        }

        const policyBlock = await RuntimeFilePolicyService.assertExecutionAllowed(call);
        if (policyBlock) {
            return fail(policyBlock, 'PROTECTED_INPUT_INTEGRITY_FAILED', false);
        }

        const safeTimeout = Math.min(Math.max(timeoutMs, 1000), 120000);
        let executionResult: AgentCapabilityResult;
        try {
            const result = await execFileAsync(
                command.command,
                [...command.args, scriptPath, ...args],
                {
                    cwd: workspaceRoot,
                    timeout: safeTimeout,
                    maxBuffer: 1024 * 1024,
                    env: command.env,
                },
            );
            const stdout = result.stdout.slice(0, MAX_OUTPUT_CHARS);
            const stderr = result.stderr.slice(0, MAX_OUTPUT_CHARS);
            executionResult = ok({
                filePath,
                exitCode: 0,
                stdout,
                stderr,
                truncated: result.stdout.length > stdout.length || result.stderr.length > stderr.length,
            });
        } catch (err: unknown) {
            const e = err as { message?: string; stdout?: string; stderr?: string; code?: number | string; killed?: boolean };
            const fullStderr = (e.stderr ?? '').trim();
            const fullStdout = (e.stdout ?? '').trim();
            const stderr = fullStderr.slice(0, 4000);
            const stdout = fullStdout.slice(0, 1000);
            const missingModule = /ModuleNotFoundError: No module named ['"]([A-Za-z0-9_.-]+)['"]/.exec(stderr)?.[1];
            const recovery = missingModule
                ? `\nRecovery: call python_environment with ${JSON.stringify({ action: 'install', packages: [missingModule] })}, then retry code_run_script with ${JSON.stringify({ filePath })}. Do not create or run a pip setup script.`
                : '';
            const errorMessage = [
                `Script failed${e.killed ? ' (timed out)' : ''} — exit ${e.code ?? 'unknown'}`,
                stderr ? `\nstderr:\n${stderr}` : '',
                stdout ? `\nstdout:\n${stdout}` : '',
                recovery,
            ].filter(Boolean).join('');
            executionResult = {
                ...fail(errorMessage, 'SCRIPT_FAILED', Boolean(missingModule)),
                metadata: {
                    diagnosticEvidence: [
                        e.message,
                        fullStderr ? `stderr:\n${fullStderr}` : null,
                        fullStdout ? `stdout:\n${fullStdout}` : null,
                    ].filter(Boolean).join('\n'),
                },
            };
        }

        const integrity = await RuntimeFilePolicyService.verifyAfterExecution(call);
        if (!integrity.ok) {
            return {
                ...fail(
                    `Runtime policy detected a protected-input mutation and restored the affected file. ${integrity.violations.map((violation) => `${violation.path}: restored=${violation.restored}`).join('; ')}.`,
                    'PROTECTED_INPUT_MUTATION_REVERTED',
                    false,
                ),
                stateChanged: true,
                metadata: {
                    executionResult,
                    violations: integrity.violations,
                },
            };
        }
        return executionResult;
    },
);
