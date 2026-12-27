import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CAPABILITY_NAMES } from '../../constants.js';
import type {
    AgentCapabilityCall,
    CapabilityExecutionContext,
    CapabilityHandler,
} from '../capability.types.js';

vi.mock('node:child_process', () => ({
    execFile: vi.fn((_cmd, _args, _opts, callback) => {
        const error: any = new Error('Command failed: python3');
        error.code = 1;
        error.stderr = "Traceback (most recent call last):\n  File \"inspect_files.py\", line 1, in <module>\n    import lens_dependency_that_does_not_exist\nModuleNotFoundError: No module named 'lens_dependency_that_does_not_exist'";
        error.stdout = '';
        callback(error, '', error.stderr);
    }),
}));

vi.mock('../../../lib/prisma.js', () => ({
    default: {
        agentSession: {
            findUnique: vi.fn().mockResolvedValue(null),
            updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
        task: {
            findFirst: vi.fn().mockResolvedValue(null),
        },
        agentEvent: {
            findMany: vi.fn().mockResolvedValue([]),
        },
        executionPolicyProfile: {
            findMany: vi.fn().mockResolvedValue([]),
        },
    },
}));

const previousSharedPath = process.env.LENS_SHARED_PATH;

let sharedRoot: string;
let handler: CapabilityHandler;

const context: CapabilityExecutionContext = {
    agentUserId: 'agent-user-1',
    agentEmail: 'agent@example.com',
    agentDid: 'did:lens:agent-user-1',
    sessionKey: 'session-key',
    anchoringFailureMode: 'queue_for_retry',
    sandboxed: true,
};

function call(filePath: string): AgentCapabilityCall {
    return {
        id: 'call-1',
        name: CAPABILITY_NAMES.CODE_RUN_SCRIPT,
        input: { filePath },
        orgId: 'org-1',
        taskId: 'task-1',
        agentRole: 'DOER',
        sessionKey: 'session-key',
        workspaceRootId: 'workspace',
    };
}

describe('code_run_script dependency recovery', () => {
    beforeEach(async () => {
        vi.resetModules();
        sharedRoot = await mkdtemp(path.join(os.tmpdir(), 'lens-code-run-'));
        process.env.LENS_SHARED_PATH = sharedRoot;
        await mkdir(path.join(sharedRoot, 'org-1', 'workspace'), { recursive: true });

        const registryModule = await import('../capability.registry.js');
        await import('./code-run-script.js');
        const registeredHandler = registryModule.taskCapabilityRegistry.getHandler(CAPABILITY_NAMES.CODE_RUN_SCRIPT);
        if (!registeredHandler) throw new Error('code_run_script handler was not registered');
        handler = registeredHandler;
    });

    afterEach(async () => {
        if (sharedRoot) await rm(sharedRoot, { recursive: true, force: true });
        if (previousSharedPath === undefined) {
            delete process.env.LENS_SHARED_PATH;
        } else {
            process.env.LENS_SHARED_PATH = previousSharedPath;
        }
        vi.resetModules();
    });

    it('returns the supported install-and-retry action for a missing Python module', async () => {
        await writeFile(
            path.join(sharedRoot, 'org-1', 'workspace', 'inspect_files.py'),
            'import lens_dependency_that_does_not_exist\n',
        );

        const result = await handler(call('inspect_files.py'), context);

        expect(result.ok).toBe(false);
        expect(result.error).toMatchObject({ code: 'SCRIPT_FAILED', retryable: true });
        expect(result.error?.message).toContain(
            'python_environment with {"action":"install","packages":["lens_dependency_that_does_not_exist"]}',
        );
        expect(result.error?.message).toContain(
            'code_run_script with {"filePath":"inspect_files.py"}',
        );
        expect(result.error?.message).toContain('Do not create or run a pip setup script.');
    });
});
