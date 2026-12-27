import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkspaceExplorerService, WorkspacePrincipal } from './workspace-explorer.service.js';

vi.mock('../lib/prisma.js', () => ({
    default: {
        teamMember: {
            findMany: vi.fn(async () => []),
        },
    },
}));

const previousSharedPath = process.env.LENS_SHARED_PATH;

let sharedRoot: string;
let service: WorkspaceExplorerService;

const clientPrincipal: WorkspacePrincipal = {
    id: 'client-user-1',
    orgId: 'org-1',
    role: 'CLIENT',
};

const adminPrincipal: WorkspacePrincipal = {
    id: 'admin-user-1',
    orgId: 'org-1',
    role: 'ADMIN',
};

async function loadService() {
    vi.resetModules();
    sharedRoot = await mkdtemp(path.join(os.tmpdir(), 'lens-workspace-explorer-'));
    process.env.LENS_SHARED_PATH = sharedRoot;

    const module = await import('./workspace-explorer.service.js');
    service = new module.WorkspaceExplorerService();
}

describe('WorkspaceExplorerService tenant guardrails', () => {
    beforeEach(async () => {
        await loadService();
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

    it('exposes tenant workspace and personal roots to client users', async () => {
        const roots = await service.getRoots(clientPrincipal);

        expect(roots.map((root) => root.id)).toEqual(['workspace', 'personal']);
        expect(roots[0]).toEqual({ id: 'workspace', label: 'Workspace', path: 'shared/org-1/workspace', scope: 'tenant' });
        expect(roots[1]).toMatchObject({ id: 'personal', label: 'My Workspace', scope: 'personal' });
    });

    it('exposes the tenant root plus subfolder roots to tenant admins', async () => {
        const roots = await service.getRoots(adminPrincipal);

        expect(roots.map((root) => root.id)).toEqual(['tenant', 'workspace', 'personal']);
        expect(roots[0]).toEqual({
            id: 'tenant',
            label: 'Tenant Workspace',
            path: 'shared/org-1',
            scope: 'tenant',
        });
    });

    it('lists only the selected tenant workspace root', async () => {
        await mkdir(path.join(sharedRoot, 'org-1', 'workspace'), { recursive: true });
        await mkdir(path.join(sharedRoot, 'org-2', 'workspace'), { recursive: true });
        await writeFile(path.join(sharedRoot, 'org-1', 'workspace', 'visible.txt'), 'visible');
        await writeFile(path.join(sharedRoot, 'org-2', 'workspace', 'hidden.txt'), 'hidden');

        const result = await service.listDirectory(clientPrincipal, 'workspace', '/');

        expect(result.root.path).toBe('shared/org-1/workspace');
        expect(result.entries.map((entry) => entry.name)).toEqual(['visible.txt']);
    });

    it('rejects raw parent-directory segments before normalization', async () => {
        await expect(service.listDirectory(clientPrincipal, 'workspace', 'workspace/../exports'))
            .rejects.toThrow('Path traversal not allowed');
    });

    it('shows symlinks as non-openable entries', async () => {
        await mkdir(path.join(sharedRoot, 'org-1', 'workspace'), { recursive: true });
        await writeFile(path.join(sharedRoot, 'org-1', 'workspace', 'target.txt'), 'target');
        await symlink(
            path.join(sharedRoot, 'org-1', 'workspace', 'target.txt'),
            path.join(sharedRoot, 'org-1', 'workspace', 'target-link.txt'),
        );

        const result = await service.listDirectory(clientPrincipal, 'workspace', '/');
        const link = result.entries.find((entry) => entry.name === 'target-link.txt');

        expect(link).toMatchObject({ type: 'symlink', canOpen: false });
    });

    it('creates folders inside workspace subfolders', async () => {
        await service.createFolder(clientPrincipal, 'workspace', '/', 'projects');
        const result = await service.createFolder(clientPrincipal, 'workspace', '/projects', 'alpha');

        const projects = await service.listDirectory(clientPrincipal, 'workspace', '/projects');

        expect(result).toEqual({ path: '/projects/alpha', name: 'alpha' });
        expect(projects.entries.map((entry) => entry.name)).toEqual(['alpha']);
        expect(projects.entries[0]).toMatchObject({ type: 'directory', canOpen: true });
    });

    it('moves files inside workspace subfolders', async () => {
        await mkdir(path.join(sharedRoot, 'org-1', 'workspace', 'done'), { recursive: true });
        await writeFile(path.join(sharedRoot, 'org-1', 'workspace', 'report.txt'), 'report');

        const result = await service.moveEntry(clientPrincipal, 'workspace', '/report.txt', '/done');
        const root = await service.listDirectory(clientPrincipal, 'workspace', '/');
        const done = await service.listDirectory(clientPrincipal, 'workspace', '/done');

        expect(result).toEqual({ path: '/done/report.txt', name: 'report.txt' });
        expect(root.entries.map((entry) => entry.name)).toEqual(['done']);
        expect(done.entries.map((entry) => entry.name)).toEqual(['report.txt']);
    });

    it('rejects moving a folder into itself', async () => {
        await mkdir(path.join(sharedRoot, 'org-1', 'workspace', 'parent', 'child'), { recursive: true });

        await expect(service.moveEntry(clientPrincipal, 'workspace', '/parent', '/parent/child'))
            .rejects.toThrow('Cannot move a folder into itself');
    });
});
