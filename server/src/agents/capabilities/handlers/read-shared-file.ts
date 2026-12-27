import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { CAPABILITY_NAMES } from '../../constants.js';
import { registerCapability } from '../capability.registry.js';
import { ok, fail } from '../helpers.js';
import { resolveWorkspaceRoot, resolveExistingPathWithin, workspacePathGuard } from './shared-paths.js';

registerCapability(
    {
        name: CAPABILITY_NAMES.READ_SHARED_FILE,
        description:
            'Reads the content of a file returned by list_shared_files. Use the workspace-relative path exactly as returned — do not alter it.',
        inputSchema: {
            type: 'object',
            properties: {
                filePath: {
                    type: 'string',
                    description: 'Workspace-relative path from list_shared_files, e.g. "Sales MIS/report.csv".',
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
        toolset: 'data',
        maxOutputChars: 12000,
    },
    async (call) => {
        const { filePath, encoding = 'utf-8' } = call.input as { filePath: string; encoding?: string };

        try {
            const workspaceRoot = await resolveWorkspaceRoot(call.workspaceRootId, call.orgId, call.workspaceUserId ?? undefined);
            const resolved = await resolveExistingPathWithin(workspaceRoot, filePath);
            if (!resolved) {
                return fail('Path traversal not allowed. Use a workspace-relative path from list_shared_files.', 'INVALID_INPUT', false);
            }
            const content = await readFile(resolved, encoding as BufferEncoding);
            const lines = typeof content === 'string' ? content.split('\n').length : null;
            return ok({ filePath: path.relative(workspaceRoot, resolved), content, chars: content.length, lines });
        } catch (err: unknown) {
            const error = err as { code?: string; message?: string };
            if (error.code === 'ENOENT') return fail(`File not found: ${filePath}. Call list_shared_files to confirm the exact path.`, 'NOT_FOUND', false);
            if (error.code === 'EISDIR') return fail(`${filePath} is a directory — use list_shared_files to browse it.`, 'INVALID_INPUT', false);
            return fail(`Cannot read file: ${error.message ?? 'unknown error'}`, 'IO_ERROR', false);
        }
    },
);
