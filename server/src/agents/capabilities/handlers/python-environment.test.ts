import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
    DEFAULT_PYTHON_PACKAGES,
    DEFAULT_PYTHON_PACKAGE_SPECS,
    DEFAULT_PYTHON_PACKAGE_VERSIONS,
    tenantPythonBaselineMarker,
    tenantPythonExecutable,
    tenantVenvPython,
} from './python-environment.js';

const previousSeedPython = process.env.LENS_PYTHON_SEED_EXECUTABLE;

let root: string;
let seedPython: string;

describe('tenantPythonExecutable', () => {
    beforeEach(async () => {
        root = await mkdtemp(path.join(os.tmpdir(), 'lens-python-resolution-'));
        seedPython = path.join(root, 'seed-python');
        await writeFile(seedPython, '');
        await chmod(seedPython, 0o755);
        process.env.LENS_PYTHON_SEED_EXECUTABLE = seedPython;
    });

    afterEach(async () => {
        await rm(root, { recursive: true, force: true });
        if (previousSeedPython === undefined) {
            delete process.env.LENS_PYTHON_SEED_EXECUTABLE;
        } else {
            process.env.LENS_PYTHON_SEED_EXECUTABLE = previousSeedPython;
        }
    });

    it('uses the baked seed environment when a tenant environment does not exist', async () => {
        await expect(tenantPythonExecutable(root)).resolves.toEqual({
            python: seedPython,
            usingVenv: false,
        });
    });

    it('does not let an unseeded tenant environment mask the baked runtime', async () => {
        const tenantPython = tenantVenvPython(root);
        await mkdir(path.dirname(tenantPython), { recursive: true });
        await writeFile(tenantPython, '');
        await chmod(tenantPython, 0o755);

        await expect(tenantPythonExecutable(root)).resolves.toEqual({
            python: seedPython,
            usingVenv: false,
        });
    });

    it('uses a tenant environment only after its default package baseline is verified', async () => {
        const tenantPython = tenantVenvPython(root);
        await mkdir(path.dirname(tenantPython), { recursive: true });
        await writeFile(tenantPython, '');
        await chmod(tenantPython, 0o755);
        await writeFile(tenantPythonBaselineMarker(root), 'verified');

        await expect(tenantPythonExecutable(root)).resolves.toEqual({
            python: tenantPython,
            usingVenv: true,
        });
    });

    it('defines the spreadsheet and analytics packages as runtime defaults', async () => {
        expect(DEFAULT_PYTHON_PACKAGES).toEqual([
            'pandas',
            'numpy',
            'openpyxl',
            'xlsxwriter',
            'xlrd',
            'matplotlib',
            'seaborn',
        ]);
        expect(DEFAULT_PYTHON_PACKAGE_VERSIONS).toEqual({
            pandas: '3.0.5',
            numpy: '2.4.6',
            openpyxl: '3.1.5',
            xlsxwriter: '3.2.9',
            xlrd: '2.0.2',
            matplotlib: '3.11.1',
            seaborn: '0.13.2',
        });
        expect(DEFAULT_PYTHON_PACKAGE_SPECS).toEqual([
            'pandas==3.0.5',
            'numpy==2.4.6',
            'openpyxl==3.1.5',
            'xlsxwriter==3.2.9',
            'xlrd==2.0.2',
            'matplotlib==3.11.1',
            'seaborn==0.13.2',
        ]);
        const dockerBaseline = await readFile(
            new URL('../../../../requirements-agent-baseline.txt', import.meta.url),
            'utf8',
        );
        expect(dockerBaseline.trim().split('\n')).toEqual(DEFAULT_PYTHON_PACKAGE_SPECS);
    });
});
