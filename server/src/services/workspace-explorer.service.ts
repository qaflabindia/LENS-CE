import { lstat, mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { AppError } from '../lib/app-error.js';
import {
    ensureTenantSharedPaths,
    ensureUserWorkspacePath,
    ensureClusterWorkspacePath,
    getSharedRoot,
    resolveExistingPathWithin,
    resolveWritablePathWithin,
} from '../agents/capabilities/handlers/shared-paths.js';
import prisma from '../lib/prisma.js';

export type WorkspaceEntryType = 'file' | 'directory' | 'symlink' | 'other';
export type WorkspaceScope = 'tenant' | 'personal' | 'cluster' | 'system';

export interface WorkspacePrincipal {
    id: string;
    orgId: string;
    role: string;
}

export interface WorkspaceRoot {
    id: string;
    label: string;
    path: string;
    scope: WorkspaceScope;
}

export interface WorkspaceEntry {
    name: string;
    path: string;
    type: WorkspaceEntryType;
    sizeBytes: number | null;
    modifiedAt: string | null;
    canOpen: boolean;
}

export interface WorkspaceListResult {
    root: WorkspaceRoot;
    path: string;
    parentPath: string | null;
    entries: WorkspaceEntry[];
    truncated: boolean;
}

interface ResolvedWorkspaceRoot extends WorkspaceRoot {
    physicalPath: string;
}

const MAX_ENTRIES = 500;

export class WorkspaceExplorerService {
    async getRoots(principal: WorkspacePrincipal): Promise<WorkspaceRoot[]> {
        const roots = await this.resolveRoots(principal);
        return roots.map(({ physicalPath: _physicalPath, ...root }) => root);
    }

    async listDirectory(principal: WorkspacePrincipal, rootId: string | undefined, requestedPath?: string): Promise<WorkspaceListResult> {
        const roots = await this.resolveRoots(principal);
        const root = roots.find((candidate) => candidate.id === (rootId || roots[0]?.id));
        if (!root) {
            throw new AppError('Unknown workspace root', 400);
        }

        const logicalPath = normalizeLogicalPath(requestedPath);
        const relativePath = logicalPath === '/' ? '' : logicalPath.slice(1);
        const target = await resolveExistingPathWithin(root.physicalPath, relativePath);
        if (!target) {
            throw new AppError('Path traversal not allowed', 400);
        }

        const targetInfo = await lstat(target);
        if (!targetInfo.isDirectory()) {
            throw new AppError('Workspace path is not a directory', 400);
        }

        const items = await readdir(target, { withFileTypes: true });
        const visibleItems = items.slice(0, MAX_ENTRIES);
        const entries = await Promise.all(visibleItems.map(async (item) => {
            const itemPath = path.join(target, item.name);
            const info = await lstat(itemPath);
            const type = entryTypeForStats(info);
            return {
                name: item.name,
                path: joinLogicalPath(logicalPath, item.name),
                type,
                sizeBytes: info.isFile() ? info.size : null,
                modifiedAt: info.mtime.toISOString(),
                canOpen: type === 'directory',
            };
        }));

        return {
            root: withoutPhysicalPath(root),
            path: logicalPath,
            parentPath: parentLogicalPath(logicalPath),
            entries: sortEntries(entries),
            truncated: items.length > MAX_ENTRIES,
        };
    }

    async downloadFile(
        principal: WorkspacePrincipal,
        rootId: string | undefined,
        filePath: string | undefined,
    ): Promise<{ physicalPath: string; name: string; sizeBytes: number }> {
        const roots = await this.resolveRoots(principal);
        const root = roots.find((c) => c.id === (rootId || roots[0]?.id));
        if (!root) throw new AppError('Unknown workspace root', 400);

        const logicalPath = normalizeLogicalPath(filePath);
        const relativePath = logicalPath === '/' ? '' : logicalPath.slice(1);
        const target = await resolveExistingPathWithin(root.physicalPath, relativePath);
        if (!target) throw new AppError('Path traversal not allowed', 400);

        const info = await lstat(target);
        if (!info.isFile()) throw new AppError('Path is not a file', 400);

        return { physicalPath: target, name: path.basename(target), sizeBytes: info.size };
    }

    async uploadFile(
        principal: WorkspacePrincipal,
        rootId: string | undefined,
        directoryPath: string | undefined,
        originalName: string,
        buffer: Buffer,
    ): Promise<{ path: string; name: string }> {
        const roots = await this.resolveRoots(principal);
        const root = roots.find((c) => c.id === (rootId || roots[0]?.id));
        if (!root) throw new AppError('Unknown workspace root', 400);

        const logicalDir = normalizeLogicalPath(directoryPath);
        const relativeDir = logicalDir === '/' ? '' : logicalDir.slice(1);

        const sanitizedName = sanitizeFileName(originalName);
        if (!sanitizedName) throw new AppError('Invalid file name', 400);

        const relativeFilePath = relativeDir ? `${relativeDir}/${sanitizedName}` : sanitizedName;
        const targetPath = await resolveWritablePathWithin(root.physicalPath, relativeFilePath);
        if (!targetPath) throw new AppError('Path traversal not allowed', 400);

        await writeFile(targetPath, buffer);

        return {
            path: joinLogicalPath(logicalDir, sanitizedName),
            name: sanitizedName,
        };
    }

    async deleteEntry(
        principal: WorkspacePrincipal,
        rootId: string | undefined,
        entryPath: string | undefined,
    ): Promise<void> {
        const roots = await this.resolveRoots(principal);
        const root = roots.find((c) => c.id === (rootId || roots[0]?.id));
        if (!root) throw new AppError('Unknown workspace root', 400);

        const logicalPath = normalizeLogicalPath(entryPath);
        if (logicalPath === '/') throw new AppError('Cannot delete the root directory', 400);

        const relativePath = logicalPath.slice(1);
        const target = await resolveExistingPathWithin(root.physicalPath, relativePath);
        if (!target) throw new AppError('Path not found or traversal not allowed', 400);

        const info = await lstat(target);
        if (info.isDirectory()) {
            await rm(target, { recursive: true, force: false });
        } else {
            await rm(target);
        }
    }

    async createFolder(
        principal: WorkspacePrincipal,
        rootId: string | undefined,
        directoryPath: string | undefined,
        folderName: string | undefined,
    ): Promise<{ path: string; name: string }> {
        const roots = await this.resolveRoots(principal);
        const root = roots.find((c) => c.id === (rootId || roots[0]?.id));
        if (!root) throw new AppError('Unknown workspace root', 400);

        const logicalDir = normalizeLogicalPath(directoryPath);
        const relativeDir = logicalDir === '/' ? '' : logicalDir.slice(1);

        const sanitizedName = sanitizeFileName(folderName ?? '');
        if (!sanitizedName) throw new AppError('Invalid folder name', 400);

        const parentPhysical = await resolveExistingPathWithin(root.physicalPath, relativeDir);
        if (!parentPhysical) throw new AppError('Path not found or traversal not allowed', 400);

        const parentInfo = await lstat(parentPhysical);
        if (!parentInfo.isDirectory()) throw new AppError('Workspace path is not a directory', 400);

        const relativeFolderPath = relativeDir ? `${relativeDir}/${sanitizedName}` : sanitizedName;
        const targetPhysical = await resolveWritablePathWithin(root.physicalPath, relativeFolderPath);
        if (!targetPhysical) throw new AppError('Path traversal not allowed', 400);

        const existing = await lstat(targetPhysical).then(() => true).catch(() => false);
        if (existing) throw new AppError('A file or folder already exists with that name', 409);

        await mkdir(targetPhysical);

        return {
            path: joinLogicalPath(logicalDir, sanitizedName),
            name: sanitizedName,
        };
    }

    async moveEntry(
        principal: WorkspacePrincipal,
        rootId: string | undefined,
        fromPath: string | undefined,
        toDirectoryPath: string | undefined,
    ): Promise<{ path: string; name: string }> {
        const roots = await this.resolveRoots(principal);
        const root = roots.find((c) => c.id === (rootId || roots[0]?.id));
        if (!root) throw new AppError('Unknown workspace root', 400);

        const logicalFrom = normalizeLogicalPath(fromPath);
        if (logicalFrom === '/') throw new AppError('Cannot move the root directory', 400);

        const logicalToDirectory = normalizeLogicalPath(toDirectoryPath);
        const fromRelative = logicalFrom.slice(1);
        const toDirectoryRelative = logicalToDirectory === '/' ? '' : logicalToDirectory.slice(1);

        const fromPhysical = await resolveExistingPathWithin(root.physicalPath, fromRelative);
        if (!fromPhysical) throw new AppError('Source path not found or traversal not allowed', 400);

        const toDirectoryPhysical = await resolveExistingPathWithin(root.physicalPath, toDirectoryRelative);
        if (!toDirectoryPhysical) throw new AppError('Destination path not found or traversal not allowed', 400);

        const sourceInfo = await lstat(fromPhysical);
        const destinationInfo = await lstat(toDirectoryPhysical);
        if (!destinationInfo.isDirectory()) throw new AppError('Destination path is not a directory', 400);

        if (sourceInfo.isDirectory()) {
            const relativeToSource = path.relative(fromPhysical, toDirectoryPhysical);
            if (relativeToSource === '' || (!relativeToSource.startsWith('..') && !path.isAbsolute(relativeToSource))) {
                throw new AppError('Cannot move a folder into itself', 400);
            }
        }

        const name = path.posix.basename(logicalFrom);
        const toRelative = toDirectoryRelative ? `${toDirectoryRelative}/${name}` : name;
        const toPhysical = await resolveWritablePathWithin(root.physicalPath, toRelative);
        if (!toPhysical) throw new AppError('Path traversal not allowed', 400);

        const alreadyExists = await lstat(toPhysical).then(() => true).catch(() => false);
        if (alreadyExists) throw new AppError('A file or folder already exists at the destination', 409);

        await rename(fromPhysical, toPhysical);

        return {
            path: joinLogicalPath(logicalToDirectory, name),
            name,
        };
    }

    async renameEntry(
        principal: WorkspacePrincipal,
        rootId: string | undefined,
        fromPath: string | undefined,
        newName: string | undefined,
    ): Promise<{ path: string; name: string }> {
        const roots = await this.resolveRoots(principal);
        const root = roots.find((c) => c.id === (rootId || roots[0]?.id));
        if (!root) throw new AppError('Unknown workspace root', 400);

        const logicalFrom = normalizeLogicalPath(fromPath);
        if (logicalFrom === '/') throw new AppError('Cannot rename the root directory', 400);

        const sanitized = sanitizeFileName(newName ?? '');
        if (!sanitized) throw new AppError('Invalid name', 400);

        const fromRelative = logicalFrom.slice(1);
        const fromPhysical = await resolveExistingPathWithin(root.physicalPath, fromRelative);
        if (!fromPhysical) throw new AppError('Source path not found or traversal not allowed', 400);

        const parentLogical = path.posix.dirname(logicalFrom);
        const toRelative = parentLogical === '/'
            ? sanitized
            : `${parentLogical.slice(1)}/${sanitized}`;

        const toPhysical = path.join(root.physicalPath, toRelative);
        // Safety: ensure destination is within root
        const relative = path.relative(root.physicalPath, toPhysical);
        if (relative.startsWith('..') || path.isAbsolute(relative)) {
            throw new AppError('Path traversal not allowed', 400);
        }

        await rename(fromPhysical, toPhysical);

        const newLogicalPath = joinLogicalPath(parentLogical, sanitized);
        return { path: newLogicalPath, name: sanitized };
    }

    private async resolveRoots(principal: WorkspacePrincipal): Promise<ResolvedWorkspaceRoot[]> {
        const role = principal.role.toUpperCase();

        if (role === 'SOVEREIGN_ADMIN') {
            return [
                {
                    id: 'system-shared',
                    label: 'System Shared',
                    path: 'shared',
                    scope: 'system',
                    physicalPath: getSharedRoot(),
                },
                {
                    id: 'system-workspace',
                    label: 'System Workspace',
                    path: 'workspace',
                    scope: 'system',
                    physicalPath: path.resolve(process.cwd(), '..'),
                },
            ];
        }

        const [tenantPaths, personalPath] = await Promise.all([
            ensureTenantSharedPaths(principal.orgId),
            ensureUserWorkspacePath(principal.orgId, principal.id),
        ]);

        const personalRoot: ResolvedWorkspaceRoot = {
            id: 'personal',
            label: 'My Workspace',
            path: `shared/${principal.orgId}/users/${principal.id}/workspace`,
            scope: 'personal',
            physicalPath: personalPath,
        };

        if (role === 'ADMIN') {
            return [
                {
                    id: 'tenant',
                    label: 'Tenant Workspace',
                    path: `shared/${principal.orgId}`,
                    scope: 'tenant',
                    physicalPath: tenantPaths.root,
                },
                ...tenantSubfolderRoots(principal.orgId, tenantPaths),
                personalRoot,
            ];
        }

        if (role === 'DOER' || role === 'REVIEWER' || role === 'CLIENT') {
            // Fetch cluster memberships for this user
            const memberships = await prisma.teamMember.findMany({
                where:  { userId: principal.id },
                select: { teamId: true, team: { select: { name: true, orgId: true } } },
            });

            const clusterRoots = await Promise.all(
                memberships
                    .filter((m) => m.team.orgId === principal.orgId)
                    .map(async (m) => {
                        const clusterPath = await ensureClusterWorkspacePath(principal.orgId, m.teamId);
                        return {
                            id:           `cluster-${m.teamId}`,
                            label:        `${m.team.name} Workspace`,
                            path:         `shared/${principal.orgId}/clusters/${m.teamId}/workspace`,
                            scope:        'cluster' as WorkspaceScope,
                            physicalPath: clusterPath,
                        };
                    }),
            );

            return [
                ...tenantSubfolderRoots(principal.orgId, tenantPaths),
                personalRoot,
                ...clusterRoots,
            ];
        }

        throw new AppError('You do not have permission to access workspace roots', 403);
    }
}

function tenantSubfolderRoots(
    orgId: string,
    tenantPaths: { workspace: string },
): ResolvedWorkspaceRoot[] {
    return [
        {
            id: 'workspace',
            label: 'Workspace',
            path: `shared/${orgId}/workspace`,
            scope: 'tenant',
            physicalPath: tenantPaths.workspace,
        },
    ];
}

function normalizeLogicalPath(input?: string) {
    const raw = String(input || '/').trim() || '/';
    if (raw.includes('\0')) {
        throw new AppError('Invalid path', 400);
    }
    if (raw.split('/').includes('..')) {
        throw new AppError('Path traversal not allowed', 400);
    }
    const normalized = path.posix.normalize(raw.startsWith('/') ? raw : `/${raw}`);
    if (normalized.split('/').includes('..')) {
        throw new AppError('Path traversal not allowed', 400);
    }
    return normalized;
}

function joinLogicalPath(basePath: string, name: string) {
    return path.posix.join(basePath, name);
}

function parentLogicalPath(currentPath: string) {
    if (currentPath === '/') return null;
    return path.posix.dirname(currentPath) || '/';
}

function entryTypeForStats(info: Awaited<ReturnType<typeof lstat>>): WorkspaceEntryType {
    if (info.isDirectory()) return 'directory';
    if (info.isFile()) return 'file';
    if (info.isSymbolicLink()) return 'symlink';
    return 'other';
}

function sortEntries(entries: WorkspaceEntry[]) {
    return [...entries].sort((left, right) => {
        if (left.type === 'directory' && right.type !== 'directory') return -1;
        if (left.type !== 'directory' && right.type === 'directory') return 1;
        return left.name.localeCompare(right.name);
    });
}

function sanitizeFileName(name: string): string | null {
    // Strip any directory component supplied by the client
    const base = path.basename(name.replace(/\\/g, '/'));
    // Reject empty names, ".", ".."
    if (!base || base === '.' || base === '..') return null;
    // Replace null bytes and control characters
    return base.replace(/[\x00-\x1f]/g, '_');
}

function withoutPhysicalPath(root: ResolvedWorkspaceRoot): WorkspaceRoot {
    return {
        id: root.id,
        label: root.label,
        path: root.path,
        scope: root.scope,
    };
}
