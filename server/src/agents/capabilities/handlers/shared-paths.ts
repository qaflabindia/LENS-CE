import { lstat, mkdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AgentCapabilityCall, CapabilityInputGuard } from '../capability.types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const BASE_SHARED_ROOT = process.env.LENS_SHARED_PATH
    ? path.resolve(process.env.LENS_SHARED_PATH)
    : path.resolve(__dirname, '../../../../../shared');

export interface TenantSharedPaths {
    root: string;
    workspace: string;
    imports: string;
    exports: string;
}

export function getSharedRoot() {
    return BASE_SHARED_ROOT;
}

export function getTenantSharedRoot(orgId: string) {
    return path.join(BASE_SHARED_ROOT, safeOrgPathSegment(orgId));
}

export function getTenantWorkspaceRoot(orgId: string) {
    return path.join(getTenantSharedRoot(orgId), 'workspace');
}

export function getTenantImportsRoot(orgId: string) {
    return path.join(getTenantSharedRoot(orgId), 'imports');
}

export function getTenantExportsRoot(orgId: string) {
    return path.join(getTenantSharedRoot(orgId), 'exports');
}

export function getUserWorkspaceRoot(orgId: string, userId: string): string {
    return path.join(getTenantSharedRoot(orgId), 'users', safeOrgPathSegment(userId), 'workspace');
}

export function getClusterWorkspaceRoot(orgId: string, teamId: string): string {
    return path.join(getTenantSharedRoot(orgId), 'clusters', safeOrgPathSegment(teamId), 'workspace');
}

export async function ensureUserWorkspacePath(orgId: string, userId: string): Promise<string> {
    const p = getUserWorkspaceRoot(orgId, userId);
    await mkdir(p, { recursive: true });
    return p;
}

export async function ensureClusterWorkspacePath(orgId: string, teamId: string): Promise<string> {
    const p = getClusterWorkspaceRoot(orgId, teamId);
    await mkdir(p, { recursive: true });
    return p;
}

/**
 * Resolves a workspace root from a scoped rootId.
 *   "workspace"        → shared/{orgId}/workspace/  (tenant default)
 *   "personal"         → shared/{orgId}/users/{userId}/workspace/
 *   "cluster-{teamId}" → shared/{orgId}/clusters/{teamId}/workspace/
 *
 * Ensures the directory exists and returns the physical path.
 * Capabilities call this instead of hardcoding folder names.
 */
export async function resolveWorkspaceRoot(rootId: string, orgId: string, userId?: string): Promise<string> {
    if (rootId === 'workspace' || !rootId) {
        const p = getTenantWorkspaceRoot(orgId);
        await mkdir(p, { recursive: true });
        return p;
    }
    if (rootId === 'personal') {
        if (!userId) throw new Error('workspaceUserId required for personal workspace root');
        return ensureUserWorkspacePath(orgId, userId);
    }
    if (rootId.startsWith('cluster-')) {
        const teamId = rootId.slice('cluster-'.length);
        return ensureClusterWorkspacePath(orgId, teamId);
    }
    throw new Error(`Unknown workspace root id: ${rootId}`);
}

export async function ensureTenantSharedPaths(orgId: string): Promise<TenantSharedPaths> {
    const paths = {
        root: getTenantSharedRoot(orgId),
        workspace: getTenantWorkspaceRoot(orgId),
        imports: getTenantImportsRoot(orgId),
        exports: getTenantExportsRoot(orgId),
    };
    await Promise.all([
        mkdir(paths.workspace, { recursive: true }),
        mkdir(paths.imports, { recursive: true }),
        mkdir(paths.exports, { recursive: true }),
    ]);
    return paths;
}

export async function resolveExistingPathWithin(root: string, relativePath = '') {
    const rootReal = await realpath(root);
    const target = path.resolve(rootReal, relativePath);
    const targetReal = await realpath(target);
    if (!isPathWithin(rootReal, targetReal)) {
        return null;
    }
    return targetReal;
}

export async function resolveWritablePathWithin(root: string, relativePath: string) {
    const rootReal = await realpath(root);
    const target = path.resolve(rootReal, relativePath);
    if (!isPathWithin(rootReal, target)) {
        return null;
    }

    let parentReal: string;
    try {
        parentReal = await realpath(path.dirname(target));
    } catch (error) {
        const code = (error as { code?: string }).code;
        if (code === 'ENOENT') return null;
        throw error;
    }
    if (!isPathWithin(rootReal, parentReal)) {
        return null;
    }

    try {
        const targetInfo = await lstat(target);
        if (targetInfo.isSymbolicLink() || targetInfo.isDirectory()) {
            return null;
        }
    } catch (error) {
        const code = (error as { code?: string }).code;
        if (code !== 'ENOENT') throw error;
    }

    return path.join(parentReal, path.basename(target));
}

type WorkspaceScope = Pick<AgentCapabilityCall, 'workspaceRootId' | 'orgId' | 'workspaceUserId'>;

/**
 * True when the path, and its deepest part that exists, stays inside the
 * call's workspace root. A path that does not exist yet is judged by its
 * nearest existing parent, so a symlinked folder cannot carry a new file out.
 */
export async function isWorkspacePathInside(scope: WorkspaceScope, relativePath: string): Promise<boolean> {
    const rootReal = await realpath(await resolveWorkspaceRoot(scope.workspaceRootId, scope.orgId, scope.workspaceUserId ?? undefined));
    let probe = path.resolve(rootReal, relativePath);
    if (!isPathWithin(rootReal, probe)) return false;
    for (;;) {
        try {
            return isPathWithin(rootReal, await realpath(probe));
        } catch (error) {
            const code = (error as { code?: string }).code;
            if (code !== 'ENOENT' && code !== 'ENOTDIR') throw error;
            probe = path.dirname(probe);
        }
    }
}

/** An input guard that refuses any of the named path fields resolving outside the workspace. */
export function workspacePathGuard(...fields: string[]): CapabilityInputGuard {
    return async (call) => {
        for (const field of fields) {
            const value = call.input[field];
            if (typeof value !== 'string' || !value) continue;
            if (!(await isWorkspacePathInside(call, value))) {
                return `${field} "${value}" is outside the workspace. Use a path relative to the workspace root.`;
            }
        }
        return null;
    };
}

export function isPathWithin(root: string, target: string) {
    const normalizedRoot = path.resolve(root);
    const normalizedTarget = path.resolve(target);
    return normalizedTarget === normalizedRoot || normalizedTarget.startsWith(`${normalizedRoot}${path.sep}`);
}

function safeOrgPathSegment(orgId: string) {
    const normalized = orgId.trim();
    if (!normalized || normalized.includes('/') || normalized.includes('\\') || normalized.includes('\0')) {
        throw new Error('Invalid organization id for shared path resolution');
    }
    return normalized;
}

/**
 * Builds a minimal, safe environment for child processes (scripts, stdio MCP servers).
 * Only passes through OS-level variables needed for process execution.
 * Explicitly excludes all secrets, DB URLs, and LENS_ runtime config.
 *
 * @param nodePath - NODE_PATH to inject so scripts can resolve node_modules.
 * @param extras   - Additional env vars an operator explicitly allows (e.g. for MCP servers).
 */
export function buildSafeEnv(
    nodePath?: string,
    extras: Record<string, string> = {},
): Record<string, string> {
    const safe: Record<string, string> = {};

    // OS-level vars required for process execution
    const allowed = ['PATH', 'HOME', 'TMPDIR', 'TEMP', 'TMP', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TZ', 'USER', 'LOGNAME'];
    for (const key of allowed) {
        if (process.env[key] !== undefined) safe[key] = process.env[key]!;
    }

    if (nodePath) safe['NODE_PATH'] = nodePath;

    // Operator-supplied extras (e.g. MCP server allowedEnvVars)
    for (const [k, v] of Object.entries(extras)) {
        safe[k] = v;
    }

    return safe;
}
