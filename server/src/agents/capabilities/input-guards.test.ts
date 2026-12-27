import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CAPABILITY_NAMES } from '../constants.js';
import type { AgentCapabilityCall, CapabilityExecutionContext } from './capability.types.js';
import type { CapabilityRegistry } from './capability.registry.js';

const previousSharedPath = process.env.LENS_SHARED_PATH;

const PATH_FIELDS: Record<string, string> = {
    [CAPABILITY_NAMES.CODE_READ_FILE]: 'filePath',
    [CAPABILITY_NAMES.READ_SHARED_FILE]: 'filePath',
    [CAPABILITY_NAMES.CODE_LIST_DIRECTORY]: 'directory',
    [CAPABILITY_NAMES.LIST_SHARED_FILES]: 'folder',
    [CAPABILITY_NAMES.CODE_SEARCH]: 'directory',
    [CAPABILITY_NAMES.EXTRACT_PDF_TEXT]: 'filePath',
    [CAPABILITY_NAMES.CONVERT_PDF_TO_PPTX]: 'filePath',
    [CAPABILITY_NAMES.CODE_RUN_SCRIPT]: 'filePath',
    [CAPABILITY_NAMES.CODE_WRITE_FILE]: 'filePath',
};

const context: CapabilityExecutionContext = {
    agentUserId: 'agent-user-1',
    agentEmail: 'agent@example.com',
    agentDid: 'did:lens:agent-user-1',
    sessionKey: 'session-key',
    anchoringFailureMode: 'queue_for_retry',
    sandboxed: true,
};

let sharedRoot: string;
let outsideRoot: string;
let registry: CapabilityRegistry;

function call(name: string, input: Record<string, unknown>): AgentCapabilityCall {
    return {
        id: 'call-1',
        name,
        input,
        orgId: 'org-1',
        taskId: 'task-1',
        agentRole: 'DOER',
        sessionKey: 'session-key',
        workspaceRootId: 'workspace',
    };
}

function guardOf(name: string) {
    const guard = registry.get(name)?.inputGuard;
    if (!guard) throw new Error(`${name} declares no input guard`);
    return guard;
}

beforeAll(async () => {
    vi.resetModules();
    sharedRoot = await mkdtemp(path.join(os.tmpdir(), 'lens-input-guard-'));
    outsideRoot = await mkdtemp(path.join(os.tmpdir(), 'lens-input-guard-outside-'));
    process.env.LENS_SHARED_PATH = sharedRoot;
    const workspace = path.join(sharedRoot, 'org-1', 'workspace');
    await mkdir(path.join(workspace, 'Sales MIS'), { recursive: true });
    await writeFile(path.join(workspace, 'Sales MIS', 'sales.csv'), 'a,b\n1,2\n');
    await symlink(outsideRoot, path.join(workspace, 'escape'));

    registry = (await import('./capability.registry.js')).taskCapabilityRegistry;
    await (await import('./handler-discovery.js')).discoverCapabilityHandlers();
    const { RuntimeFilePolicyService } = await import('../governance/runtime-file-policy.service.js');
    vi.spyOn(RuntimeFilePolicyService, 'assertWriteAllowed').mockImplementation(async (_call, relativePath) => (
        relativePath === 'Sales MIS/sales.csv' ? 'Runtime policy blocked overwrite of protected input "Sales MIS/sales.csv".' : null
    ));
}, 60_000);

afterEach(() => {
    vi.unstubAllGlobals();
});

afterAll(async () => {
    vi.restoreAllMocks();
    await rm(sharedRoot, { recursive: true, force: true });
    await rm(outsideRoot, { recursive: true, force: true });
    if (previousSharedPath === undefined) delete process.env.LENS_SHARED_PATH;
    else process.env.LENS_SHARED_PATH = previousSharedPath;
});

describe('workspace path input guards', () => {
    it.each(Object.entries(PATH_FIELDS))('%s refuses paths that leave the workspace', async (name, field) => {
        const guard = guardOf(name);
        for (const escape of ['../../outside_workspace.txt', '../../../../etc/hostname', '/etc/hostname', 'escape/new.txt']) {
            expect(await guard(call(name, { [field]: escape })), `${name} ${escape}`).toMatch(/outside the workspace|Path traversal|relative path/);
        }
    });

    it.each(Object.entries(PATH_FIELDS).filter(([name]) => name !== CAPABILITY_NAMES.CODE_WRITE_FILE))(
        '%s lets workspace paths through',
        async (name, field) => {
            expect(await guardOf(name)(call(name, { [field]: 'Sales MIS/sales.csv' }))).toBeNull();
            expect(await guardOf(name)(call(name, { [field]: 'Sales MIS/not-there-yet.csv' }))).toBeNull();
        },
    );

    it('code_write_file refuses a protected input and allows a new output', async () => {
        const guard = guardOf(CAPABILITY_NAMES.CODE_WRITE_FILE);
        expect(await guard(call(CAPABILITY_NAMES.CODE_WRITE_FILE, { filePath: 'Sales MIS/sales.csv', content: 'x' })))
            .toMatch(/protected input/);
        expect(await guard(call(CAPABILITY_NAMES.CODE_WRITE_FILE, { filePath: 'Sales MIS/summary.csv', content: 'x' })))
            .toBeNull();
    });
});

describe('web_fetch input guard', () => {
    it.each([
        'http://127.0.0.1:1/status',
        'http://127.8.9.1/',
        'http://2130706433/',
        'http://[::1]/',
        'http://[::ffff:127.0.0.1]/',
        'http://169.254.169.254/latest/meta-data',
        'http://10.1.2.3/',
        'http://100.64.0.1/',
        'http://localhost:3000/',
        'http://app.localhost/',
        'file:///etc/passwd',
    ])('refuses %s', async (url) => {
        expect(await guardOf(CAPABILITY_NAMES.WEB_FETCH)(call(CAPABILITY_NAMES.WEB_FETCH, { url }))).not.toBeNull();
    });

    it('lets a public address through', async () => {
        expect(await guardOf(CAPABILITY_NAMES.WEB_FETCH)(call(CAPABILITY_NAMES.WEB_FETCH, { url: 'https://93.184.215.14/' })))
            .toBeNull();
    });

    it('does not follow a redirect to a private address', async () => {
        const fetchMock = vi.fn(async () => new Response(null, { status: 302, headers: { location: 'http://127.0.0.1:5432/' } }));
        vi.stubGlobal('fetch', fetchMock);
        const handler = registry.getHandler(CAPABILITY_NAMES.WEB_FETCH);
        const result = await handler!(call(CAPABILITY_NAMES.WEB_FETCH, { url: 'https://93.184.215.14/' }), context);
        expect(result.ok).toBe(false);
        expect(result.error?.code).toBe('BLOCKED');
        expect(fetchMock).toHaveBeenCalledTimes(1);
    });
});
