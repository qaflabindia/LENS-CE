import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { CAPABILITY_NAMES } from '../../constants.js';
import { registerCapability } from '../capability.registry.js';
import { ok, fail } from '../helpers.js';
import { resolveWorkspaceRoot, resolveExistingPathWithin, workspacePathGuard } from './shared-paths.js';

registerCapability(
    {
        name: CAPABILITY_NAMES.CODE_READ_FILE,
        description: 'Reads a file from the agent workspace root. Use code_list_directory first to discover what files exist. Paths are relative to the workspace root.',
        inputSchema: {
            type: 'object',
            properties: {
                filePath: {
                    type: 'string',
                    description: 'Path relative to the workspace root (e.g. "analysis/main.py" or "report.csv").',
                },
                encoding: {
                    type: 'string',
                    enum: ['utf-8', 'base64'],
                    description: 'File encoding. Defaults to utf-8.',
                    default: 'utf-8',
                },
            },
            required: ['filePath'],
            additionalProperties: false,
        },
        allowedRoles: ['DOER', 'REVIEWER'],
        idempotent: true,
        mutatesTask: false,
        riskLevel: 'READ',
        observedContent: true,
        inputGuard: workspacePathGuard('filePath'),
        toolset: 'coding',
        maxOutputChars: 12000,
    },
    async (call) => {
        const { filePath, encoding = 'utf-8' } = call.input as { filePath: string; encoding?: string };

        try {
            const workspaceRoot = await resolveWorkspaceRoot(call.workspaceRootId, call.orgId, call.workspaceUserId ?? undefined);
            const resolved = await resolveExistingPathWithin(workspaceRoot, filePath);
            if (!resolved) {
                return fail('Path traversal not allowed. Use paths relative to the workspace root.', 'INVALID_INPUT', false);
            }
            const content = await readFile(resolved, encoding as BufferEncoding);
            const lines = typeof content === 'string' ? content.split('\n').length : null;
            return ok({ filePath: path.relative(workspaceRoot, resolved), content, chars: content.length, lines });
        } catch (err: unknown) {
            const error = err as { code?: string; message?: string };
            if (error.code === 'ENOENT') return fail(`File not found: ${filePath}`, 'NOT_FOUND', false);
            if (error.code === 'EISDIR') return fail(`${filePath} is a directory — use code_list_directory to browse it`, 'INVALID_INPUT', false);
            return fail(`Cannot read file: ${error.message ?? 'unknown error'}`, 'IO_ERROR', false);
        }
    },
);
