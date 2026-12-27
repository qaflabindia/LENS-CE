import { access, mkdir, writeFile } from 'node:fs/promises';
import { constants as fsConstants } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { CAPABILITY_NAMES } from '../../constants.js';
import { registerCapability } from '../capability.registry.js';
import { ok, fail } from '../helpers.js';
import { buildSafeEnv, ensureTenantSharedPaths } from './shared-paths.js';

const execFileAsync = promisify(execFile);
const MAX_OUTPUT_CHARS = 20000;
const DEFAULT_TIMEOUT_MS = 300000;
const MAX_TIMEOUT_MS = 600000;
const DEFAULT_SEED_PYTHON = '/opt/lens-python/bin/python';
export const DEFAULT_PYTHON_PACKAGES = [
    'pandas',
    'numpy',
    'openpyxl',
    'xlsxwriter',
    'xlrd',
    'matplotlib',
    'seaborn',
] as const;
export const DEFAULT_PYTHON_PACKAGE_VERSIONS: Record<(typeof DEFAULT_PYTHON_PACKAGES)[number], string> = {
    pandas: '3.0.5',
    numpy: '2.4.6',
    openpyxl: '3.1.5',
    xlsxwriter: '3.2.9',
    xlrd: '2.0.2',
    matplotlib: '3.11.1',
    seaborn: '0.13.2',
};
export const DEFAULT_PYTHON_PACKAGE_SPECS = DEFAULT_PYTHON_PACKAGES.map(
    (packageName) => `${packageName}==${DEFAULT_PYTHON_PACKAGE_VERSIONS[packageName]}`,
);
const PYTHON_BASELINE_VERSION = '2';

function baselineVersionMismatches(packages: Record<string, string>): string[] {
    return DEFAULT_PYTHON_PACKAGES.filter(
        (packageName) => packages[packageName] !== DEFAULT_PYTHON_PACKAGE_VERSIONS[packageName],
    ).map(
        (packageName) => `${packageName}=${packages[packageName] ?? 'missing'} (expected ${DEFAULT_PYTHON_PACKAGE_VERSIONS[packageName]})`,
    );
}

// Pre-downloaded wheel cache baked into the Docker image by the Dockerfile.
// Using --find-links here means pip resolves from the cache first (instant,
// no network) and falls back to PyPI only for packages not in the cache.
const WHEEL_CACHE = '/opt/lens-python-wheels';

// get-pip.py bootstrap path — bundled in the image as a last resort when
// neither ensurepip nor a working pip is present in the venv.
const GET_PIP_URL = 'https://bootstrap.pypa.io/get-pip.py';

const PACKAGE_SPEC_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*(\[[A-Za-z0-9_,.-]+\])?([<>=!~]=?[A-Za-z0-9.*+!_-]+(,[<>=!~]=?[A-Za-z0-9.*+!_-]+)*)?$/;

export function tenantVenvPath(root: string): string {
    return path.join(root, '.venv');
}

export function tenantVenvPython(root: string): string {
    const executable = process.platform === 'win32' ? 'python.exe' : 'python';
    const binDir = process.platform === 'win32' ? 'Scripts' : 'bin';
    return path.join(tenantVenvPath(root), binDir, executable);
}

export function tenantPythonBaselineMarker(root: string): string {
    return path.join(tenantVenvPath(root), `.lens-python-baseline-${PYTHON_BASELINE_VERSION}`);
}

export async function tenantPythonExecutable(root: string): Promise<{ python: string; usingVenv: boolean }> {
    const venvPython = tenantVenvPython(root);
    try {
        await access(venvPython, fsConstants.X_OK);
        await access(tenantPythonBaselineMarker(root), fsConstants.R_OK);
        return { python: venvPython, usingVenv: true };
    } catch {
        const seedPython = process.env.LENS_PYTHON_SEED_EXECUTABLE?.trim() || DEFAULT_SEED_PYTHON;
        try {
            await access(seedPython, fsConstants.X_OK);
            return { python: seedPython, usingVenv: false };
        } catch {
            return { python: 'python3', usingVenv: false };
        }
    }
}

export function tenantPythonEnv(root: string, includeVenv = true): Record<string, string> {
    if (!includeVenv) return buildSafeEnv();

    const venv = tenantVenvPath(root);
    const binDir = process.platform === 'win32' ? 'Scripts' : 'bin';
    const venvBin = path.join(venv, binDir);
    const currentPath = process.env.PATH ?? '';
    return buildSafeEnv(undefined, {
        PATH: currentPath ? `${venvBin}${path.delimiter}${currentPath}` : venvBin,
        VIRTUAL_ENV: venv,
        PYTHONNOUSERSITE: '1',
    });
}

// Ensures a per-tenant venv exists at <root>/.venv and that pip is operational
// inside it.  On Debian slim, 'python3 -m venv' can produce a venv without pip
// if python3-venv was not installed at image build time — this function detects
// and repairs that state using ensurepip, then falls back to get-pip.py.
export async function ensureTenantVenv(root: string, timeoutMs: number): Promise<string> {
    const venvPython = tenantVenvPython(root);
    const venvPath = tenantVenvPath(root);

    let needsPipBootstrap = false;

    try {
        await access(venvPython, fsConstants.X_OK);
        // Venv exists — verify pip is usable inside it.
        try {
            await execFileAsync(venvPython, ['-m', 'pip', '--version'], {
                cwd: root,
                timeout: 10000,
                maxBuffer: 64 * 1024,
                env: buildSafeEnv(),
            });
        } catch {
            // Venv exists but pip is absent (Debian slim venv created without ensurepip).
            needsPipBootstrap = true;
        }
    } catch {
        // Venv does not exist — create it.
        await mkdir(root, { recursive: true });
        await execFileAsync('python3', ['-m', 'venv', venvPath], {
            cwd: root,
            timeout: timeoutMs,
            maxBuffer: 1024 * 1024,
            env: buildSafeEnv(),
        });
        needsPipBootstrap = true;
    }

    if (needsPipBootstrap) {
        // Attempt 1: ensurepip (available when python3-venv is installed).
        let bootstrapped = false;
        try {
            await execFileAsync(venvPython, ['-m', 'ensurepip', '--upgrade'], {
                cwd: root,
                timeout: 60000,
                maxBuffer: 1024 * 1024,
                env: buildSafeEnv(),
            });
            bootstrapped = true;
        } catch {
            // ensurepip not available — fall through to get-pip.py.
        }

        if (!bootstrapped) {
            // Attempt 2: fetch get-pip.py and run it inside the venv.
            const getPipPath = '/tmp/lens-get-pip.py';
            await execFileAsync('curl', ['-fsSL', GET_PIP_URL, '-o', getPipPath], {
                timeout: 30000,
                maxBuffer: 64 * 1024,
                env: buildSafeEnv(),
            });
            await execFileAsync(venvPython, [getPipPath], {
                cwd: root,
                timeout: 120000,
                maxBuffer: 4 * 1024 * 1024,
                env: buildSafeEnv(),
            });
        }

        // Upgrade pip to latest inside the freshly bootstrapped venv.
        await execFileAsync(
            venvPython,
            ['-m', 'pip', 'install', '--quiet', '--upgrade', 'pip'],
            {
                cwd: root,
                timeout: 60000,
                maxBuffer: 1024 * 1024,
                env: tenantPythonEnv(root),
            },
        );
    }

    return venvPython;
}

export async function ensureTenantPythonBaseline(
    root: string,
    timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<{ python: string; packages: Record<string, string> }> {
    const python = await ensureTenantVenv(root, timeoutMs);
    const marker = tenantPythonBaselineMarker(root);
    try {
        await access(marker, fsConstants.R_OK);
        const inspection = await runPythonJson(python, root, [...DEFAULT_PYTHON_PACKAGES], true);
        if (inspection.missing.length === 0 && baselineVersionMismatches(inspection.packages).length === 0) {
            return { python, packages: inspection.packages };
        }
    } catch {
        // Install the verified baseline below.
    }

    await execFileAsync(python, [
        '-m', 'pip', 'install',
        '--quiet',
        '--no-index',
        '--find-links', WHEEL_CACHE,
        '--prefer-binary',
        ...DEFAULT_PYTHON_PACKAGE_SPECS,
    ], {
        cwd: root,
        timeout: Math.min(Math.max(timeoutMs, 1000), MAX_TIMEOUT_MS),
        maxBuffer: 4 * 1024 * 1024,
        env: tenantPythonEnv(root),
    });
    const inspection = await runPythonJson(python, root, [...DEFAULT_PYTHON_PACKAGES], true);
    const mismatches = baselineVersionMismatches(inspection.packages);
    if (inspection.missing.length > 0 || mismatches.length > 0) {
        throw new Error(`Python baseline is incomplete: ${[...inspection.missing, ...mismatches].join(', ')}`);
    }
    await writeFile(marker, JSON.stringify({
        version: PYTHON_BASELINE_VERSION,
        packages: inspection.packages,
    }));
    return { python, packages: inspection.packages };
}

function validatePackageSpecs(packages: string[]): string | null {
    if (packages.length === 0) return 'packages must include at least one package spec for install.';
    if (packages.length > 30) return 'packages is limited to 30 package specs per call.';
    const invalid = packages.find((pkg) => !PACKAGE_SPEC_PATTERN.test(pkg));
    return invalid
        ? `Invalid package spec "${invalid}". Use package names with optional version constraints only.`
        : null;
}

async function runPythonJson(python: string, root: string, packages: string[], usingVenv: boolean) {
    const code = [
        'import importlib.metadata as md, json, platform, sys',
        'pkgs = sys.argv[1:]',
        'found = {}',
        'missing = []',
        'for pkg in pkgs:',
        '    try:',
        '        found[pkg] = md.version(pkg)',
        '    except md.PackageNotFoundError:',
        '        missing.append(pkg)',
        'print(json.dumps({"python": sys.executable, "version": platform.python_version(), "packages": found, "missing": missing}))',
    ].join('\n');
    const result = await execFileAsync(python, ['-c', code, ...packages], {
        cwd: root,
        timeout: 30000,
        maxBuffer: 1024 * 1024,
        env: tenantPythonEnv(root, usingVenv),
    });
    return JSON.parse(result.stdout) as {
        python: string;
        version: string;
        packages: Record<string, string>;
        missing: string[];
    };
}

registerCapability(
    {
        name: CAPABILITY_NAMES.PYTHON_ENVIRONMENT,
        description: 'Inspect or prepare the tenant-scoped Python environment. pandas, numpy, openpyxl, xlsxwriter, xlrd, matplotlib, and seaborn are baseline packages; use install only for additional task-specific dependencies.',
        inputSchema: {
            type: 'object',
            properties: {
                action: {
                    type: 'string',
                    enum: ['inspect', 'install', 'freeze'],
                    description: '"inspect" checks Python and requested package versions. "install" creates/uses a tenant .venv and installs package specs. "freeze" returns installed packages.',
                },
                packages: {
                    type: 'array',
                    items: { type: 'string' },
                    description: 'Package names or version-constrained specs, for example ["scikit-learn", "matplotlib", "mlflow"]. Required for install; optional for inspect.',
                },
                timeoutMs: {
                    type: 'integer',
                    description: 'Execution timeout in milliseconds. Defaults to 300000, max 600000.',
                    minimum: 1000,
                    maximum: MAX_TIMEOUT_MS,
                    default: DEFAULT_TIMEOUT_MS,
                },
            },
            required: ['action'],
            additionalProperties: false,
        },
        allowedRoles: ['DOER', 'REVIEWER'],
        idempotent: false,
        mutatesTask: false,
        riskLevel: 'WRITE',
        toolset: 'coding',
        requires: { toolsets: ['code_executor'] },
        setup: {
            missingMessage: 'python_environment requires the code_executor toolset.',
            instructions: 'Add "code_executor" to LENS_ENABLED_TOOLSETS and restart the LENS server. Ensure the server runs in a sandboxed environment before enabling Python dependency installation.',
            selfServiceable: true,
            configKey: 'LENS_ENABLED_TOOLSETS',
        },
        maxOutputChars: MAX_OUTPUT_CHARS,
    },
    async (call) => {
        const { action, packages = [], timeoutMs = DEFAULT_TIMEOUT_MS } = call.input as {
            action: 'inspect' | 'install' | 'freeze';
            packages?: string[];
            timeoutMs?: number;
        };

        const safeTimeout = Math.min(Math.max(timeoutMs, 1000), MAX_TIMEOUT_MS);
        const { root } = await ensureTenantSharedPaths(call.orgId);

        if (action === 'inspect') {
            try {
                const { python } = await ensureTenantPythonBaseline(root, safeTimeout);
                const inspectedPackages = packages.length > 0 ? packages : [...DEFAULT_PYTHON_PACKAGES];
                const inspection = await runPythonJson(python, root, inspectedPackages, true);
                return ok({ ...inspection, usingVenv: true, venvPath: tenantVenvPath(root) });
            } catch (err: unknown) {
                const message = err instanceof Error ? err.message : 'Python inspection failed';
                return fail(message, 'PYTHON_ENV_FAILED', false);
            }
        }

        if (action === 'install') {
            const invalid = validatePackageSpecs(packages);
            if (invalid) return fail(invalid, 'INVALID_INPUT', false);
            try {
                const { python } = await ensureTenantPythonBaseline(root, safeTimeout);

                // Install from the pre-built wheel cache first (--find-links), falling
                // back to PyPI for anything not cached.  --prefer-binary avoids
                // recompiling sdists when a wheel is available.
                const installArgs = [
                    '-m', 'pip', 'install',
                    '--quiet',
                    '--find-links', WHEEL_CACHE,
                    '--prefer-binary',
                    ...packages,
                ];
                const install = await execFileAsync(python, installArgs, {
                    cwd: root,
                    timeout: safeTimeout,
                    maxBuffer: 4 * 1024 * 1024,
                    env: tenantPythonEnv(root),
                });
                const inspection = await runPythonJson(
                    python,
                    root,
                    packages.map((pkg) => pkg.split(/[<>=!~]/)[0]),
                    true,
                );
                return ok({
                    installed: packages,
                    ...inspection,
                    usingVenv: true,
                    venvPath: tenantVenvPath(root),
                    stdout: install.stdout.slice(-MAX_OUTPUT_CHARS),
                    stderr: install.stderr.slice(-4000),
                    truncated: install.stdout.length > MAX_OUTPUT_CHARS || install.stderr.length > 4000,
                }, true);
            } catch (err: unknown) {
                const e = err as { message?: string; stdout?: string; stderr?: string; code?: number | string; killed?: boolean };
                const message = [
                    `Python dependency installation failed${e.killed ? ' (timed out)' : ''} — exit ${e.code ?? 'unknown'}`,
                    e.stderr ? `\nstderr:\n${e.stderr.slice(-4000)}` : '',
                    e.stdout ? `\nstdout:\n${e.stdout.slice(-1000)}` : '',
                    e.message && !e.stderr ? `\n${e.message}` : '',
                ].filter(Boolean).join('');
                return fail(message, 'PYTHON_ENV_FAILED', false);
            }
        }

        // action === 'freeze'
        const { python, usingVenv } = await tenantPythonExecutable(root);
        try {
            const result = await execFileAsync(python, ['-m', 'pip', 'freeze'], {
                cwd: root,
                timeout: safeTimeout,
                maxBuffer: 2 * 1024 * 1024,
                env: tenantPythonEnv(root, usingVenv),
            });
            const stdout = result.stdout.slice(0, MAX_OUTPUT_CHARS);
            return ok({
                python,
                usingVenv,
                venvPath: tenantVenvPath(root),
                freeze: stdout,
                truncated: result.stdout.length > stdout.length,
            });
        } catch (err: unknown) {
            const message = err instanceof Error ? err.message : 'Python freeze failed';
            return fail(message, 'PYTHON_ENV_FAILED', false);
        }
    },
);
