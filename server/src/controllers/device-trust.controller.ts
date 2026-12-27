import type { NextFunction, Request, Response } from 'express';
import { AuditService } from '../services/audit.service.js';
import { DeviceTrustService } from '../services/device-trust.service.js';
import { AppError } from '../lib/app-error.js';

export const getPolicy = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        requireAdmin(req);
        res.json({ status: 'success', data: await DeviceTrustService.getPolicy(req.user!.orgId) });
    } catch (error) {
        next(error);
    }
};

export const updatePolicy = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        requireAdmin(req);
        const policy = await DeviceTrustService.updatePolicy(req.user!.orgId, {
            requirePairingForMobile: req.body?.requirePairingForMobile,
            allowDownloadsOnPairedDevices: req.body?.allowDownloadsOnPairedDevices,
        });
        await AuditService.log({
            userId: req.user!.id,
            action: 'DEVICE_GOVERNANCE_POLICY_UPDATED',
            entityType: 'ORGANIZATION',
            entityId: req.user!.orgId,
            newValue: policy,
        });
        res.json({ status: 'success', data: policy });
    } catch (error) {
        next(error);
    }
};

export const createPairingCode = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const pairing = await DeviceTrustService.createPairingCode(req.user!.orgId, req.user!.id);
        await AuditService.log({
            userId: req.user!.id,
            action: 'DEVICE_PAIRING_CODE_CREATED',
            entityType: 'USER',
            entityId: req.user!.id,
            newValue: { orgId: req.user!.orgId, expiresAt: pairing.expiresAt },
        });
        res.status(201).json({ status: 'success', data: pairing });
    } catch (error) {
        next(error);
    }
};

export const pairDevice = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const { code, deviceIdentifier, displayName, platform, publicKey } = req.body ?? {};
        if (![code, deviceIdentifier, displayName, publicKey].every((value) => typeof value === 'string' && value.trim())) {
            throw new AppError('Pairing code, device identity, name, and public key are required', 400);
        }
        const result = await DeviceTrustService.pairDevice({
            code: code.trim(),
            deviceIdentifier: deviceIdentifier.trim(),
            displayName: displayName.trim(),
            platform: typeof platform === 'string' && platform.trim() ? platform.trim() : 'ios',
            publicKey: publicKey.trim(),
        });
        await AuditService.log({
            action: 'DEVICE_PAIRED',
            entityType: 'TRUSTED_DEVICE',
            entityId: result.deviceId,
            newValue: {
                orgId: result.orgId,
                userId: result.userId,
                replacedDeviceCount: result.replacedDeviceCount,
                deviceIdentifier: deviceIdentifier.trim(),
                platform: typeof platform === 'string' ? platform : 'ios',
            },
        });
        res.status(201).json({ status: 'success', data: result });
    } catch (error) {
        next(error);
    }
};

export const listDevices = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        requireAdmin(req);
        const platformScope = Boolean(req.user!.isSovereignAdmin) && req.query.scope === 'platform';
        const devices = await DeviceTrustService.listDevices(req.user!.orgId, platformScope);
        res.json({ status: 'success', scope: platformScope ? 'platform' : 'org', data: devices });
    } catch (error) {
        next(error);
    }
};

export const getStatus = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        const device = await DeviceTrustService.authenticateRequest(req);
        const policy = await DeviceTrustService.getPolicy(device.orgId);
        res.json({
            status: 'success',
            data: {
                deviceId: device.id,
                status: device.status,
                displayName: device.displayName,
                policy,
            },
        });
    } catch (error) {
        next(error);
    }
};

export const revokeDevice = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
        requireAdmin(req);
        await DeviceTrustService.revokeDevice(req.user!.orgId, req.params.id);
        await AuditService.log({
            userId: req.user!.id,
            action: 'DEVICE_REVOKED',
            entityType: 'TRUSTED_DEVICE',
            entityId: req.params.id,
            newValue: { orgId: req.user!.orgId },
        });
        res.json({ status: 'success', data: null });
    } catch (error) {
        next(error);
    }
};

function requireAdmin(req: Request) {
    if (!req.user || !['ADMIN', 'SOVEREIGN_ADMIN'].includes(req.user.role)) {
        throw new AppError('Admin access required', 403);
    }
}
