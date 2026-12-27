import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CAPABILITY_NAMES } from '../../constants.js';
import type {
    AgentCapabilityCall,
    CapabilityExecutionContext,
    CapabilityHandler,
} from '../capability.types.js';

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

function call(input: Record<string, unknown>): AgentCapabilityCall {
    return {
        id: 'call-1',
        name: CAPABILITY_NAMES.CODE_WRITE_FILE,
        input,
        orgId: 'org-1',
        taskId: 'task-1',
        agentRole: 'DOER',
        sessionKey: 'session-key',
        workspaceRootId: 'workspace',
    };
}

async function loadHandler() {
    vi.resetModules();
    sharedRoot = await mkdtemp(path.join(os.tmpdir(), 'lens-code-write-'));
    process.env.LENS_SHARED_PATH = sharedRoot;

    const registryModule = await import('../capability.registry.js');
    await import('./code-write-file.js');
    const registeredHandler = registryModule.taskCapabilityRegistry.getHandler(CAPABILITY_NAMES.CODE_WRITE_FILE);
    if (!registeredHandler) {
        throw new Error('code_write_file handler was not registered');
    }
    handler = registeredHandler;
}

describe('code_write_file workspace guardrails', () => {
    beforeEach(async () => {
        await loadHandler();
    });

    afterEach(async () => {
        if (sharedRoot) {
            await rm(sharedRoot, { recursive: true, force: true });
        }
        if (previousSharedPath === undefined) {
            delete process.env.LENS_SHARED_PATH;
        } else {
            process.env.LENS_SHARED_PATH = previousSharedPath;
        }
        vi.resetModules();
    });

    it('writes files relative to shared/{orgId}/workspace', async () => {
        const result = await handler(call({
            filePath: 'main.py',
            content: 'print("ok")\n',
        }), context);

        expect(result.ok).toBe(true);
        await expect(readFile(path.join(sharedRoot, 'org-1', 'workspace', 'main.py'), 'utf-8'))
            .resolves.toBe('print("ok")\n');
    });

    it('does not create missing parent directories', async () => {
        const result = await handler(call({
            filePath: 'generated/reports/main.py',
            content: 'print("nested")\n',
        }), context);

        expect(result.ok).toBe(false);
        expect(result.error?.code).toBe('INVALID_INPUT');
        await expect(readFile(path.join(sharedRoot, 'org-1', 'workspace', 'generated', 'reports', 'main.py'), 'utf-8'))
            .rejects.toMatchObject({ code: 'ENOENT' });
    });

    it('allows writing inside an existing workspace subdirectory', async () => {
        await mkdir(path.join(sharedRoot, 'org-1', 'workspace', 'generated'), { recursive: true });

        const result = await handler(call({
            filePath: 'generated/main.py',
            content: 'print("nested")\n',
        }), context);

        expect(result.ok).toBe(true);
        await expect(readFile(path.join(sharedRoot, 'org-1', 'workspace', 'generated', 'main.py'), 'utf-8'))
            .resolves.toBe('print("nested")\n');
    });

    it('rejects paths that repeat reserved workspace root names', async () => {
        const result = await handler(call({
            filePath: 'workspace/main.py',
            content: 'print("wrong cwd")\n',
        }), context);

        expect(result.ok).toBe(false);
        expect(result.error?.message).toContain('Parent directory must already exist inside the workspace root');
    });

    it('rejects raw parent-directory segments before normalization', async () => {
        const result = await handler(call({
            filePath: 'workspace/../main.py',
            content: 'print("ambiguous")\n',
        }), context);

        expect(result.ok).toBe(false);
        expect(result.error?.message).toContain('Path traversal is not allowed');
    });

    it('rejects overly deep paths from the workspace current directory', async () => {
        const result = await handler(call({
            filePath: 'a/b/c/d/e.py',
            content: 'print("too deep")\n',
        }), context);

        expect(result.ok).toBe(false);
        expect(result.error?.message).toContain('Maximum depth is 4');
    });
});
