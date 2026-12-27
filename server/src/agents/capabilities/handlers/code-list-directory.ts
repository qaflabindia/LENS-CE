import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { CAPABILITY_NAMES } from '../../constants.js';
import { registerCapability } from '../capability.registry.js';
import { ok, fail } from '../helpers.js';
import { resolveWorkspaceRoot, resolveExistingPathWithin, workspacePathGuard } from './shared-paths.js';

interface FileEntry {
    name: string;
    type: 'file' | 'directory';
    path: string;
    sizeBytes?: number;
}

async function listDir(
    dirPath: string,
    root: string,
    maxDepth: number,
    depth: number,
    entries: FileEntry[],
): Promise<void> {
    if (depth > maxDepth || entries.length >= 300) return;

    let items: import('node:fs').Dirent[];
    try {
        items = await readdir(dirPath, { withFileTypes: true });
    } catch {
        return;
    }

    for (const item of items) {
        if (entries.length >= 300) break;
        if (item.name.startsWith('.')) continue; // skip hidden

        const full = path.join(dirPath, item.name);
        const rel = path.relative(root, full);

        if (item.isDirectory()) {
            entries.push({ name: item.name, type: 'directory', path: rel });
            if (depth < maxDepth) {
                await listDir(full, root, maxDepth, depth + 1, entries);
            }
        } else if (item.isFile()) {
            try {
                const s = await stat(full);
                entries.push({ name: item.name, type: 'file', path: rel, sizeBytes: s.size });
            } catch {
                entries.push({ name: item.name, type: 'file', path: rel });
            }
        }
    }
}

registerCapability(
    {
        name: CAPABILITY_NAMES.CODE_LIST_DIRECTORY,
        description: 'Lists files and directories in the agent workspace root. Call this first (with directory="" or "/") to discover what exists before reading or writing. Returns a tree with file sizes.',
        inputSchema: {
            type: 'object',
            properties: {
                directory: {
                    type: 'string',
                    description: 'Directory path relative to the workspace root. Use "" or "/" for the workspace root itself.',
                    default: '',
                },
                maxDepth: {
                    type: 'integer',
                    description: 'How many levels deep to traverse. Defaults to 2.',
                    default: 2,
                    minimum: 0,
                    maximum: 5,
                },
            },
            required: [],
            additionalProperties: false,
        },
        allowedRoles: ['DOER', 'REVIEWER'],
        idempotent: true,
        mutatesTask: false,
        riskLevel: 'READ',
        inputGuard: workspacePathGuard('directory'),
        toolset: 'coding',
        maxOutputChars: 8000,
    },
    async (call) => {
        const { directory = '', maxDepth = 2 } = call.input as { directory?: string; maxDepth?: number };

        try {
            const workspaceRoot = await resolveWorkspaceRoot(call.workspaceRootId, call.orgId, call.workspaceUserId ?? undefined);
            const target = await resolveExistingPathWithin(workspaceRoot, directory);
            if (!target) {
                return fail('Path traversal not allowed.', 'INVALID_INPUT', false);
            }
            const entries: FileEntry[] = [];
            await listDir(target, workspaceRoot, maxDepth, 0, entries);
            return ok({
                root: path.relative(workspaceRoot, target) || '.',
                totalEntries: entries.length,
                truncated: entries.length >= 300,
                entries,
            });
        } catch (err: unknown) {
            const error = err as { code?: string; message?: string };
            if (error.code === 'ENOENT') return fail(`Directory not found: ${directory || 'workspace root'}`, 'NOT_FOUND', false);
            if (error.code === 'ENOTDIR') return fail(`${directory} is a file, not a directory — use code_read_file to read it`, 'INVALID_INPUT', false);
            return fail(`Cannot list directory: ${error.message ?? 'unknown error'}`, 'IO_ERROR', false);
        }
    },
);
