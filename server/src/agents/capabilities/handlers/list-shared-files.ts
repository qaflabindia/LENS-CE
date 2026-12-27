import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { CAPABILITY_NAMES } from '../../constants.js';
import { registerCapability } from '../capability.registry.js';
import { ok, fail } from '../helpers.js';
import { resolveWorkspaceRoot, resolveExistingPathWithin, workspacePathGuard } from './shared-paths.js';
import { RuntimeFilePolicyService } from '../../governance/runtime-file-policy.service.js';

interface SharedFileEntry {
    name: string;
    path: string;
    type: 'file' | 'directory';
    sizeBytes?: number;
}

async function collectEntries(
    root: string,
    directory: string,
    maxDepth: number,
    depth: number,
    entries: SharedFileEntry[],
): Promise<void> {
    if (depth > maxDepth || entries.length >= 300) return;

    const items = await readdir(directory, { withFileTypes: true });
    for (const item of items) {
        if (entries.length >= 300) break;
        if (item.name.startsWith('.')) continue;

        const fullPath = path.join(directory, item.name);
        const relativePath = path.relative(root, fullPath);

        if (item.isDirectory()) {
            entries.push({ name: item.name, path: relativePath, type: 'directory' });
            if (depth < maxDepth) {
                await collectEntries(root, fullPath, maxDepth, depth + 1, entries);
            }
            continue;
        }

        if (item.isFile()) {
            const fileStat = await stat(fullPath).catch(() => null);
            entries.push({
                name: item.name,
                path: relativePath,
                type: 'file',
                ...(fileStat ? { sizeBytes: fileStat.size } : {}),
            });
        }
    }
}

registerCapability(
    {
        name: CAPABILITY_NAMES.LIST_SHARED_FILES,
        description:
            'Resolve uploaded/shared task files in the role-scoped workspace. Use once before tool discovery and reuse the returned paths unchanged for later tool calls.',
        inputSchema: {
            type: 'object',
            properties: {
                folder: {
                    type: 'string',
                    description: 'Optional folder path relative to the workspace root, for example "Sales MIS". Defaults to the workspace root.',
                },
                maxDepth: {
                    type: 'integer',
                    description: 'How many directory levels to include. Defaults to 2.',
                    minimum: 0,
                    maximum: 5,
                    default: 2,
                },
            },
            required: [],
            additionalProperties: false,
        },
        allowedRoles: ['DOER', 'REVIEWER'],
        idempotent: true,
        mutatesTask: false,
        riskLevel: 'READ',
        inputGuard: workspacePathGuard('folder'),
        toolset: 'data',
        maxOutputChars: 8000,
    },
    async (call) => {
        const { folder = '', maxDepth = 2 } = call.input as { folder?: string; maxDepth?: number };
        const safeDepth = Math.min(Math.max(maxDepth, 0), 5);

        try {
            const workspaceRoot = await resolveWorkspaceRoot(call.workspaceRootId, call.orgId, call.workspaceUserId ?? undefined);
            const target = await resolveExistingPathWithin(workspaceRoot, folder);
            if (!target) {
                return fail('Path traversal not allowed. Use a folder relative to the workspace root.', 'INVALID_INPUT', false);
            }

            const entries: SharedFileEntry[] = [];
            await collectEntries(workspaceRoot, target, safeDepth, 0, entries);
            const protectedInputManifest = await RuntimeFilePolicyService.captureManifest(
                call,
                entries.filter((entry) => entry.type === 'file').map((entry) => entry.path),
            );
            return ok({
                workspaceRootId: call.workspaceRootId ?? 'workspace',
                folder: path.relative(workspaceRoot, target) || '.',
                totalEntries: entries.length,
                truncated: entries.length >= 300,
                entries,
                protectedInputManifest: {
                    profileName: protectedInputManifest.policy.profileName,
                    policyVersion: protectedInputManifest.policy.version,
                    capturedAt: protectedInputManifest.capturedAt,
                    files: protectedInputManifest.protectedFiles,
                },
                pathPolicy: 'Use each returned workspace-relative path unchanged. Do not move, rename, copy, or overwrite source inputs.',
                next: 'Reason over the tool index, then call discover_capabilities for the relevant toolset with checkAvailability true before selecting an execution tool.',
            });
        } catch (err: unknown) {
            const error = err as { code?: string; message?: string };
            if (error.code === 'ENOENT') return fail(`Folder not found: ${folder || 'workspace root'}`, 'NOT_FOUND', false);
            if (error.code === 'ENOTDIR') return fail(`${folder} is a file, not a folder.`, 'INVALID_INPUT', false);
            return fail(`Cannot list shared files: ${error.message ?? 'unknown error'}`, 'IO_ERROR', false);
        }
    },
);
