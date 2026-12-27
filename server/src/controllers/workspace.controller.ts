import { type Request, type Response, type NextFunction } from 'express';
import { readFile } from 'node:fs/promises';
import { AppError } from '../lib/app-error.js';
import { auditProvenance, governanceContextFromRequest } from '../lib/governance-context.js';
import { AuditService } from '../services/audit.service.js';
import { DeviceTrustService, encryptForX25519PublicKey } from '../services/device-trust.service.js';
import { WorkspaceExplorerService, type WorkspacePrincipal } from '../services/workspace-explorer.service.js';

const workspaceExplorer = new WorkspaceExplorerService();
const MAX_ENCRYPTED_TRANSFER_BYTES = 25 * 1024 * 1024;

export const listWorkspaceRoots = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const principal = principalFromRequest(req);
        const roots = await workspaceExplorer.getRoots(principal);
        await auditWorkspaceAccess(principal, 'WORKSPACE_ROOTS_LISTED', { rootCount: roots.length }, true);
        res.json({ status: 'success', data: roots });
    } catch (error) {
        await auditFailure(req, 'WORKSPACE_ROOTS_LIST_FAILED', error);
        next(error);
    }
};

export const listWorkspaceDirectory = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const principal = principalFromRequest(req);
    const rootId = isRecord(req.body) && typeof req.body.rootId === 'string' ? req.body.rootId : undefined;
    const requestedPath = isRecord(req.body) && typeof req.body.path === 'string' ? req.body.path : undefined;

    try {
        const result = await workspaceExplorer.listDirectory(principal, rootId, requestedPath);
        await auditWorkspaceAccess(principal, 'WORKSPACE_DIRECTORY_LISTED', {
            rootId: result.root.id,
            scope: result.root.scope,
            path: result.path,
            entryCount: result.entries.length,
            truncated: result.truncated,
        }, true);
        res.json({ status: 'success', data: result });
    } catch (error) {
        await auditWorkspaceAccess(principal, 'WORKSPACE_DIRECTORY_LIST_FAILED', {
            rootId,
            path: requestedPath || '/',
            message: error instanceof Error ? error.message : 'Workspace list failed',
        }, false);
        next(error);
    }
};

export const downloadWorkspaceFile = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const principal = principalFromRequest(req);
    const rootId = typeof req.query.rootId === 'string' ? req.query.rootId : undefined;
    const filePath = typeof req.query.path === 'string' ? req.query.path : undefined;

    try {
        DeviceTrustService.rejectPlaintextMobileDownload(req);
        const file = await workspaceExplorer.downloadFile(principal, rootId, filePath);
        await auditWorkspaceAccess(principal, 'WORKSPACE_FILE_DOWNLOADED', {
            rootId,
            path: filePath ?? '/',
            name: file.name,
            sizeBytes: file.sizeBytes,
        }, true);
        res.download(file.physicalPath, file.name);
    } catch (error) {
        await auditWorkspaceAccess(principal, 'WORKSPACE_FILE_DOWNLOAD_FAILED', {
            rootId,
            path: filePath ?? '/',
            message: error instanceof Error ? error.message : 'Download failed',
        }, false);
        next(error);
    }
};

export const downloadEncryptedWorkspaceFile = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const principal = principalFromRequest(req);
    const rootId = typeof req.query.rootId === 'string' ? req.query.rootId : undefined;
    const filePath = typeof req.query.path === 'string' ? req.query.path : undefined;

    try {
        const device = await DeviceTrustService.authorizeEncryptedDownload(req);
        const file = await workspaceExplorer.downloadFile(principal, rootId, filePath);
        if (file.sizeBytes > MAX_ENCRYPTED_TRANSFER_BYTES) {
            throw new AppError('Encrypted mobile transfers are limited to 25 MB', 413);
        }
        const payload = await readFile(file.physicalPath);
        const envelope = encryptForX25519PublicKey(device.publicKey, payload);
        await auditWorkspaceAccess(principal, 'WORKSPACE_FILE_ENCRYPTED_FOR_DEVICE', {
            ...auditProvenance(governanceContextFromRequest(req)),
            rootId,
            path: filePath ?? '/',
            name: file.name,
            sizeBytes: file.sizeBytes,
            deviceId: device.id,
        }, true);
        res.json({
            status: 'success',
            data: {
                fileName: file.name,
                sizeBytes: file.sizeBytes,
                envelope,
            },
        });
    } catch (error) {
        await auditWorkspaceAccess(principal, 'WORKSPACE_FILE_ENCRYPTED_TRANSFER_FAILED', {
            ...auditProvenance(governanceContextFromRequest(req)),
            rootId,
            path: filePath ?? '/',
            message: error instanceof Error ? error.message : 'Encrypted transfer failed',
        }, false);
        next(error);
    }
};

export const uploadWorkspaceFile = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const principal = principalFromRequest(req);
    const file = req.file;
    if (!file) {
        next(new AppError('No file uploaded', 400));
        return;
    }
    const rootId = isRecord(req.body) && typeof req.body.rootId === 'string' ? req.body.rootId : undefined;
    const directoryPath = isRecord(req.body) && typeof req.body.path === 'string' ? req.body.path : '/';

    try {
        const result = await workspaceExplorer.uploadFile(
            principal,
            rootId,
            directoryPath,
            file.originalname,
            file.buffer,
        );
        await auditWorkspaceAccess(principal, 'WORKSPACE_FILE_UPLOADED', {
            rootId,
            path: result.path,
            name: result.name,
            sizeBytes: file.size,
        }, true);
        res.json({ status: 'success', data: result });
    } catch (error) {
        await auditWorkspaceAccess(principal, 'WORKSPACE_FILE_UPLOAD_FAILED', {
            rootId,
            path: directoryPath,
            message: error instanceof Error ? error.message : 'Upload failed',
        }, false);
        next(error);
    }
};

export const deleteWorkspaceEntry = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const principal = principalFromRequest(req);
    const rootId = isRecord(req.body) && typeof req.body.rootId === 'string' ? req.body.rootId : undefined;
    const entryPath = isRecord(req.body) && typeof req.body.path === 'string' ? req.body.path : undefined;

    try {
        await workspaceExplorer.deleteEntry(principal, rootId, entryPath);
        await auditWorkspaceAccess(principal, 'WORKSPACE_ENTRY_DELETED', { rootId, path: entryPath ?? '/' }, true);
        res.json({ status: 'success' });
    } catch (error) {
        await auditWorkspaceAccess(principal, 'WORKSPACE_ENTRY_DELETE_FAILED', {
            rootId,
            path: entryPath ?? '/',
            message: error instanceof Error ? error.message : 'Delete failed',
        }, false);
        next(error);
    }
};

export const createWorkspaceFolder = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const principal = principalFromRequest(req);
    const rootId = isRecord(req.body) && typeof req.body.rootId === 'string' ? req.body.rootId : undefined;
    const directoryPath = isRecord(req.body) && typeof req.body.path === 'string' ? req.body.path : '/';
    const name = isRecord(req.body) && typeof req.body.name === 'string' ? req.body.name : undefined;

    try {
        const result = await workspaceExplorer.createFolder(principal, rootId, directoryPath, name);
        await auditWorkspaceAccess(principal, 'WORKSPACE_FOLDER_CREATED', {
            rootId,
            path: result.path,
            name: result.name,
        }, true);
        res.json({ status: 'success', data: result });
    } catch (error) {
        await auditWorkspaceAccess(principal, 'WORKSPACE_FOLDER_CREATE_FAILED', {
            rootId,
            path: directoryPath,
            name: name ?? '',
            message: error instanceof Error ? error.message : 'Folder create failed',
        }, false);
        next(error);
    }
};

export const moveWorkspaceEntry = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const principal = principalFromRequest(req);
    const rootId = isRecord(req.body) && typeof req.body.rootId === 'string' ? req.body.rootId : undefined;
    const fromPath = isRecord(req.body) && typeof req.body.fromPath === 'string' ? req.body.fromPath : undefined;
    const toPath = isRecord(req.body) && typeof req.body.toPath === 'string' ? req.body.toPath : '/';

    try {
        const result = await workspaceExplorer.moveEntry(principal, rootId, fromPath, toPath);
        await auditWorkspaceAccess(principal, 'WORKSPACE_ENTRY_MOVED', {
            rootId,
            fromPath: fromPath ?? '/',
            toPath: result.path,
            name: result.name,
        }, true);
        res.json({ status: 'success', data: result });
    } catch (error) {
        await auditWorkspaceAccess(principal, 'WORKSPACE_ENTRY_MOVE_FAILED', {
            rootId,
            fromPath: fromPath ?? '/',
            toPath,
            message: error instanceof Error ? error.message : 'Move failed',
        }, false);
        next(error);
    }
};

export const renameWorkspaceEntry = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const principal = principalFromRequest(req);
    const rootId = isRecord(req.body) && typeof req.body.rootId === 'string' ? req.body.rootId : undefined;
    const fromPath = isRecord(req.body) && typeof req.body.fromPath === 'string' ? req.body.fromPath : undefined;
    const newName = isRecord(req.body) && typeof req.body.newName === 'string' ? req.body.newName : undefined;

    try {
        const result = await workspaceExplorer.renameEntry(principal, rootId, fromPath, newName);
        await auditWorkspaceAccess(principal, 'WORKSPACE_ENTRY_RENAMED', {
            rootId, fromPath: fromPath ?? '/', toPath: result.path, newName: result.name,
        }, true);
        res.json({ status: 'success', data: result });
    } catch (error) {
        await auditWorkspaceAccess(principal, 'WORKSPACE_ENTRY_RENAME_FAILED', {
            rootId,
            fromPath: fromPath ?? '/',
            newName: newName ?? '',
            message: error instanceof Error ? error.message : 'Rename failed',
        }, false);
        next(error);
    }
};

function principalFromRequest(req: Request): WorkspacePrincipal {
    if (!req.user) {
        throw new AppError('You are not logged in. Please log in to get access.', 401);
    }
    return {
        id: req.user.id,
        orgId: req.user.orgId,
        role: req.user.role,
    };
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function auditWorkspaceAccess(
    principal: WorkspacePrincipal,
    action: string,
    value: Record<string, unknown>,
    success: boolean,
) {
    await AuditService.log({
        userId: principal.id,
        action,
        entityType: 'WORKSPACE',
        entityId: principal.orgId,
        newValue: {
            ...value,
            orgId: principal.orgId,
            role: principal.role,
            success,
        },
    });
}

async function auditFailure(req: Request, action: string, error: unknown) {
    if (!req.user) return;
    await auditWorkspaceAccess(principalFromRequest(req), action, {
        message: error instanceof Error ? error.message : 'Workspace operation failed',
    }, false);
}
