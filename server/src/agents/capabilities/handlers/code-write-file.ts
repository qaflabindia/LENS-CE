import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { CAPABILITY_NAMES } from '../../constants.js';
import { registerCapability } from '../capability.registry.js';
import { ok, fail } from '../helpers.js';
import { isWorkspacePathInside, resolveWorkspaceRoot, resolveWritablePathWithin } from './shared-paths.js';
import { RuntimeFilePolicyService } from '../../governance/runtime-file-policy.service.js';
import type { AgentCapabilityCall } from '../capability.types.js';

const MAX_WRITE_BYTES = 512 * 1024;
const MAX_WRITE_PATH_SEGMENTS = 4;

registerCapability(
    {
        name: CAPABILITY_NAMES.CODE_WRITE_FILE,
        description: 'Creates or overwrites a file in the agent workspace root. The path is relative to the workspace root discovered via code_list_directory. Parent directories must already exist.',
        inputSchema: {
            type: 'object',
            properties: {
                filePath: {
                    type: 'string',
                    description: 'Destination path relative to the workspace root, for example "main.py" or "outputs/summary.json". Must be a relative path; do not start with "/".',
                },
                content: {
                    type: 'string',
                    description: 'The complete file content to write. Do not omit this field; for scripts, include the entire source code as this string.',
                    minLength: 1,
                },
                encoding: {
                    type: 'string',
                    enum: ['utf-8', 'base64'],
                    description: 'Content encoding. Defaults to utf-8.',
                    default: 'utf-8',
                },
            },
            required: ['filePath', 'content'],
            additionalProperties: false,
        },
        allowedRoles: ['DOER', 'REVIEWER'],
        idempotent: false,
        mutatesTask: false,
        riskLevel: 'WRITE',
        inputGuard: guardWritePath,
        toolset: 'coding',
    },
    async (call) => {
        const { filePath, content, encoding = 'utf-8' } = call.input as {
            filePath: string;
            content: string;
            encoding?: string;
        };

        const byteLength = Buffer.byteLength(content, encoding as BufferEncoding);
        if (byteLength > MAX_WRITE_BYTES) {
            return fail(
                `Content too large (${byteLength} bytes). Maximum is ${MAX_WRITE_BYTES} bytes per file.`,
                'TOO_LARGE',
                false,
            );
        }

        const safePath = normalizeCodeWritePath(filePath);
        if (!safePath.ok) {
            return fail(safePath.message, 'INVALID_INPUT', false);
        }

        const policyBlock = await RuntimeFilePolicyService.assertWriteAllowed(call, safePath.path);
        if (policyBlock) {
            return fail(policyBlock, 'PROTECTED_INPUT_WRITE_BLOCKED', false);
        }

        try {
            const workspaceRoot = await resolveWorkspaceRoot(call.workspaceRootId, call.orgId, call.workspaceUserId ?? undefined);
            const resolved = await resolveWritablePathWithin(workspaceRoot, safePath.path);
            if (!resolved) {
                return fail('Parent directory must already exist inside the workspace root, and target must not be a directory or symlink.', 'INVALID_INPUT', false);
            }
            await writeFile(resolved, content, encoding as BufferEncoding);
            return ok(
                {
                    filePath: path.relative(workspaceRoot, resolved),
                    bytes: byteLength,
                    lines: content.split('\n').length,
                },
                true,
            );
        } catch (err: unknown) {
            const message = err instanceof Error ? err.message : 'unknown error';
            return fail(`Cannot write file: ${message}`, 'IO_ERROR', false);
        }
    },
);

async function guardWritePath(call: AgentCapabilityCall): Promise<string | null> {
    const { filePath } = call.input;
    if (typeof filePath !== 'string') return null;
    const safePath = normalizeCodeWritePath(filePath);
    if (!safePath.ok) return safePath.message;
    if (!(await isWorkspacePathInside(call, safePath.path))) {
        return `filePath "${filePath}" is outside the workspace. Use a path relative to the workspace root.`;
    }
    return RuntimeFilePolicyService.assertWriteAllowed(call, safePath.path);
}

function normalizeCodeWritePath(input: string): { ok: true; path: string } | { ok: false; message: string } {
    const raw = input.trim();
    if (!raw) {
        return { ok: false, message: 'filePath is required.' };
    }
    if (raw.includes('\0') || raw.includes('\\') || raw.startsWith('/') || /^[A-Za-z]:[\\/]/.test(raw)) {
        return { ok: false, message: 'filePath must be a relative path from the workspace root.' };
    }
    if (raw.split('/').includes('..')) {
        return { ok: false, message: 'Path traversal is not allowed.' };
    }

    const normalized = path.posix.normalize(raw);
    if (normalized === '.' || normalized === '..' || normalized.startsWith('../') || normalized.split('/').includes('..')) {
        return { ok: false, message: 'Path traversal is not allowed.' };
    }

    const segments = normalized.split('/').filter(Boolean);
    if (segments.length === 0) {
        return { ok: false, message: 'filePath must include a filename.' };
    }
    if (segments.length > MAX_WRITE_PATH_SEGMENTS) {
        return { ok: false, message: `filePath is too deep. Maximum depth is ${MAX_WRITE_PATH_SEGMENTS} path segments from the workspace root.` };
    }

    return { ok: true, path: normalized };
}
