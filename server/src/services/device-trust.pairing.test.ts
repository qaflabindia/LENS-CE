import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request } from 'express';
import { DeviceTrustService } from './device-trust.service.js';

const mocks = vi.hoisted(() => ({
    pairingCreate: vi.fn(),
    pairingFindUnique: vi.fn(),
    pairingUpdateMany: vi.fn(),
    trustedFindFirst: vi.fn(),
    trustedFindUnique: vi.fn(),
    trustedUpdateMany: vi.fn(),
    trustedUpsert: vi.fn(),
    trustedUpdate: vi.fn(),
    transaction: vi.fn(),
}));

vi.mock('../lib/prisma.js', () => {
    const transactionClient = {
        devicePairingCode: {
            updateMany: mocks.pairingUpdateMany,
        },
        trustedDevice: {
            findUnique: mocks.trustedFindUnique,
            updateMany: mocks.trustedUpdateMany,
            upsert: mocks.trustedUpsert,
        },
    };
    mocks.transaction.mockImplementation(async (
        operation: (client: typeof transactionClient) => Promise<unknown>,
    ) => operation(transactionClient));
    return {
        default: {
            devicePairingCode: {
                create: mocks.pairingCreate,
                findUnique: mocks.pairingFindUnique,
            },
            trustedDevice: {
                findFirst: mocks.trustedFindFirst,
                update: mocks.trustedUpdate,
            },
            $transaction: mocks.transaction,
        },
    };
});

const validPublicKey = Buffer.alloc(32, 7).toString('base64');
const pairingCode = {
    id: 'pairing-1',
    orgId: 'org-1',
    userId: 'user-1',
    tokenHash: 'hash',
    expiresAt: new Date(Date.now() + 60_000),
    usedAt: null,
    createdAt: new Date(),
};

describe('DeviceTrustService pairing ownership', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.pairingFindUnique.mockResolvedValue(pairingCode);
        mocks.pairingUpdateMany.mockResolvedValue({ count: 1 });
        mocks.trustedFindFirst.mockResolvedValue(null);
        mocks.trustedFindUnique.mockResolvedValue(null);
        mocks.trustedUpdateMany.mockResolvedValue({ count: 0 });
        mocks.trustedUpsert.mockResolvedValue({
            id: 'device-1',
            orgId: 'org-1',
            userId: 'user-1',
            deviceIdentifier: 'phone-1',
            displayName: 'Phone',
            platform: 'ios',
            publicKey: validPublicKey,
            credentialHash: 'credential-hash',
            status: 'AUTHORIZED',
            pairedAt: new Date(),
            revokedAt: null,
            lastSeenAt: new Date(),
        });
        mocks.trustedUpdate.mockResolvedValue({});
    });

    it('allows the user to generate a replacement pairing code without Admin action', async () => {
        await DeviceTrustService.createPairingCode('org-1', 'user-1');

        expect(mocks.pairingCreate).toHaveBeenCalledWith({
            data: expect.objectContaining({
                orgId: 'org-1',
                userId: 'user-1',
            }),
        });
    });

    it('automatically revokes the previous device when the user pairs a new one', async () => {
        mocks.trustedUpdateMany.mockResolvedValueOnce({ count: 1 });

        const result = await DeviceTrustService.pairDevice({
            code: 'pairing-code',
            deviceIdentifier: 'phone-2',
            displayName: 'Second Phone',
            platform: 'ios',
            publicKey: validPublicKey,
        });

        expect(mocks.trustedUpdateMany).toHaveBeenCalledWith({
            where: {
                userId: 'user-1',
                status: 'AUTHORIZED',
                deviceIdentifier: { not: 'phone-2' },
            },
            data: {
                status: 'REVOKED',
                revokedAt: expect.any(Date),
            },
        });
        expect(result.replacedDeviceCount).toBe(1);
    });

    it('binds a newly paired device to the user encoded in the pairing code', async () => {
        const result = await DeviceTrustService.pairDevice({
            code: 'pairing-code',
            deviceIdentifier: 'phone-1',
            displayName: 'Phone',
            platform: 'ios',
            publicKey: validPublicKey,
        });

        expect(mocks.trustedUpsert).toHaveBeenCalledWith(expect.objectContaining({
            create: expect.objectContaining({
                orgId: 'org-1',
                userId: 'user-1',
                deviceIdentifier: 'phone-1',
            }),
        }));
        expect(result).toMatchObject({
            deviceId: 'device-1',
            orgId: 'org-1',
            userId: 'user-1',
            status: 'AUTHORIZED',
        });
    });

    it('requires the paired device owner to match the authenticated user', async () => {
        const request = {
            user: {
                id: 'user-1',
                orgId: 'org-1',
                email: 'user@lens.com',
                role: 'DOER',
            },
            header: (name: string) => ({
                'x-lens-device-token': 'device-token',
                'x-lens-device-id': 'phone-1',
            })[name.toLowerCase()],
        } as unknown as Request;
        mocks.trustedFindFirst.mockResolvedValueOnce({
            id: 'device-1',
            orgId: 'org-1',
            userId: 'user-1',
        });

        await DeviceTrustService.authenticateRequest(request);

        expect(mocks.trustedFindFirst).toHaveBeenCalledWith({
            where: expect.objectContaining({
                orgId: 'org-1',
                userId: 'user-1',
                deviceIdentifier: 'phone-1',
                status: 'AUTHORIZED',
            }),
        });
    });
});
