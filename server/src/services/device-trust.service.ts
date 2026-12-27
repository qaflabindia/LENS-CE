import {
    createCipheriv,
    createHash,
    createPublicKey,
    diffieHellman,
    generateKeyPairSync,
    hkdfSync,
    randomBytes,
} from 'node:crypto';
import { Prisma, type TrustedDevice } from '@prisma/client';
import type { Request } from 'express';
import prisma from '../lib/prisma.js';
import { AppError } from '../lib/app-error.js';

export interface DeviceGovernancePolicy {
    requirePairingForMobile: boolean;
    allowDownloadsOnPairedDevices: boolean;
}

export interface EncryptedDevicePayload {
    algorithm: 'X25519-HKDF-SHA256-AES-256-GCM';
    ephemeralPublicKey: string;
    nonce: string;
    ciphertext: string;
    authenticationTag: string;
}

const DEFAULT_POLICY: DeviceGovernancePolicy = {
    requirePairingForMobile: true,
    allowDownloadsOnPairedDevices: false,
};

const PAIRING_LIFETIME_MS = 10 * 60 * 1000;
const DEVICE_TOKEN_HEADER = 'x-lens-device-token';
const DEVICE_ID_HEADER = 'x-lens-device-id';
const ENCRYPTION_INFO = Buffer.from('lens-file-transfer-v1');

export class DeviceTrustService {
    static async getPolicy(orgId: string): Promise<DeviceGovernancePolicy> {
        const organization = await prisma.organization.findUnique({
            where: { id: orgId },
            select: { settings: true },
        });
        if (!organization) throw new AppError('Organization not found', 404);
        return deviceGovernancePolicyFromSettings(organization.settings);
    }

    static async updatePolicy(orgId: string, policy: DeviceGovernancePolicy): Promise<DeviceGovernancePolicy> {
        const organization = await prisma.organization.findUnique({
            where: { id: orgId },
            select: { settings: true },
        });
        if (!organization) throw new AppError('Organization not found', 404);
        const settings = jsonRecord(organization.settings);
        const nextPolicy = {
            requirePairingForMobile: true,
            allowDownloadsOnPairedDevices: Boolean(policy.allowDownloadsOnPairedDevices),
        };
        await prisma.organization.update({
            where: { id: orgId },
            data: {
                settings: {
                    ...settings,
                    deviceGovernance: nextPolicy,
                } as Prisma.InputJsonValue,
            },
        });
        return nextPolicy;
    }

    static async createPairingCode(orgId: string, createdById: string) {
        const code = randomBytes(32).toString('base64url');
        const expiresAt = new Date(Date.now() + PAIRING_LIFETIME_MS);
        await prisma.devicePairingCode.create({
            data: {
                orgId,
                userId: createdById,
                tokenHash: digest(code),
                expiresAt,
            },
        });
        return {
            pairingUri: `lens://pair?code=${encodeURIComponent(code)}`,
            expiresAt: expiresAt.toISOString(),
        };
    }

    static async pairDevice(input: {
        code: string;
        deviceIdentifier: string;
        displayName: string;
        platform: string;
        publicKey: string;
    }) {
        const publicKeyBytes = Buffer.from(input.publicKey, 'base64');
        if (publicKeyBytes.length !== 32) {
            throw new AppError('Device public key is invalid', 400);
        }
        const now = new Date();
        const pairingCode = await prisma.devicePairingCode.findUnique({
            where: { tokenHash: digest(input.code) },
        });
        if (!pairingCode || pairingCode.usedAt || pairingCode.expiresAt <= now) {
            throw new AppError('Pairing code is invalid or expired', 400);
        }

        const credential = randomBytes(32).toString('base64url');
        let pairingResult: { device: TrustedDevice; replacedDeviceCount: number };
        try {
            pairingResult = await prisma.$transaction(async (tx) => {
                const consumed = await tx.devicePairingCode.updateMany({
                    where: {
                        id: pairingCode.id,
                        usedAt: null,
                        expiresAt: { gt: now },
                    },
                    data: { usedAt: now },
                });
                if (consumed.count !== 1) {
                    throw new AppError('Pairing code is invalid or expired', 400);
                }

                const assignedDevice = await tx.trustedDevice.findUnique({
                    where: {
                        orgId_deviceIdentifier: {
                            orgId: pairingCode.orgId,
                            deviceIdentifier: input.deviceIdentifier,
                        },
                    },
                    select: { userId: true },
                });
                if (assignedDevice && assignedDevice.userId !== pairingCode.userId) {
                    throw new AppError('This mobile device is already assigned to another user', 409, {
                        code: 'DEVICE_ALREADY_ASSIGNED',
                    });
                }

                const replacedDevices = await tx.trustedDevice.updateMany({
                    where: {
                        userId: pairingCode.userId,
                        status: 'AUTHORIZED',
                        deviceIdentifier: { not: input.deviceIdentifier },
                    },
                    data: {
                        status: 'REVOKED',
                        revokedAt: now,
                    },
                });

                const device = await tx.trustedDevice.upsert({
                    where: {
                        orgId_deviceIdentifier: {
                            orgId: pairingCode.orgId,
                            deviceIdentifier: input.deviceIdentifier,
                        },
                    },
                    create: {
                        orgId: pairingCode.orgId,
                        userId: pairingCode.userId,
                        deviceIdentifier: input.deviceIdentifier,
                        displayName: input.displayName,
                        platform: input.platform,
                        publicKey: input.publicKey,
                        credentialHash: digest(credential),
                        lastSeenAt: now,
                    },
                    update: {
                        displayName: input.displayName,
                        platform: input.platform,
                        publicKey: input.publicKey,
                        credentialHash: digest(credential),
                        status: 'AUTHORIZED',
                        pairedAt: now,
                        revokedAt: null,
                        lastSeenAt: now,
                    },
                });
                return {
                    device,
                    replacedDeviceCount: replacedDevices.count,
                };
            });
        } catch (error) {
            if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
                throw new AppError('Device pairing changed concurrently. Generate a new QR code and try again.', 409, {
                    code: 'DEVICE_PAIRING_CONFLICT',
                });
            }
            throw error;
        }

        return {
            deviceId: pairingResult.device.id,
            orgId: pairingResult.device.orgId,
            userId: pairingResult.device.userId,
            deviceToken: credential,
            status: pairingResult.device.status,
            replacedDeviceCount: pairingResult.replacedDeviceCount,
        };
    }

    static async listDevices(orgId: string, platformScope = false) {
        const devices = await prisma.trustedDevice.findMany({
            where: platformScope ? {} : { orgId },
            select: {
                id: true,
                orgId: true,
                deviceIdentifier: true,
                displayName: true,
                platform: true,
                status: true,
                pairedAt: true,
                revokedAt: true,
                lastSeenAt: true,
                user: {
                    select: {
                        id: true,
                        email: true,
                        firstName: true,
                        lastName: true,
                    },
                },
            },
            orderBy: { pairedAt: 'desc' },
        });
        return devices.map(({ user, ...device }) => ({
            ...device,
            pairedUser: user,
        }));
    }

    static async revokeDevice(orgId: string, deviceId: string) {
        const result = await prisma.trustedDevice.updateMany({
            where: { id: deviceId, orgId },
            data: { status: 'REVOKED', revokedAt: new Date() },
        });
        if (result.count !== 1) throw new AppError('Trusted device not found', 404);
    }

    static async authenticateRequest(req: Request): Promise<TrustedDevice> {
        const token = header(req, DEVICE_TOKEN_HEADER);
        const deviceIdentifier = header(req, DEVICE_ID_HEADER);
        if (!token || !deviceIdentifier || !req.user) {
            throw new AppError('This action requires an authorized paired device', 403, {
                code: 'DEVICE_PAIRING_REQUIRED',
            });
        }
        const device = await prisma.trustedDevice.findFirst({
            where: {
                orgId: req.user.orgId,
                userId: req.user.id,
                deviceIdentifier,
                credentialHash: digest(token),
                status: 'AUTHORIZED',
            },
        });
        if (!device) {
            throw new AppError('This device is not authorized for this Hub', 403, {
                code: 'DEVICE_NOT_AUTHORIZED',
            });
        }
        await prisma.trustedDevice.update({
            where: { id: device.id },
            data: { lastSeenAt: new Date() },
        });
        return device;
    }

    static async authorizeEncryptedDownload(req: Request) {
        const device = await this.authenticateRequest(req);
        const policy = await this.getPolicy(device.orgId);
        if (!policy.allowDownloadsOnPairedDevices) {
            throw new AppError('Downloads are disabled by Hub device governance', 403, {
                code: 'DEVICE_DOWNLOADS_DISABLED',
            });
        }
        return device;
    }

    static rejectPlaintextMobileDownload(req: Request) {
        const channel = header(req, 'x-lens-channel').toLowerCase();
        if (channel === 'ios' || channel === 'mobile') {
            throw new AppError('Mobile downloads must use encrypted device transfer', 403, {
                code: 'ENCRYPTED_TRANSFER_REQUIRED',
            });
        }
    }
}

export function deviceGovernancePolicyFromSettings(settings: Prisma.JsonValue | null): DeviceGovernancePolicy {
    const governance = jsonRecord(jsonRecord(settings).deviceGovernance);
    return {
        requirePairingForMobile: true,
        allowDownloadsOnPairedDevices: booleanValue(
            governance.allowDownloadsOnPairedDevices,
            DEFAULT_POLICY.allowDownloadsOnPairedDevices,
        ),
    };
}

export function encryptForX25519PublicKey(publicKey: string, payload: Buffer): EncryptedDevicePayload {
    const recipientPublicKey = createPublicKey({
        key: {
            kty: 'OKP',
            crv: 'X25519',
            x: Buffer.from(publicKey, 'base64').toString('base64url'),
        },
        format: 'jwk',
    });
    const ephemeral = generateKeyPairSync('x25519');
    const sharedSecret = diffieHellman({
        privateKey: ephemeral.privateKey,
        publicKey: recipientPublicKey,
    });
    const nonce = randomBytes(12);
    const key = Buffer.from(hkdfSync('sha256', sharedSecret, nonce, ENCRYPTION_INFO, 32));
    const cipher = createCipheriv('aes-256-gcm', key, nonce);
    const ciphertext = Buffer.concat([cipher.update(payload), cipher.final()]);
    const ephemeralJwk = ephemeral.publicKey.export({ format: 'jwk' });
    if (!ephemeralJwk.x) throw new AppError('Unable to create encrypted device transfer', 500);
    return {
        algorithm: 'X25519-HKDF-SHA256-AES-256-GCM',
        ephemeralPublicKey: Buffer.from(ephemeralJwk.x, 'base64url').toString('base64'),
        nonce: nonce.toString('base64'),
        ciphertext: ciphertext.toString('base64'),
        authenticationTag: cipher.getAuthTag().toString('base64'),
    };
}

function digest(value: string) {
    return createHash('sha256').update(value).digest('hex');
}

function header(req: Request, name: string) {
    return req.header(name)?.trim() ?? '';
}

function jsonRecord(value: unknown): Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
        ? value as Record<string, unknown>
        : {};
}

function booleanValue(value: unknown, fallback: boolean) {
    return typeof value === 'boolean' ? value : fallback;
}
